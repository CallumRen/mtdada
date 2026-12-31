import type { Dispatch, SetStateAction } from "react";

import { applyMaterializedGenerationTaskResultToNodes, generationTaskInput } from "@/lib/mtdada/mtdada-generation-task-sync";
import { commitMtdadaGenerationResult, completedGenerationObservationBase } from "@/lib/mtdada/mtdada-generation-result";
import { reconcileImageBatchRoot } from "@/lib/mtdada/mtdada-image-batch-retry";
import { imageLayerCompositeSignature } from "@/lib/mtdada/mtdada-image-layers";
import { findMtdadaNodeAsset, requiresMaterializedMtdadaAsset } from "@/lib/mtdada/mtdada-node-asset";
import { sameMtdadaContent } from "@/lib/mtdada/mtdada-content";
import { parseMtdadaStorageDocument, rebaseMtdadaProjects, serializeMtdadaStorageDocument } from "@/lib/mtdada/mtdada-storage-revision";
import { localForageStorageForScope } from "@/lib/localforage-storage";
import { getActiveUserScope } from "@/lib/user-scope";
import type { GenerationTask, GenerationTaskOutput } from "@/services/api/task-center";
import { generationEffectApplied } from "@/services/generation-consumer-dedupe";
import { ensureMtdadaNodeAsset } from "@/services/project-asset-sync";
import { flushAssetStorePersistence, useAssetStore } from "@/stores/use-asset-store";
import {
    MTDADA_STORE_KEY,
    mtdadaStoreStorageRevision,
    commitPendingMtdadaStorePersistenceLocked,
    flushMtdadaStorePersistence,
    pendingMtdadaStorePersistence,
    rebasePendingMtdadaStorePersistenceAfterGenerationCommitLocked,
    reconcileMtdadaGenerationFailure,
    recordMtdadaStorageDocument,
    registerMtdadaGenerationPersistenceAttempt,
    useMtdadaStore,
    withMtdadaStorePersistenceLock,
    withMtdadaStorePersistenceSuppressed,
    type MtdadaProject,
} from "@/stores/mtdada/use-mtdada-store";
import type { MtdadaAssistantSession, MtdadaConnection, MtdadaNodeData } from "@/types/mtdada";

function throwIfAborted(signal?: AbortSignal) {
    if (signal?.aborted) throw new DOMException("The operation was aborted", "AbortError");
}

export class MtdadaGenerationDurableAckError extends Error {
    readonly cause: unknown;

    constructor(cause: unknown) {
        super(cause instanceof Error ? cause.message : "画布生成副作用持久化失败");
        this.name = "MtdadaGenerationDurableAckError";
        this.cause = cause;
    }
}

export function isMtdadaGenerationDurableAckError(error: unknown): error is MtdadaGenerationDurableAckError {
    return error instanceof MtdadaGenerationDurableAckError;
}

// ACT: 完整交付流程由调用方的 consumer 管理，覆盖素材落盘及后续画布提交。
export async function prepareMtdadaMediaNodeAsset(projectId: string, node: MtdadaNodeData, signal?: AbortSignal): Promise<MtdadaNodeData> {
    throwIfAborted(signal);
    try {
        const assetId = node.metadata?.assetId;
        if (assetId && findMtdadaNodeAsset(useAssetStore.getState().assets, node, projectId)?.id === assetId) return node;
        if (requiresMaterializedMtdadaAsset(node)) throw new Error("生成结果尚未绑定已物化素材，请重新读取结果");
        const project = useMtdadaStore.getState().projects.find((item) => item.id === projectId);
        if (!project) throw new Error("画布项目已不存在，无法登记结果素材");
        const asset = await ensureMtdadaNodeAsset({ mtdadaId: projectId, node, source: node.metadata?.taskId ? "mtdada-generation" : "mtdada-manual", signal });
        await flushAssetStorePersistence();
        throwIfAborted(signal);
        return { ...node, metadata: { ...node.metadata, assetId: asset.assetId } };
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw new MtdadaGenerationDurableAckError(error);
    }
}

