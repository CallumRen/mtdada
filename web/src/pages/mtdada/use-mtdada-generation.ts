import { translate } from "@/i18n";
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { App } from "antd";

import { applyGenerationTaskResultToNodes, generationTaskCanReloadResource, generationTaskNodeId, generationTaskOutputsApplied, shouldRecoverMtdadaImageOutputs } from "@/lib/mtdada/mtdada-generation-task-sync";
import { commitMtdadaGenerationResult } from "@/lib/mtdada/mtdada-generation-result";
import { reconcileImageBatchRoot } from "@/lib/mtdada/mtdada-image-batch-retry";
import { mtdadaTaskBindingStatus, isInterruptedMtdadaPreparation, markMtdadaTaskRecoveryUnconfirmed, resetGenerationTaskMetadata, restoreVideoDraftAfterUpgradeFailure } from "@/lib/mtdada/mtdada-task-state";
import { applyMtdadaGenerationTaskNodeEffect, MtdadaGenerationDurableAckError, isMtdadaGenerationDurableAckError } from "@/services/mtdada-generation-consumer";
import { consumeGenerationTaskNode, ensureMtdadaNodeAsset, isGenerationOutputAssetDeletedError, retryMtdadaAssetSyncAfterRateLimit, subscribeMtdadaProjectAssetLinkFailures } from "@/services/project-asset-sync";
import { listGenerationTasks, listTaskLogs, queryGenerationTask, recoverMissingVideoResult, subscribeGenerationTasks, type GenerationTask, type TaskLog } from "@/services/api/task-center";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import { useMtdadaStore } from "@/stores/mtdada/use-mtdada-store";
import { cinematicStoryboardColumns, storyboardRowsFromTask } from "@/lib/mtdada/mtdada-project-domain";
import { generationTaskMetadata } from "@/lib/mtdada/mtdada-project-generation";
import { nodeGenerationPrompt } from "@/lib/mtdada/generation-contract";
import { generationFailureMetadata } from "@/lib/generation-error";
import { runGenerationConsumer } from "@/services/generation-consumer-lifecycle";
import { hasRemoteUserDataSyncSession } from "@/services/user-data-sync";
import { attachNodeEffectKey } from "@/services/generation-task-materializer";
import { consumeMtdadaGenerationContinuation } from "./use-mtdada-operation-history";

type MtdadaGenerationRequest = {
    targetNodeId: string;
    originNodeId: string;
    runningNodeId: string;
    controller: AbortController;
};

type UseMtdadaGenerationOptions = {
    projectId: string;
    domainProjectId?: string;
    projectLoaded: boolean;
    nodes: MtdadaNodeData[];
    nodesRef: { current: MtdadaNodeData[] };
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
};

const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;

export function subscribeMtdadaGenerationRecoveryTasks(ids: readonly string[], listener: (task: GenerationTask) => void, subscribe: (ids: readonly string[], listener: (task: GenerationTask) => void) => () => void = subscribeGenerationTasks) {
    return subscribe(Array.from(new Set(ids)), listener);
}

export type MtdadaGenerationRecoveryContext = {
    projectId: string;
    controller: AbortController;
    signal: AbortSignal;
    isCurrentProject: () => boolean;
};

