import { translate } from "@/i18n";
import { nanoid } from "nanoid";

import { NODE_DEFAULT_SIZE } from "@/constant/mtdada";
import { canGenerateImageInPlace, findAvailableGenerationGroupPosition, imageGenerationChildPosition, imageGenerationGroupSize } from "@/lib/mtdada/mtdada-generation-layout";
import { cancelIncompleteImageBatch, hasImageBatchResult, reconcileImageBatchRoot, retireImageBatchChildren } from "@/lib/mtdada/mtdada-image-batch-retry";
import { buildImageGenerationNodeTitle, manualNodeTitle } from "@/lib/mtdada/mtdada-generation-title";
import { fitImageNodeSize, imageNodeSizeFromRatio } from "@/lib/mtdada/mtdada-node-size";
import { mtdadaImageReferenceLimitError, buildImageGenerationMetadata, getGenerationCount, isGenerationCanceled, resetGenerationTaskMetadata, runMtdadaGenerationTaskToConsumer } from "@/lib/mtdada/mtdada-project-generation";
import { imageGenerationReferenceConnections } from "@/lib/mtdada/mtdada-resource-references";
import { followsReferenceImageSize } from "@/lib/mtdada/mtdada-reference-image-size";
import { mtdadaGenerationPromptMetadata } from "@/lib/mtdada/mtdada-generation-submission";
import { batchOutputResultPending } from "@/lib/mtdada/mtdada-batch-references";
import { layeredGenerationCapability, parseLayeredGenerationMetadata } from "@/lib/mtdada/mtdada-image-layers";
import { mediaVersionFieldsBeforeReplace } from "@/lib/mtdada/mtdada-media-versions";
import { commitProducedModel } from "@/lib/mtdada/produced-model";
import { CONTENT_MODERATION_ERROR_CODE, generationFailureMetadata, type GenerationFailureMetadata } from "@/lib/generation-error";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import { useMtdadaStore } from "@/stores/mtdada/use-mtdada-store";

import type { MtdadaGenerationExecution } from "./mtdada-generation-executor-types";

const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;
const NODE_STATUS_IDLE = "idle" as const;