function reconcileMaskBatchRoot(nodes: MtdadaNodeData[], rootId?: string) {
    if (!rootId) return nodes;
    return nodes.map((root) => {
        if (root.id !== rootId) return root;
        const reconciled = reconcileImageBatchRoot(root, nodes);
        const primary = nodes.find((child) => child.id === reconciled.metadata?.primaryImageId);
        return primary && !root.metadata?.manualSize ? { ...reconciled, width: primary.width, height: primary.height } : reconciled;
    });
}

type MtdadaGenerationLiveProjectState = Pick<MtdadaProject, "nodes" | "connections" | "chatSessions" | "activeChatId">;
type MtdadaGenerationLiveProjectAdapter = {
    read: () => MtdadaGenerationLiveProjectState;
    write: (state: MtdadaGenerationLiveProjectState) => void;
};

export function createMtdadaGenerationLiveProjectAdapter(input: {
    nodesRef: { current: MtdadaNodeData[] };
    connectionsRef: { current: MtdadaConnection[] };
    chatSessionsRef: { current: MtdadaAssistantSession[] };
    activeChatIdRef: { current: string | null };
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setConnections: Dispatch<SetStateAction<MtdadaConnection[]>>;
    setChatSessions: Dispatch<SetStateAction<MtdadaAssistantSession[]>>;
    setActiveChatId: Dispatch<SetStateAction<string | null>>;
}): MtdadaGenerationLiveProjectAdapter {
    return {
        read: () => ({ nodes: input.nodesRef.current, connections: input.connectionsRef.current, chatSessions: input.chatSessionsRef.current, activeChatId: input.activeChatIdRef.current }),
        write: (state) => {
            input.nodesRef.current = state.nodes;
            input.connectionsRef.current = state.connections;
            input.chatSessionsRef.current = state.chatSessions;
            input.activeChatIdRef.current = state.activeChatId;
            input.setNodes(state.nodes);
            input.setConnections(state.connections);
            input.setChatSessions(state.chatSessions);
            input.setActiveChatId(state.activeChatId);
        },
    };
}

const mtdadaGenerationLiveAdapters = new Map<string, MtdadaGenerationLiveProjectAdapter>();

function mtdadaGenerationLiveAdapterKey(scope: string, projectId: string) {
    return `${scope}\0${projectId}`;
}

export function registerMtdadaGenerationLiveProject(input: { scope: string; projectId: string; adapter: MtdadaGenerationLiveProjectAdapter }) {
    const key = mtdadaGenerationLiveAdapterKey(input.scope, input.projectId);
    mtdadaGenerationLiveAdapters.set(key, input.adapter);
    return () => {
        if (mtdadaGenerationLiveAdapters.get(key) === input.adapter) mtdadaGenerationLiveAdapters.delete(key);
    };
}

function reconcileMtdadaGenerationLiveProject(scope: string, durableDocument: ReturnType<typeof parseMtdadaStorageDocument>, baseProject: MtdadaProject, attemptedProject: MtdadaProject) {
    const adapter = mtdadaGenerationLiveAdapters.get(mtdadaGenerationLiveAdapterKey(scope, attemptedProject.id));
    if (!adapter) return;
    const durableProject = durableDocument.state.projects.find((project) => project.id === attemptedProject.id);
    if (!durableProject) return;
    const live = adapter.read();
    const liveProject: MtdadaProject = { ...attemptedProject, ...live };
    const rebased = rebaseMtdadaProjects({
        document: { ...durableDocument, state: { projects: [durableProject] } },
        baseProjects: [attemptedProject],
        localProjects: [liveProject],
        baseRevision: durableDocument.storageRevision,
    });
    const reconciled = rebased.document.state.projects.find((project) => project.id === attemptedProject.id) ?? durableProject;
    adapter.write({ nodes: reconciled.nodes, connections: reconciled.connections, chatSessions: reconciled.chatSessions, activeChatId: reconciled.activeChatId });
}