export function createMtdadaGenerationRecoveryCoordinator() {
    let active:
        | {
              token: symbol;
              controller: AbortController;
          }
        | undefined;
    let transitionTail = Promise.resolve();

    return {
        switchProject(projectId: string, operation: (context: MtdadaGenerationRecoveryContext) => Promise<void>) {
            active?.controller.abort();
            const token = Symbol(projectId);
            const controller = new AbortController();
            const previousTail = transitionTail;
            const settled = previousTail.then(async () => {
                if (controller.signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
                await operation({
                    projectId,
                    controller,
                    signal: controller.signal,
                    isCurrentProject: () => active?.token === token && !controller.signal.aborted,
                });
            });
            active = { token, controller };
            transitionTail = settled.then(
                () => undefined,
                () => undefined,
            );
            return settled;
        },
        async abortAndDrain() {
            active?.controller.abort();
            active = undefined;
            await transitionTail;
        },
    };
}

export async function recoverMtdadaGenerationTaskNode(input: {
    projectId: string;
    node: MtdadaNodeData;
    completed: GenerationTask;
    continuationOnly: boolean;
    nodesRef: { current: MtdadaNodeData[] };
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    applyGenerationTaskResult: (nodeId: string, task: GenerationTask) => Promise<void>;
    signal: AbortSignal;
    isCurrentProject?: () => boolean;
    consumeContinuation?: typeof consumeMtdadaGenerationContinuation;
}) {
    const isCurrentProject = () => !input.signal.aborted && (input.isCurrentProject?.() ?? true);
    if (!isCurrentProject()) return;
    const consumeContinuation = input.consumeContinuation ?? consumeMtdadaGenerationContinuation;
    const recoveryBaseNodes = useMtdadaStore.getState().projects.find((project) => project.id === input.projectId)?.nodes ?? input.nodesRef.current;
    try {
        if (input.completed.projectId && input.completed.projectId !== input.projectId) throw new Error(translate("mtdadaPage.taskRecovery.notThisMtdada"));
        if (!isCurrentProject()) return;
        if (input.completed.status === "failed" || input.completed.status === "cancelled") {
            const details = input.completed.error || (input.completed.status === "cancelled" ? translate("mtdadaPage.taskStatus.canceled") : translate("mtdadaPage.taskStatus.failed"));
            if (!input.continuationOnly && input.node.metadata?.videoDraftStage === "final_generating") {
                input.setNodes((current) =>
                    current.map((node) =>
                        node.id === input.node.id && node.metadata?.taskId === input.completed.id && node.metadata.videoDraftStage === "final_generating"
                            ? { ...node, metadata: restoreVideoDraftAfterUpgradeFailure({ ...node.metadata, ...generationTaskMetadata(input.completed) }, details) }
                            : node,
                    ),
                );
                return;
            }
            throw new Error(details);
        }
        if (!input.continuationOnly) {
            if (input.node.type === MtdadaNodeType.Script && input.completed.type === "mtdada_text" && input.completed.operation === "storyboard") {
                const result = storyboardRowsFromTask(input.completed);
                const recoveredNodes = input.nodesRef.current.map((item) =>
                    item.id === input.node.id
                        ? {
                              ...item,
                              title: result.title || item.title,
                              metadata: {
                                  ...item.metadata,
                                  ...generationTaskMetadata(input.completed),
                                  status: NODE_STATUS_SUCCESS,
                                  errorDetails: undefined,
                                  generationErrorCode: undefined,
                                  resourceReloadAvailable: undefined,
                                  failedPromptFingerprint: undefined,
                                  storyboard: { rows: result.rows, visibleColumns: cinematicStoryboardColumns(item.metadata?.storyboard?.visibleColumns), referenceNodeIds: item.metadata?.storyboard?.referenceNodeIds || [] },
                              },
                          }
                        : item,
                );
                if (!isCurrentProject()) return;
                input.nodesRef.current = recoveredNodes;
                input.setNodes(recoveredNodes);
            } else {
                if (!isCurrentProject()) return;
                await input.applyGenerationTaskResult(input.node.id, input.completed);
            }
        }
        if (!isCurrentProject()) return;
        const continuation = input.nodesRef.current.find((item) => item.id === input.node.id)?.metadata?.agentGenerationContinuation ?? input.node.metadata?.agentGenerationContinuation;
        if (continuation?.status === "pending" && continuation.taskId === input.completed.id) {
            await consumeContinuation(
                input.completed,
                continuation,
                (nextContinuation) => {
                    if (!isCurrentProject()) return;
                    input.setNodes((current) =>
                        current.map((item) =>
                            item.id === input.node.id
                                ? {
                                      ...item,
                                      metadata: {
                                          ...item.metadata,
                                          agentGenerationContinuation: nextContinuation,
                                          ...(nextContinuation.effectKey
                                              ? {
                                                    generationEffectKeys: Array.from(new Set([...(item.metadata?.generationEffectKeys || []), nextContinuation.effectKey])),
                                                }
                                              : {}),
                                      },
                                  }
                                : item,
                        ),
                    );
                },
                { projectId: input.projectId, nodeId: input.node.id, previousNodes: recoveryBaseNodes, nodesRef: input.nodesRef, setNodes: input.setNodes },
                input.signal,
            );
        }
    } catch (error) {
        if (!isCurrentProject() || (error instanceof Error && error.name === "AbortError")) return;
        if (isMtdadaGenerationDurableAckError(error)) return;
        const failure = generationFailureMetadata(error, nodeGenerationPrompt(input.node));
        input.setNodes((current) =>
            current.map((item) =>
                item.id === input.node.id
                    ? {
                          ...item,
                          metadata: {
                              ...item.metadata,
                              status: input.continuationOnly ? item.metadata?.status : NODE_STATUS_ERROR,
                              ...(input.continuationOnly ? {} : failure),
                              ...(item.metadata?.layerExtraction && item.metadata.taskId === input.completed.id && input.completed.status === "succeeded"
                                  ? { layerExtraction: { ...item.metadata.layerExtraction, rejectedTaskId: input.completed.id } }
                                  : {}),
                              ...(item.metadata?.agentGenerationContinuation?.status === "pending"
                                  ? {
                                        agentGenerationContinuation: { ...item.metadata.agentGenerationContinuation, status: "failed" as const },
                                    }
                                  : {}),
                          },
                      }
                    : item,
            ),
        );
    }
}

export function useMtdadaGeneration({ projectId, domainProjectId, projectLoaded, nodes, nodesRef, setNodes }: UseMtdadaGenerationOptions) {
    const { message } = App.useApp();
    const queryClient = useQueryClient();
    const generationRequestsRef = useRef(new Map<string, MtdadaGenerationRequest>());
    const recoveringTaskIdsRef = useRef(new Set<string>());
    const autoSavedTaskIdsRef = useRef(new Set<string>());
    const consumerControllerRef = useRef(new AbortController());
    const recoveryCoordinatorRef = useRef<ReturnType<typeof createMtdadaGenerationRecoveryCoordinator> | null>(null);
    if (!recoveryCoordinatorRef.current) recoveryCoordinatorRef.current = createMtdadaGenerationRecoveryCoordinator();
    const [runningNodeId, setRunningNodeId] = useState<string | null>(null);
    const [taskDetail, setTaskDetail] = useState<GenerationTask | null>(null);
    const [taskDetailLogs, setTaskDetailLogs] = useState<TaskLog[]>([]);
    const [taskDetailLoading, setTaskDetailLoading] = useState(false);

    const startGenerationRequest = useCallback((targetNodeId: string, originNodeId: string, runningId = originNodeId, controller = new AbortController()) => {
        const previous = generationRequestsRef.current.get(targetNodeId);
        if (previous?.controller !== controller) previous?.controller.abort();
        generationRequestsRef.current.set(targetNodeId, { targetNodeId, originNodeId, runningNodeId: runningId, controller });
        return controller;
    }, []);

    const finishGenerationRequest = useCallback((targetNodeId: string, controller: AbortController) => {
        const request = generationRequestsRef.current.get(targetNodeId);
        if (request?.controller === controller) generationRequestsRef.current.delete(targetNodeId);
    }, []);

    const openNodeTaskDetails = useCallback(
        async (node: MtdadaNodeData) => {
            const taskId = node.metadata?.taskId;
            if (!taskId) return;
            setTaskDetailLoading(true);
            setTaskDetailLogs([]);
            setTaskDetail({
                id: taskId,
                type: "",
                status: (node.metadata?.taskStatus as GenerationTask["status"]) || "running",
                stage: node.metadata?.taskStage,
                progress: node.metadata?.taskProgress,
                prompt: nodeGenerationPrompt(node),
                attempts: 1,
                createdAt: node.metadata?.taskCreatedAt || new Date().toISOString(),
                updatedAt: node.metadata?.taskUpdatedAt || new Date().toISOString(),
            });
            try {
                const [task, logs] = await Promise.all([queryGenerationTask(taskId), listTaskLogs(taskId)]);
                setTaskDetail(task);
                setTaskDetailLogs(logs);
            } catch (error) {
                message.error(error instanceof Error ? error.message : translate("mtdadaPage.taskRecovery.detailFailed"));
            } finally {
                setTaskDetailLoading(false);
            }
        },
        [message],
    );

    const bindGenerationTask = useCallback(
        (targetNodeId: string, task: GenerationTask) => {
            setNodes((current) =>
                current.map((node) => {
                    if (node.id !== targetNodeId) return node;
                    const failed = task.status === "failed" || task.status === "cancelled";
                    const extraction = node.metadata?.layerExtraction;
                    const rejectedLayer = extraction?.rejectedTaskId === task.id;
                    const failure = failed
                        ? generationFailureMetadata(task.error || (task.status === "cancelled" ? translate("mtdadaPage.taskStatus.canceled") : translate("mtdadaPage.taskStatus.failed")), nodeGenerationPrompt(node) || task.prompt || "")
                        : undefined;
                    return {
                        ...node,
                        metadata: {
                            ...node.metadata,
                            ...generationTaskMetadata(task),
                            status: mtdadaTaskBindingStatus(node, task),
                            ...(failure || (rejectedLayer ? {} : { errorDetails: undefined, generationErrorCode: undefined, resourceReloadAvailable: undefined, failedPromptFingerprint: undefined })),
                        },
                    };
                }),
            );
        },
        [setNodes],
    );

    const saveGeneratedAsset = useCallback(
        async (node: MtdadaNodeData, taskId: string, signal?: AbortSignal) => {
            const result = await retryMtdadaAssetSyncAfterRateLimit(() => ensureMtdadaNodeAsset({ mtdadaId: projectId, domainProjectId, node, source: "mtdada-generation", taskId, signal }), { signal });
            if (signal?.aborted) return;
            setNodes((current) =>
                current.map((item) =>
                    item.id === node.id && item.metadata?.taskId === taskId && (!node.metadata?.imageLayerGroup || item.metadata.storageKey === node.metadata.storageKey) ? { ...item, metadata: { ...item.metadata, assetId: result.assetId } } : item,
                ),
            );
            if (domainProjectId) await queryClient.invalidateQueries({ queryKey: ["project", domainProjectId] });
            if (result.syncPending) {
                message.info({
                    key: `mtdada-asset-sync:${projectId}`,
                    content: domainProjectId ? translate("mtdadaPage.taskRecovery.savedLocalProjectSync") : translate("mtdadaPage.taskRecovery.savedLocalAssetSync"),
                    duration: 4,
                });
            }
        },
        [domainProjectId, message, projectId, queryClient, setNodes],
    );

    useEffect(
        () =>
            subscribeMtdadaProjectAssetLinkFailures((failure) => {
                if (!domainProjectId || failure.domainProjectId !== domainProjectId) return;
                message.warning({
                    key: `mtdada-asset-sync:${projectId}`,
                    content: translate("mtdadaPage.taskRecovery.projectSyncFailed", { error: failure.message }),
                    duration: 6,
                });
            }),
        [domainProjectId, message, projectId],
    );

    const applyGenerationTaskResult = useCallback(
        async (nodeId: string, task: GenerationTask) => {
            const requestSignal = generationRequestsRef.current.get(nodeId)?.controller.signal;
            const signal = requestSignal ? AbortSignal.any([consumerControllerRef.current.signal, requestSignal]) : consumerControllerRef.current.signal;
            const applyStoredTaskResult = async () => {
                const before = nodesRef.current.find((node) => node.id === nodeId);
                if (!before) throw new Error(translate("mtdadaPage.taskRecovery.nodeMissing"));
                const applied = await applyGenerationTaskResultToNodes(nodesRef.current, task, nodeId);
                if (signal.aborted) throw new DOMException("The operation was aborted", "AbortError");
                if (!applied.updated || !applied.node) throw new Error(translate("mtdadaPage.taskRecovery.nodeMissing"));
                setNodes((current) => commitMtdadaGenerationResult(current, before, applied.node!, task.id, applied.additionalNodes));
            };
            if (!task.outputs?.length && task.type === "mtdada_text") {
                await applyStoredTaskResult();
                return;
            }
            let applyingResult = false;
            try {
                await runGenerationConsumer(signal, async (signal) => {
                    const materialized = await consumeGenerationTaskNode(
                        task,
                        nodeId,
                        0,
                        async ({ task: materialized, output, effectKey, signal }) => {
                            applyingResult = true;
                            await applyMtdadaGenerationTaskNodeEffect({
                                projectId,
                                nodeId,
                                task: materialized,
                                output,
                                effectKey,
                                signal,
                                nodesRef,
                                setNodes,
                            });
                            applyingResult = false;
                        },
                        { signal, managed: true },
                    );
                    const currentNode = nodesRef.current.find((node) => node.id === nodeId);
                    if (task.status === "succeeded" && (!currentNode || !generationTaskOutputsApplied(currentNode, materialized, nodesRef.current))) {
                        // attach effect 可能已经完成，但旧画布快照仍停留在 loading。
                        // 最终以节点是否真实拿到媒体结果为准，不能只信幂等记录。
                        const output = materialized.outputs?.find((item) => item.outputIndex === 0);
                        if (!output) throw new Error(translate("mtdadaPage.taskRecovery.noOutput"));
                        applyingResult = true;
                        await applyMtdadaGenerationTaskNodeEffect({ projectId, nodeId, task: materialized, output, effectKey: attachNodeEffectKey(task.id, nodeId, 0), signal, nodesRef, setNodes });
                        applyingResult = false;
                    }
                });
            } catch (error) {
                if (signal.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
                // 物化/确认失败与图片内容校验失败分开，保存失败不能触发付费重生成。
                const failure = !applyingResult && !isMtdadaGenerationDurableAckError(error) ? new MtdadaGenerationDurableAckError(error) : error;
                if (generationTaskCanReloadResource(task)) {
                    // 素材已被用户删除是终态：重新获取只会得到同样结果，不再展示“作品载入失败”的重新获取入口。
                    const assetDeleted = isGenerationOutputAssetDeletedError(error);
                    setNodes((current) =>
                        current.map((node) => {
                            if (node.id !== nodeId || node.metadata?.taskId !== task.id) return node;
                            const applied = generationTaskOutputsApplied(node, task, current);
                            return {
                                ...node,
                                metadata: {
                                    ...node.metadata,
                                    status: applied ? node.metadata.status : NODE_STATUS_ERROR,
                                    resourceReloadAvailable: assetDeleted ? undefined : true,
                                    errorDetails: assetDeleted
                                        ? translate("mtdadaPage.taskRecovery.assetDeleted")
                                        : translate("mtdadaPage.taskRecovery.applyFailed", { error: error instanceof Error ? error.message : translate("mtdadaPage.common.unknownError") }),
                                },
                            };
                        }),
                    );
                }
                throw failure;
            }
        },
        [nodesRef, projectId, setNodes],
    );

    const observeSubscribedGenerationTask = useCallback(
        (taskId: string, signal: AbortSignal, onUpdate?: (task: GenerationTask) => void) =>
            new Promise<GenerationTask>((resolve, reject) => {
                let unsubscribe: (() => void) | undefined;
                let settled = false;
                const cleanup = () => {
                    signal.removeEventListener("abort", onAbort);
                    unsubscribe?.();
                };
                const onAbort = () => {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    reject(new DOMException("Aborted", "AbortError"));
                };
                const onTask = (task: GenerationTask) => {
                    if (settled) return;
                    onUpdate?.(task);
                    if (task.status !== "succeeded" && task.status !== "failed" && task.status !== "cancelled") return;
                    settled = true;
                    cleanup();
                    resolve(task);
                };
                if (signal.aborted) return onAbort();
                signal.addEventListener("abort", onAbort, { once: true });
                unsubscribe = subscribeMtdadaGenerationRecoveryTasks([taskId], onTask);
                if (settled) unsubscribe();
            }),
        [],
    );

    const recoverInterruptedGenerationTasks = useCallback(
        async (startedProjectId: string, signal: AbortSignal, isCurrentProject: () => boolean) => {
            if (!isCurrentProject()) return;
            const recoveryNodes = nodesRef.current.filter((node) => {
                if (node.metadata?.experimentalLayerPlan) return false;
                const pendingAgentContinuation = node.metadata?.agentGenerationContinuation?.status === "pending";
                const aggregateBatchRoot = node.metadata?.isBatchRoot && node.metadata.batchChildIds?.length;
                if (aggregateBatchRoot && !pendingAgentContinuation) return false;
                return (
                    shouldRecoverMtdadaImageOutputs(node) ||
                    pendingAgentContinuation ||
                    node.metadata?.status === NODE_STATUS_LOADING ||
                    node.metadata?.errorDetails === "页面刷新后生成已中断，请重新生成。" ||
                    Boolean(node.metadata?.taskId && node.metadata.status !== NODE_STATUS_SUCCESS)
                );
            });
            const needsDiscovery = recoveryNodes.some((node) => !node.metadata?.taskId && !node.metadata?.agentGenerationContinuation?.taskId);
            let projectTasks: GenerationTask[] = [];
            let discoverySucceeded = false;
            if (needsDiscovery) {
                try {
                    projectTasks = (await listGenerationTasks(100, { projectId: startedProjectId }, undefined, signal)).filter((task) => task.projectId === startedProjectId && task.type.startsWith("mtdada_"));
                    discoverySucceeded = true;
                } catch (error) {
                    if (!isCurrentProject() || (error instanceof Error && error.name === "AbortError")) return;
                    // 发现接口失败不影响已有 taskId 的精确恢复，也不是“查无任务”的证据。
                    message.warning({ key: `mtdada-task-recovery:${startedProjectId}`, content: translate("mtdadaPage.taskRecovery.listUnavailable"), duration: 6 });
                }
                if (
                    discoverySucceeded &&
                    isCurrentProject() &&
                    recoveryNodes.some((node) => !isInterruptedMtdadaPreparation(node) && !node.metadata?.taskId && !node.metadata?.agentGenerationContinuation?.taskId && !projectTasks.some((task) => generationTaskNodeId(task) === node.id))
                ) {
                    message.warning({ key: `mtdada-task-recovery:${startedProjectId}`, content: translate("mtdadaPage.taskRecovery.someNotFound"), duration: 6 });
                }
            }
            if (!isCurrentProject()) return;
            await Promise.all(
                recoveryNodes.map(async (node) => {
                    const discoveredTask = projectTasks.find((task) => generationTaskNodeId(task) === node.id);
                    const taskId = node.metadata?.taskId || node.metadata?.agentGenerationContinuation?.taskId || discoveredTask?.id;
                    if (!taskId) {
                        if (!isCurrentProject()) return;
                        setNodes((current) =>
                            isCurrentProject()
                                ? current.map((item) => {
                                      if (item.id !== node.id || generationRequestsRef.current.has(item.id)) return item;
                                      if (discoverySucceeded && isInterruptedMtdadaPreparation(item)) return { ...item, metadata: resetGenerationTaskMetadata(item.metadata) };
                                      return markMtdadaTaskRecoveryUnconfirmed(item, undefined, translate("mtdadaPage.taskRecovery.recordNotFound"));
                                  })
                                : current,
                        );
                        return;
                    }
                    if (recoveringTaskIdsRef.current.has(taskId)) return;
                    recoveringTaskIdsRef.current.add(taskId);
                    const continuationOnly = !node.metadata?.taskId && node.metadata?.agentGenerationContinuation?.taskId === taskId && !discoveredTask;
                    try {
                        const completed = await observeSubscribedGenerationTask(taskId, signal, (task) => {
                            const live = nodesRef.current.find((item) => item.id === node.id);
                            if (isCurrentProject() && !continuationOnly && live && (!live.metadata?.taskId || live.metadata.taskId === taskId)) bindGenerationTask(node.id, task);
                        });
                        if (!isCurrentProject()) return;
                        await recoverMtdadaGenerationTaskNode({
                            projectId: startedProjectId,
                            node,
                            completed,
                            continuationOnly,
                            nodesRef,
                            setNodes,
                            applyGenerationTaskResult,
                            signal,
                            isCurrentProject,
                        });
                    } catch (error) {
                        if (!isCurrentProject() || (error instanceof Error && error.name === "AbortError")) return;
                        const failure = generationFailureMetadata(error, nodeGenerationPrompt(node));
                        setNodes((current) =>
                            isCurrentProject()
                                ? current.map((item) =>
                                      item.id === node.id && (!item.metadata?.taskId || item.metadata.taskId === taskId)
                                          ? {
                                                ...item,
                                                metadata: {
                                                    ...item.metadata,
                                                    ...(continuationOnly ? {} : markMtdadaTaskRecoveryUnconfirmed(item, item.metadata?.taskId, failure.errorDetails || translate("mtdadaPage.taskRecovery.recoveryUnavailable")).metadata),
                                                    ...(item.metadata?.agentGenerationContinuation?.status === "pending"
                                                        ? {
                                                              agentGenerationContinuation: { ...item.metadata.agentGenerationContinuation, status: "failed" as const },
                                                          }
                                                        : {}),
                                                },
                                            }
                                          : item,
                                  )
                                : current,
                        );
                    } finally {
                        recoveringTaskIdsRef.current.delete(taskId);
                    }
                }),
            );
            if (!isCurrentProject()) return;
            setNodes((current) =>
                isCurrentProject()
                    ? current.map((node) => {
                          return reconcileImageBatchRoot(node, current);
                      })
                    : current,
            );
        },
        [applyGenerationTaskResult, bindGenerationTask, message, nodesRef, observeSubscribedGenerationTask, setNodes],
    );

    /**
     * 重新获取节点已绑定任务的结果：只查询并接回原任务，不重新提交、不重复扣费。
     * 用于页面轮询中断（任务其实仍在后台跑）或结果回写失败；任务未结束时继续观察到终态。
     */
    const resyncGenerationTaskNode = useCallback(
        async (node: MtdadaNodeData) => {
            const taskId = node.metadata?.taskId;
            if (!taskId || recoveringTaskIdsRef.current.has(taskId)) return;
            recoveringTaskIdsRef.current.add(taskId);
            const signal = consumerControllerRef.current.signal;
            const ownsTask = (item: MtdadaNodeData) => item.id === node.id && item.metadata?.taskId === taskId;
            setNodes((current) => current.map((item) => (ownsTask(item) ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined, resourceReloadAvailable: undefined } } : item)));
            try {
                let completed = await observeSubscribedGenerationTask(taskId, signal, (task) => {
                    // 成功结果交给 applyGenerationTaskResult 一次性写入，避免先把旧内容标成完成。
                    if (task.status !== "succeeded" && nodesRef.current.some(ownsTask)) bindGenerationTask(node.id, task);
                });
                if (signal.aborted || !nodesRef.current.some(ownsTask)) return;
                const recovery = await recoverMissingVideoResult(completed, signal);
                if (signal.aborted || !nodesRef.current.some(ownsTask)) return;
                if (recovery) {
                    completed = recovery.task;
                    if (!recovery.recovered) message.info(translate("library.tasks.page.upstreamPending"));
                }
                if (completed.status === "succeeded") await applyGenerationTaskResult(node.id, completed);
            } catch (error) {
                if (signal.aborted || (error instanceof Error && error.name === "AbortError")) return;
                // applyGenerationTaskResult 已写入“可重新获取”的失败态时不覆盖，其余情况保留重新获取入口。
                setNodes((current) =>
                    current.map((item) =>
                        ownsTask(item) && item.metadata?.status === NODE_STATUS_LOADING
                            ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: generationFailureMetadata(error, nodeGenerationPrompt(item)).errorDetails, resourceReloadAvailable: true } }
                            : item,
                    ),
                );
                message.error(translate("mtdadaPage.taskRecovery.resultUnavailable"));
            } finally {
                recoveringTaskIdsRef.current.delete(taskId);
            }
        },
        [applyGenerationTaskResult, bindGenerationTask, message, nodesRef, observeSubscribedGenerationTask, setNodes],
    );

    useEffect(() => {
        const coordinator = recoveryCoordinatorRef.current!;
        if (!projectLoaded) {
            void coordinator.abortAndDrain();
            return;
        }
        void coordinator
            .switchProject(projectId, async (context) => {
                recoveringTaskIdsRef.current.clear();
                consumerControllerRef.current = context.controller;
                await runGenerationConsumer(context.signal, async (signal) => recoverInterruptedGenerationTasks(context.projectId, signal, () => !signal.aborted && context.isCurrentProject()));
            })
            .catch((error) => {
                if (error instanceof Error && error.name === "AbortError") return;
                message.warning({ key: `mtdada-task-recovery:${projectId}`, content: translate("mtdadaPage.taskRecovery.recoveryUnavailableMtdada"), duration: 6 });
            });
        return () => {
            void coordinator.abortAndDrain();
        };
    }, [message, projectId, projectLoaded, recoverInterruptedGenerationTasks]);

    useEffect(
        () => () => {
            void recoveryCoordinatorRef.current?.abortAndDrain();
            consumerControllerRef.current.abort();
            generationRequestsRef.current.forEach((request) => request.controller.abort());
            generationRequestsRef.current.clear();
        },
        [],
    );

    useEffect(() => {
        if (!projectLoaded) return;
        nodes.forEach((node) => {
            const taskId = node.metadata?.taskId;
            if (!taskId || !node.metadata?.content || node.metadata.status !== NODE_STATUS_SUCCESS || (node.type !== MtdadaNodeType.Image && node.type !== MtdadaNodeType.Video && node.type !== MtdadaNodeType.Audio)) return;
            const saveKey = `${taskId}:${node.id}:${domainProjectId || "personal"}${node.metadata.imageLayerGroup ? `:${node.metadata.storageKey}` : ""}`;
            if (autoSavedTaskIdsRef.current.has(saveKey)) return;
            autoSavedTaskIdsRef.current.add(saveKey);
            void runGenerationConsumer(consumerControllerRef.current.signal, async (signal) => {
                await saveGeneratedAsset(node, taskId, signal);
            }).catch((error) => {
                autoSavedTaskIdsRef.current.delete(saveKey);
                if (error instanceof Error && error.name === "AbortError") return;
                const detail = error instanceof Error ? error.message : translate("mtdadaPage.common.unknownError");
                const content = hasRemoteUserDataSyncSession()
                    ? translate(domainProjectId ? "mtdadaPage.taskRecovery.keptProjectSyncFailed" : "mtdadaPage.taskRecovery.keptAssetSyncFailed", { error: detail })
                    : translate("mtdadaPage.taskRecovery.keptLocalSignIn");
                message.warning({
                    key: `mtdada-asset-sync:${projectId}`,
                    content,
                    duration: 4,
                });
            });
        });
    }, [domainProjectId, message, nodes, projectId, projectLoaded, saveGeneratedAsset]);

    return {
        applyGenerationTaskResult,
        bindGenerationTask,
        finishGenerationRequest,
        openNodeTaskDetails,
        resyncGenerationTaskNode,
        runningNodeId,
        setRunningNodeId,
        setTaskDetail,
        startGenerationRequest,
        taskDetail,
        taskDetailLoading,
        taskDetailLogs,
    };
}