export async function executeImageGeneration(
    {
        nodeId,
        sourceNode,
        mtdadaNodes,
        mtdadaConnections,
        prompt,
        effectivePrompt,
        generationConfig,
        generationContext,
        controller,
        projectId,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setDialogNodeId,
        startGenerationRequest,
        finishGenerationRequest,
        bindGenerationTask,
        applyGenerationTaskResult,
        styleMetadata,
        skillMetadata,
        taskContext,
        retryContext,
        showError,
        registerPendingNodeIds,
    }: MtdadaGenerationExecution,
    runTask?: Parameters<typeof runMtdadaGenerationTaskToConsumer>[1]["runTask"],
) {
    const referenceLimitError = mtdadaImageReferenceLimitError(generationConfig, generationContext.referenceImages);
    if (referenceLimitError) {
        showError(referenceLimitError);
        return;
    }
    // 原生分层一次生成一组，不能按普通生图的拆单逻辑重复提交上游计费任务。
    const layeredGeneration = parseLayeredGenerationMetadata(sourceNode?.metadata?.layeredGeneration, layeredGenerationCapability(generationConfig, generationConfig.model));
    const count = layeredGeneration ? 1 : getGenerationCount(generationConfig.count);
    const isConfigNode = sourceNode?.type === MtdadaNodeType.Config;
    const isImageNode = sourceNode?.type === MtdadaNodeType.Image;
    const isExistingImageNode = isImageNode && hasImageBatchResult(sourceNode);
    const reuseSourceNode = canGenerateImageInPlace(sourceNode, count);
    const keepBatchResult = reuseSourceNode && batchOutputResultPending(sourceNode?.metadata);
    const retired = reuseSourceNode && sourceNode ? retireImageBatchChildren(sourceNode, mtdadaNodes, mtdadaConnections) : { nodes: mtdadaNodes, connections: mtdadaConnections, removedIds: [] as string[] };
    const workingNodes = retired.nodes;
    const workingConnections = retired.connections;
    // 已有图片生成新结果并保留旧版本；参考图只来自入边，避免把旧结果误当成自身输入。
    const referenceImages = generationContext.referenceImages;
    const generationType = referenceImages.length ? ("edit" as const) : ("generation" as const);
    const generationMetadata = buildImageGenerationMetadata(generationType, generationConfig, count, referenceImages);
    // 生成会把实际尺寸写回节点；来源尺寸不是用户所选时保留跟随标记，换参考图后重新生成仍取新参考图比例。
    const sizeSourceMetadata = followsReferenceImageSize(sourceNode) ? { imageSizeSource: "reference" as const } : {};
    const parentConfig = NODE_DEFAULT_SIZE[isConfigNode ? MtdadaNodeType.Config : isImageNode ? MtdadaNodeType.Image : MtdadaNodeType.Text];
    const imageDefaults = NODE_DEFAULT_SIZE[MtdadaNodeType.Image];
    // 生成中占位框按设置比例显示，避免 16:9 任务显示成默认 340x240。
    const requestedImageSize = imageNodeSizeFromRatio(generationConfig.size || "auto");
    const imageConfig = requestedImageSize || imageDefaults;
    // auto 图生图沿用来源节点尺寸；用户明确选择比例时必须以目标比例创建节点。
    const referenceNode = referenceImages.length === 1 ? mtdadaNodes.find((node) => node.id === referenceImages[0].id && node.type === MtdadaNodeType.Image) : undefined;
    const referenceSize = referenceImages.length === 1 && referenceImages[0].width && referenceImages[0].height ? fitImageNodeSize(referenceImages[0].width, referenceImages[0].height) : undefined;
    const imageSizeSource = requestedImageSize ? undefined : isExistingImageNode ? sourceNode : referenceNode;
    const outputNodeSize =
        reuseSourceNode && sourceNode?.metadata?.manualSize
            ? { width: sourceNode.width, height: sourceNode.height }
            : !requestedImageSize && !isExistingImageNode && referenceSize
              ? referenceSize
              : imageSizeSource
                ? fitImageNodeSize(imageSizeSource.metadata?.naturalWidth || imageSizeSource.width, imageSizeSource.metadata?.naturalHeight || imageSizeSource.height)
                : imageConfig;
    const parentPosition = sourceNode?.position || { x: 0, y: 0 };
    const parentWidth = sourceNode?.width || parentConfig.width;
    const parentHeight = sourceNode?.height || parentConfig.height;
    const rootId = reuseSourceNode ? nodeId : nanoid();
    const childIds = count > 1 ? Array.from({ length: count }, () => nanoid()) : [];
    const targetIds = count > 1 ? childIds : [rootId];
    registerPendingNodeIds(reuseSourceNode ? childIds : [rootId, ...childIds]);
    const rootWidth = outputNodeSize.width;
    const rootHeight = outputNodeSize.height;
    const preferredPosition = {
        x: parentPosition.x + parentWidth + 96,
        y: parentPosition.y + parentHeight / 2 - rootHeight / 2,
    };
    const rootPosition = reuseSourceNode ? parentPosition : findAvailableGenerationGroupPosition(workingNodes, preferredPosition, imageGenerationGroupSize({ width: rootWidth, height: rootHeight }, outputNodeSize, childIds.length));
    // 原位重新生成沿用用户起的名称，同批子图按「名称 · 序号」命名；新建的结果组仍按提示词命名。
    const keptTitle = reuseSourceNode ? manualNodeTitle(mtdadaNodes.find((node) => node.id === nodeId)) : undefined;

    const rootNode: MtdadaNodeData = {
        id: rootId,
        type: MtdadaNodeType.Image,
        title: keptTitle ?? buildImageGenerationNodeTitle(effectivePrompt, sourceNode),
        position: rootPosition,
        width: rootWidth,
        height: rootHeight,
        metadata: {
            ...resetGenerationTaskMetadata(reuseSourceNode ? sourceNode?.metadata : undefined, NODE_STATUS_LOADING),
            manualTitle: Boolean(keptTitle),
            // 原位生成会清空旧图，先把它登记进版本历史，失败时也能从版本面板恢复。
            ...(reuseSourceNode && count <= 1 ? mediaVersionFieldsBeforeReplace(sourceNode) : {}),
            imageLayerGroup: undefined,
            layerDecomposition: undefined,
            layeredGeneration: layeredGeneration ? { enabled: true, ...layeredGeneration } : undefined,
            imageLayerWorkflow: undefined,
            experimentalLayerPlan: undefined,
            layerExtraction: undefined,
            ...mtdadaGenerationPromptMetadata(prompt, effectivePrompt),
            status: NODE_STATUS_LOADING,
            size: generationConfig.size,
            ...sizeSourceMetadata,
            isBatchRoot: count > 1,
            batchChildIds: count > 1 ? childIds : undefined,
            batchFailedCount: count > 1 ? 0 : undefined,
            batchUsesReferenceImages: referenceImages.length > 0,
            primaryImageId: undefined,
            content: keepBatchResult ? sourceNode?.metadata?.content : reuseSourceNode ? "" : undefined,
            storageKey: keepBatchResult ? sourceNode?.metadata?.storageKey : undefined,
            assetId: keepBatchResult ? sourceNode?.metadata?.assetId : undefined,
            ...generationMetadata,
            ...styleMetadata,
            ...skillMetadata,
            imageBatchExpanded: count > 1 ? true : undefined,
            generationErrorCode: undefined,
            resourceReloadAvailable: undefined,
            failedPromptFingerprint: undefined,
        },
    };
    const childNodes: MtdadaNodeData[] = childIds.map((id, index) => ({
        id,
        type: MtdadaNodeType.Image,
        title: keptTitle ? `${keptTitle} · ${index + 1}` : buildImageGenerationNodeTitle(effectivePrompt, sourceNode, index, count),
        position: imageGenerationChildPosition(rootNode.position, rootNode.width, outputNodeSize, index),
        width: outputNodeSize.width,
        height: outputNodeSize.height,
        metadata: {
            ...mtdadaGenerationPromptMetadata(prompt, effectivePrompt),
            manualTitle: Boolean(keptTitle),
            status: NODE_STATUS_LOADING,
            size: generationConfig.size,
            ...sizeSourceMetadata,
            batchRootId: rootId,
            ...generationMetadata,
            ...styleMetadata,
            ...skillMetadata,
            generationErrorCode: undefined,
            resourceReloadAvailable: undefined,
            failedPromptFingerprint: undefined,
        },
    }));
    const connectsSelf = !isExistingImageNode || referenceImages.some((img) => img.id === nodeId);
    const batchConnections = [
        ...(reuseSourceNode ? [] : imageGenerationReferenceConnections(nodeId, rootId, workingNodes, workingConnections, nanoid)),
        ...(reuseSourceNode || !connectsSelf ? [] : [{ id: nanoid(), fromNodeId: nodeId, toNodeId: rootId }]),
        ...childIds.map((childId) => ({ id: nanoid(), fromNodeId: rootId, toNodeId: childId })),
    ];

    const nextNodes: MtdadaNodeData[] = [
        ...workingNodes.map((node) => {
            if (node.id !== nodeId) return node;
            if (isConfigNode) return { ...node, metadata: { ...node.metadata, ...mtdadaGenerationPromptMetadata(prompt, effectivePrompt), status: NODE_STATUS_LOADING, errorDetails: undefined } };
            if (reuseSourceNode) return { ...node, position: rootNode.position, width: rootNode.width, height: rootNode.height, title: rootNode.title, metadata: rootNode.metadata };
            if (isImageNode) return node;
            const sourceTitle = manualNodeTitle(node);
            return {
                ...node,
                type: MtdadaNodeType.Text,
                title: sourceTitle ?? (prompt.slice(0, 32) || "Prompt"),
                width: parentConfig.width,
                height: parentConfig.height,
                metadata: { ...node.metadata, manualTitle: Boolean(sourceTitle), content: prompt, richText: undefined, prompt, composerContent: prompt, status: NODE_STATUS_SUCCESS, fontSize: 14, errorDetails: undefined },
            };
        }),
        ...(reuseSourceNode ? [] : [rootNode]),
        ...childNodes,
    ];

    setNodes(nextNodes);
    setConnections((current) => {
        const removed = new Set(retired.removedIds);
        const nextConnections = [...current.filter((connection) => !removed.has(connection.fromNodeId) && !removed.has(connection.toNodeId)), ...batchConnections];
        if (projectId) {
            useMtdadaStore.getState().updateProject(projectId, { nodes: nextNodes, connections: nextConnections });
        }
        return nextConnections;
    });
    setSelectedNodeIds(new Set([nodeId]));
    setSelectedConnectionId(null);
    setDialogNodeId(nodeId);

    targetIds.forEach((targetId) => startGenerationRequest(targetId, nodeId, nodeId, controller));
    if (count > 1) startGenerationRequest(rootId, nodeId, nodeId, controller);
    let hasSuccess = false;
    let hasFailure = false;
    let failureCount = 0;
    let representativeFailure: GenerationFailureMetadata | undefined;
    await Promise.all(
        targetIds.map(async (targetId) => {
            try {
                await runMtdadaGenerationTaskToConsumer(
                    {
                        projectId,
                        nodeId: targetId,
                        ...retryContext,
                        mode: "image",
                        prompt: effectivePrompt,
                        config: { ...generationConfig, count: "1" },
                        referenceImages,
                        signal: controller.signal,
                        metadata: {
                            assetTitle: childNodes.find((node) => node.id === targetId)?.title || rootNode.title,
                            sourceNodeId: nodeId,
                            ...(layeredGeneration ? { layeredGeneration: { enabled: true, ...layeredGeneration } } : {}),
                            ...taskContext,
                            resolvedCharacterVersions: generationContext.resolvedCharacterVersions,
                            promptTemplateOperation: sourceNode?.metadata?.promptTemplateOperation,
                            promptTemplateVariables: sourceNode?.metadata?.promptTemplateVariables,
                            ...styleMetadata,
                            ...skillMetadata,
                        },
                    },
                    {
                        runTask,
                        bindTask: (task) => bindGenerationTask(targetId, task),
                        consumeTask: (task) => applyGenerationTaskResult(targetId, task),
                    },
                );
                if (targetId !== rootId) {
                    setNodes((current) => {
                        const child = current.find((node) => node.id === targetId);
                        const root = current.find((node) => node.id === rootId);
                        if (!child || !hasImageBatchResult(child) || !root || root.metadata?.primaryImageId) return current;
                        const center = { x: root.position.x + root.width / 2, y: root.position.y + root.height / 2 };
                        const geometry = root.metadata?.locked
                            ? {}
                            : {
                                  width: child.width,
                                  height: child.height,
                                  position: { x: center.x - child.width / 2, y: center.y - child.height / 2 },
                              };
                        const updated = current.map((node) =>
                            node.id === rootId
                                ? {
                                      ...node,
                                      ...geometry,
                                      metadata: commitProducedModel(
                                          {
                                              ...node.metadata,
                                              content: child.metadata?.content,
                                              storageKey: child.metadata?.storageKey,
                                              mimeType: child.metadata?.mimeType,
                                              bytes: child.metadata?.bytes,
                                              naturalWidth: child.metadata?.naturalWidth,
                                              naturalHeight: child.metadata?.naturalHeight,
                                              assetId: child.metadata?.assetId,
                                              primaryImageId: targetId,
                                              status: NODE_STATUS_SUCCESS,
                                          },
                                          child.metadata?.producedModel,
                                      ),
                                  }
                                : node,
                        );
                        if (projectId) useMtdadaStore.getState().updateProject(projectId, { nodes: updated });
                        return updated;
                    });
                }
                hasSuccess = true;
                if (isConfigNode) setNodes((current) => current.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_SUCCESS, errorDetails: undefined } } : node)));
                return true;
            } catch (error) {
                if (isGenerationCanceled(error)) return false;
                const failure = generationFailureMetadata(error, prompt);
                if (!representativeFailure || failure.generationErrorCode === CONTENT_MODERATION_ERROR_CODE) representativeFailure = failure;
                hasFailure = true;
                failureCount += 1;
                setNodes((current) => {
                    const next = current.map((node) => (node.id === targetId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_ERROR, ...failure } } : node));
                    if (projectId) useMtdadaStore.getState().updateProject(projectId, { nodes: next });
                    return next;
                });
                return false;
            } finally {
                finishGenerationRequest(targetId, controller);
            }
        }),
    );
    if (count > 1) finishGenerationRequest(rootId, controller);
    if (controller.signal.aborted) {
        setNodes((current) => {
            const cancelled = cancelIncompleteImageBatch(rootId, childIds, current, []);
            if (cancelled.removedIds.length) {
                const removed = new Set(cancelled.removedIds);
                setConnections((connections) => connections.filter((connection) => !removed.has(connection.fromNodeId) && !removed.has(connection.toNodeId)));
            }
            return cancelled.nodes.map((node) => (node.id === nodeId && isConfigNode && node.metadata?.status === NODE_STATUS_LOADING ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_IDLE, errorDetails: undefined } } : node));
        });
        return;
    }
    if (hasFailure) showError(hasSuccess ? translate("mtdadaPage.generation.someImagesFailed") : translate("mtdadaPage.generation.allImagesFailed"));
    setNodes((current) => {
        const next = current.map((node) => {
            if (node.id === nodeId && isConfigNode) {
                return {
                    ...node,
                    metadata: {
                        ...node.metadata,
                        status: hasSuccess ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR,
                        ...(hasSuccess ? { errorDetails: undefined, generationErrorCode: undefined, failedPromptFingerprint: undefined } : representativeFailure || { errorDetails: translate("mtdadaPage.generation.allImagesFailed") }),
                    },
                };
            }
            if (node.id === rootId) {
                if (count > 1) return reconcileImageBatchRoot(node, current);
                return {
                    ...node,
                    metadata: {
                        ...node.metadata,
                        status: hasSuccess ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR,
                        batchFailedCount: count > 1 ? failureCount : undefined,
                        ...(hasSuccess ? { errorDetails: undefined, generationErrorCode: undefined, failedPromptFingerprint: undefined } : representativeFailure || { errorDetails: translate("mtdadaPage.generation.allImagesFailed") }),
                    },
                };
            }
            return node;
        });
        if (projectId) useMtdadaStore.getState().updateProject(projectId, { nodes: next });
        return next;
    });
}