export async function applyMtdadaGenerationTaskNodeEffect(input: {
    projectId: string;
    nodeId: string;
    task: GenerationTask;
    output: GenerationTaskOutput;
    effectKey: string;
    signal?: AbortSignal;
    nodesRef: { current: MtdadaNodeData[] };
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
}) {
    throwIfAborted(input.signal);
    const snapshot = input.nodesRef.current;
    const before = snapshot.find((node) => node.id === input.nodeId);
    if (!before) throw new Error("画布中找不到对应任务节点");
    const groupSignature = before.metadata?.imageLayerGroup ? imageLayerCompositeSignature(before.metadata.imageLayerGroup, snapshot) : undefined;
    const groupChanged = (nodes: MtdadaNodeData[]) => {
        if (!groupSignature) return false;
        const group = nodes.find((node) => node.id === input.nodeId)?.metadata?.imageLayerGroup;
        return !group || imageLayerCompositeSignature(group, nodes) !== groupSignature;
    };
    const applied = await applyMaterializedGenerationTaskResultToNodes(snapshot, input.task, input.output, input.effectKey, input.nodeId);
    if (!applied.updated || !applied.node) throw new Error("画布中找不到对应任务节点");
    throwIfAborted(input.signal);
    const node = await prepareMtdadaMediaNodeAsset(input.projectId, applied.node, input.signal);
    const additionalNodes = await Promise.all(applied.additionalNodes.map((child) => prepareMtdadaMediaNodeAsset(input.projectId, child, input.signal)));
    throwIfAborted(input.signal);
    const imageBatchRootId = ["mask", "region"].includes(generationTaskInput(input.task)?.metadata?.edit || "") ? before.metadata?.batchRootId : undefined;
    const previousNodes = input.nodesRef.current;
    if (groupChanged(previousNodes)) throw new MtdadaGenerationDurableAckError(new Error("图层已修改，请按当前图层重新读取结果"));
    const nodes = commitMtdadaGenerationResult(previousNodes, before, node, input.task.id, additionalNodes);
    try {
        await persistMtdadaGenerationEffect({
            projectId: input.projectId,
            effectKey: input.effectKey,
            previousNodes,
            nodes,
            imageBatchRootId,
            completedTaskId: input.task.status === "succeeded" ? input.task.id : undefined,
            signal: input.signal,
        });
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") throw error;
        throw new MtdadaGenerationDurableAckError(error);
    }
    throwIfAborted(input.signal);
    // 持久化已完成；最后一次 await 之后仍按节点合并，保留期间发生的编辑。
    input.setNodes((current) => groupChanged(current) ? current : reconcileMaskBatchRoot(commitMtdadaGenerationResult(current, before, node, input.task.id, additionalNodes), imageBatchRootId));
}

export type MtdadaGenerationEffectInput = {
    projectId: string;
    effectKey: string;
    completedTaskId?: string;
    imageBatchRootId?: string;
    previousNodes?: MtdadaNodeData[];
    nodes?: MtdadaNodeData[];
    previousConnections?: MtdadaConnection[];
    connections?: MtdadaConnection[];
    previousChatSessions?: MtdadaAssistantSession[];
    chatSessions?: MtdadaAssistantSession[];
    previousActiveChatId?: string | null;
    activeChatId?: string | null;
    signal?: AbortSignal;
};

function generationProjectDelta(input: MtdadaGenerationEffectInput, memoryProject: MtdadaProject) {
    const stampedNodes = (input.nodes || []).filter((node) => generationEffectApplied(node.metadata || {}, input.effectKey));
    const stampedSessions = (input.chatSessions || []).filter((session) => generationEffectApplied(session, input.effectKey));

    if (input.connections && !input.previousConnections) throw new Error("生成副作用缺少连接前置快照");

    const baseProject: MtdadaProject = {
        ...memoryProject,
        nodes: input.previousNodes ?? [],
        connections: input.previousConnections ?? [],
        chatSessions: input.previousChatSessions ?? [],
        activeChatId: input.previousActiveChatId !== undefined ? input.previousActiveChatId : memoryProject.activeChatId,
    };
    const localProject: MtdadaProject = {
        ...baseProject,
        nodes: input.nodes ? (input.previousNodes ? input.nodes : stampedNodes) : baseProject.nodes,
        connections: input.connections ?? baseProject.connections,
        chatSessions: input.chatSessions ? (input.previousChatSessions ? input.chatSessions : stampedSessions) : baseProject.chatSessions,
        activeChatId: input.activeChatId !== undefined ? input.activeChatId : baseProject.activeChatId,
        updatedAt: new Date().toISOString(),
    };
    return { baseProject, localProject, stamped: stampedNodes.length > 0 || stampedSessions.length > 0 };
}

function rebaseCommittedMtdadaGenerationOntoLiveProject(scope: string, projectId: string, committedDocument: ReturnType<typeof parseMtdadaStorageDocument>, liveBaseProject: MtdadaProject, baseRevision: number) {
    const committedProject = committedDocument.state.projects.find((project) => project.id === projectId);
    if (!committedProject) return undefined;
    const storeProject = getActiveUserScope() === scope ? useMtdadaStore.getState().projects.find((project) => project.id === projectId) : undefined;
    const liveAdapter = mtdadaGenerationLiveAdapters.get(mtdadaGenerationLiveAdapterKey(scope, projectId));
    const liveState = liveAdapter?.read();
    const liveProject: MtdadaProject = {
        ...(storeProject ?? committedProject),
        ...(liveState ?? {}),
    };
    const liveDocument = {
        ...committedDocument,
        state: {
            projects: committedDocument.state.projects.map((project) => (project.id === projectId ? liveProject : project)),
        },
    };
    return rebaseMtdadaProjects({
        document: liveDocument,
        baseProjects: [liveBaseProject],
        localProjects: [committedProject],
        baseRevision,
    }).document.state.projects.find((project) => project.id === projectId);
}

export async function persistMtdadaGenerationEffect(input: MtdadaGenerationEffectInput) {
    throwIfAborted(input.signal);
    const scope = getActiveUserScope();
    if (!useMtdadaStore.getState().projects.some((project) => project.id === input.projectId)) {
        const { loadMtdadaProjectForEditing } = await import("@/services/user-data-sync");
        await loadMtdadaProjectForEditing(input.projectId);
        throwIfAborted(input.signal);
        if (scope !== getActiveUserScope()) throw new Error("账号已切换，无法写入生成结果");
    }
    const baseRevision = mtdadaStoreStorageRevision(scope);
    const memoryProjects = useMtdadaStore.getState().projects;
    const memoryProject = memoryProjects.find((candidate) => candidate.id === input.projectId);
    if (!memoryProject) throw new Error("画布项目不存在，无法持久化生成副作用");

    const delta = generationProjectDelta(input, memoryProject);
    if (!delta.stamped) throw new Error("生成副作用缺少持久幂等标记");

    const unregisterAttempt = registerMtdadaGenerationPersistenceAttempt(scope, input.projectId, input.effectKey, {
        previousNodes: input.previousNodes,
        nodes: input.nodes,
        previousChatSessions: input.previousChatSessions,
        chatSessions: input.chatSessions,
    });

    try {
        return await withMtdadaStorePersistenceLock(
            scope,
            async () => {
            let latestDurable: ReturnType<typeof parseMtdadaStorageDocument> | undefined;
            let generationCommittedProject: MtdadaProject | undefined;
            let reconcileLiveOnFailure = false;
            try {
                throwIfAborted(input.signal);
                const storage = localForageStorageForScope(scope);
                await commitPendingMtdadaStorePersistenceLocked(scope);
                throwIfAborted(input.signal);

                const durable = parseMtdadaStorageDocument(await storage.getItem(MTDADA_STORE_KEY), memoryProjects);
                latestDurable = durable;
                throwIfAborted(input.signal);
                const baseProject = input.completedTaskId ? {
                    ...delta.baseProject,
                    nodes: completedGenerationObservationBase(delta.baseProject.nodes, delta.localProject.nodes, durable.state.projects.find((project) => project.id === input.projectId)?.nodes ?? [], input.completedTaskId, input.effectKey),
                } : delta.baseProject;
                const rebased = rebaseMtdadaProjects({
                    document: durable,
                    baseProjects: [baseProject],
                    localProjects: [delta.localProject],
                    baseRevision,
                });
                // The rebaser already resolves concurrent fields in favor of the
                // latest durable value and merges unrelated generated fields.
                // Commit that final document instead of rejecting the whole result.
                if (rebased.conflicts.some((conflict) => conflict.reason !== "concurrent-update")) {
                    reconcileLiveOnFailure = true;
                    throw new Error("画布生成副作用与已删除内容冲突");
                }

                // 批量子图并发完成时，在锁内从最新子图派生主图，避免争写父节点。
                if (input.imageBatchRootId) {
                    rebased.document.state.projects = rebased.document.state.projects.map((project) => project.id === input.projectId
                        ? { ...project, nodes: reconcileMaskBatchRoot(project.nodes, input.imageBatchRootId) }
                        : project);
                }

                throwIfAborted(input.signal);
                await storage.setItem(MTDADA_STORE_KEY, serializeMtdadaStorageDocument(rebased.document));
                // Dedicated generation setItem resolving is the commit point. From here, abort or ordinary persistence failures cannot negate the committed effect.
                latestDurable = rebased.document;
                generationCommittedProject = rebased.document.state.projects.find((candidate) => candidate.id === input.projectId);
                recordMtdadaStorageDocument(scope, rebased.document);
                rebasePendingMtdadaStorePersistenceAfterGenerationCommitLocked(scope, rebased.document);

                while (pendingMtdadaStorePersistence(scope)) {
                    const ordinaryDocument = await commitPendingMtdadaStorePersistenceLocked(scope);
                    if (ordinaryDocument) {
                        latestDurable = ordinaryDocument;
                        recordMtdadaStorageDocument(scope, ordinaryDocument);
                    }
                }

                const finalDocument = parseMtdadaStorageDocument(await storage.getItem(MTDADA_STORE_KEY), rebased.document.state.projects);
                latestDurable = finalDocument;
                recordMtdadaStorageDocument(scope, finalDocument);
                const persistedProject = rebaseCommittedMtdadaGenerationOntoLiveProject(scope, input.projectId, finalDocument, memoryProject, baseRevision) ?? generationCommittedProject;
                if (!persistedProject) throw new Error("画布项目不存在，无法确认生成副作用");
                if (getActiveUserScope() === scope) {
                    const publish = () => {
                        useMtdadaStore.setState((state) => ({
                            projects: state.projects.map((project) => (project.id === input.projectId ? persistedProject : project)),
                        }));
                    };
                    const durableProject = finalDocument.state.projects.find((project) => project.id === input.projectId);
                    // 只有已落盘的快照才能跳过普通保存。rebase 带回的编辑仍是脏数据，
                    // 否则 store 已接受编辑、后续 updateProject 判定无变化，刷新就会丢失。
                    if (sameMtdadaContent(durableProject, persistedProject) && JSON.stringify(durableProject?.viewport) === JSON.stringify(persistedProject.viewport)) {
                        withMtdadaStorePersistenceSuppressed(publish);
                    } else {
                        publish();
                    }
                }
                return persistedProject;
            } catch (error) {
                if (generationCommittedProject) {
                    if (latestDurable) {
                        recordMtdadaStorageDocument(scope, latestDurable);
                        return rebaseCommittedMtdadaGenerationOntoLiveProject(scope, input.projectId, latestDurable, memoryProject, baseRevision) ?? generationCommittedProject;
                    }
                    return generationCommittedProject;
                }
                if (latestDurable) {
                    recordMtdadaStorageDocument(scope, latestDurable);
                    reconcileMtdadaGenerationFailure(scope, latestDurable.state.projects);
                    if (reconcileLiveOnFailure) reconcileMtdadaGenerationLiveProject(scope, latestDurable, delta.baseProject, delta.localProject);
                }
                throw error;
            }
            },
            { requireCrossRealmLock: true },
        );
    } finally {
        unregisterAttempt();
    }
}
