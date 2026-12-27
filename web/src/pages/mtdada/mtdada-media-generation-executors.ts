import { nanoid } from "nanoid";

import { NODE_DEFAULT_SIZE } from "@/constant/mtdada";
import { canGenerateMediaInPlace, findAvailableGenerationGroupPosition } from "@/lib/mtdada/mtdada-generation-layout";
import { buildGenerationNodeTitle, manualNodeTitle } from "@/lib/mtdada/mtdada-generation-title";
import { nodeSizeFromRatio } from "@/lib/mtdada/mtdada-node-size";
import { nextMtdadaVersionLabel } from "@/lib/mtdada/mtdada-layout";
import { buildAudioGenerationMetadata, buildVideoGenerationMetadata, generationReferenceUrls, resetGenerationTaskMetadata, runMtdadaGenerationTaskToConsumer, videoDraftFinalResolutions } from "@/lib/mtdada/mtdada-project-generation";
import { mtdadaGenerationPromptMetadata } from "@/lib/mtdada/mtdada-generation-submission";
import { getGenerationResourceNodes } from "@/lib/mtdada/mtdada-resource-references";
import { mediaVersionFieldsBeforeReplace } from "@/lib/mtdada/mtdada-media-versions";
import { restoreVideoDraftAfterUpgradeFailure } from "@/lib/mtdada/mtdada-task-state";
import { producedModelCandidateForGeneration } from "@/lib/mtdada/produced-model";
import { isDoubaoAudioConfig, isEvoLinkSeedAudioConfig } from "@/lib/audio-generation";
import { formatVideoResolutionLabel } from "@/lib/video-generation-options";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

import type { MtdadaGenerationExecution } from "./mtdada-generation-executor-types";

const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;

export async function executeVideoGeneration({
    nodeId,
    sourceNode,
    mtdadaNodes,
    prompt,
    effectivePrompt,
    generationConfig,
    generationContext,
    controller,
    projectId,
    mtdadaConnections,
    setNodes,
    setConnections,
    startGenerationRequest,
    finishGenerationRequest,
    bindGenerationTask,
    applyGenerationTaskResult,
    registerPendingNodeIds,
    styleMetadata,
    skillMetadata,
    taskContext,
    retryContext,
}: MtdadaGenerationExecution) {
    const draftMode = generationConfig.videoDraftMode === true;
    const spec = nodeSizeFromRatio(generationConfig.size, NODE_DEFAULT_SIZE[MtdadaNodeType.Video].width, NODE_DEFAULT_SIZE[MtdadaNodeType.Video].height) || NODE_DEFAULT_SIZE[MtdadaNodeType.Video];
    const sourceHasVideo = sourceNode?.type === MtdadaNodeType.Video && Boolean(sourceNode.metadata?.content || sourceNode.metadata?.storageKey);
    const createDraftSibling = draftMode && sourceHasVideo;
    const reuseSourceNode = !createDraftSibling && canGenerateMediaInPlace(sourceNode, MtdadaNodeType.Video);
    const isExistingVideoNode = sourceHasVideo && !reuseSourceNode;
    const videoId = reuseSourceNode ? nodeId : nanoid();
    const versionRootId = isExistingVideoNode && sourceNode ? sourceNode.metadata?.versionOfNodeId || sourceNode.id : undefined;
    const parent = sourceNode?.position || { x: 0, y: 0 };
    const videoGenerationMetadata = buildVideoGenerationMetadata(sourceNode, generationContext, generationConfig);
    // 原位重新生成沿用用户起的名称（命名标记随旧 metadata 一起保留）；新建的结果节点仍按提示词命名。
    const keptVideoTitle = reuseSourceNode ? manualNodeTitle(mtdadaNodes.find((node) => node.id === nodeId)) : undefined;
    const videoNode: MtdadaNodeData = {
        id: videoId,
        type: MtdadaNodeType.Video,
        title: keptVideoTitle ?? buildGenerationNodeTitle(effectivePrompt, "Generated Video"),
        position: reuseSourceNode ? sourceNode!.position : { x: parent.x + (sourceNode?.width || spec.width) + 96, y: parent.y },
        width: reuseSourceNode ? sourceNode!.width : spec.width,
        height: reuseSourceNode ? sourceNode!.height : spec.height,
        metadata: {
            // 就地重生成不能继承旧任务的计时字段；媒体内容与提示词不在清理范围内。
            ...resetGenerationTaskMetadata(reuseSourceNode ? sourceNode?.metadata : undefined, NODE_STATUS_LOADING),
            manualTitle: Boolean(keptVideoTitle),
            ...(reuseSourceNode ? mediaVersionFieldsBeforeReplace(sourceNode) : {}),
            taskCreatedAt: new Date().toISOString(),
            ...mtdadaGenerationPromptMetadata(prompt, effectivePrompt),
            status: NODE_STATUS_LOADING,
            errorDetails: undefined,
            generationErrorCode: undefined,
            resourceReloadAvailable: undefined,
            failedPromptFingerprint: undefined,
            model: generationConfig.model,
            producedModelCandidate: producedModelCandidateForGeneration(generationConfig),
            size: generationConfig.size,
            seconds: generationConfig.videoSeconds,
            vquality: generationConfig.vquality,
            generateAudio: generationConfig.videoGenerateAudio,
            watermark: generationConfig.videoWatermark,
            references: generationReferenceUrls(generationContext),
            ...videoGenerationMetadata,
            videoDraftStage: draftMode ? "draft_generating" : undefined,
            videoDraftSourceTaskId: undefined,
            videoDraftResolution: undefined,
            videoDraftError: undefined,
            videoReferenceMode:
                sourceNode?.metadata?.videoReferenceMode ??
                (sourceNode?.type === MtdadaNodeType.Video && videoGenerationMetadata.videoEditOperation === "reference_to_video" && !videoGenerationMetadata.videoStartFrameNodeId && !videoGenerationMetadata.videoEndFrameNodeId ? "all" : undefined),
            ...styleMetadata,
            ...skillMetadata,
        },
    };
    registerPendingNodeIds([videoId]);
    // 待生成版本先加入版本族，但只有成功结果才能替换当前主版本。
    setNodes((current) => {
        if (reuseSourceNode) return current.map((node) => (node.id === nodeId ? { ...node, ...videoNode } : node));
        if (createDraftSibling) return [...current, { ...videoNode, position: findAvailableGenerationGroupPosition(current, videoNode.position, videoNode) }];
        if (!isExistingVideoNode || !sourceNode) return [...current.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_SUCCESS } } : node)), videoNode];
        const rootId = versionRootId!;
        const nextLabel = nextMtdadaVersionLabel(rootId, current);
        const hasPrimaryVersion = current.some((node) => (node.metadata?.versionOfNodeId || node.id) === rootId && node.metadata?.versionPrimary);
        return [
            ...current.map((node) => {
                if ((node.metadata?.versionOfNodeId || node.id) !== rootId) return node;
                return {
                    ...node,
                    metadata: {
                        ...node.metadata,
                        versionOfNodeId: rootId,
                        versionLabel: node.metadata?.versionLabel || "A",
                        versionPrimary: node.metadata?.versionPrimary || (!hasPrimaryVersion && node.id === sourceNode.id),
                        status: node.id === nodeId ? NODE_STATUS_SUCCESS : node.metadata?.status,
                    },
                };
            }),
            { ...videoNode, metadata: { ...videoNode.metadata, versionOfNodeId: rootId, versionLabel: nextLabel, versionPrimary: false } },
        ];
    });
    // 重新生成已有视频时，新节点继承源视频的上游连接，与源视频保持并行关系，而不是作为其下游子节点。
    if (!reuseSourceNode) {
        setConnections((current) => {
            if (!isExistingVideoNode) return [...current, { id: nanoid(), fromNodeId: nodeId, toNodeId: videoId }];
            return [...current, ...mtdadaConnections.filter((connection) => connection.toNodeId === nodeId).map((connection) => ({ ...connection, id: nanoid(), toNodeId: videoId }))];
        });
    }

    startGenerationRequest(videoId, nodeId, nodeId, controller);
    try {
        await runMtdadaGenerationTaskToConsumer(
            {
                projectId,
                nodeId: videoId,
                ...retryContext,
                mode: "video",
                prompt: effectivePrompt,
                config: generationConfig,
                referenceImages: generationContext.referenceImages,
                referenceVideos: generationContext.referenceVideos,
                referenceAudios: generationContext.referenceAudios,
                signal: controller.signal,
                metadata: {
                    assetTitle: videoNode.title,
                    sourceNodeId: nodeId,
                    ...taskContext,
                    resolvedCharacterVersions: generationContext.resolvedCharacterVersions,
                    resolvedCharacterVoices: generationContext.resolvedCharacterVoices,
                    promptTemplateOperation: sourceNode?.metadata?.promptTemplateOperation,
                    promptTemplateVariables: sourceNode?.metadata?.promptTemplateVariables,
                    ...videoGenerationMetadata,
                    ...styleMetadata,
                    ...skillMetadata,
                },
            },
            {
                bindTask: (task) => bindGenerationTask(videoId, task),
                consumeTask: (task) => applyGenerationTaskResult(videoId, task),
            },
        );
    } finally {
        finishGenerationRequest(videoId, controller);
    }
}

export async function executeVideoDraftUpgrade(
    {
        nodeId,
        generationConfig,
        sourceNode,
        controller,
        projectId,
        taskContext,
        setNodes,
        bindGenerationTask,
        applyGenerationTaskResult,
        showError,
    }: Pick<MtdadaGenerationExecution, "nodeId" | "generationConfig" | "sourceNode" | "controller" | "projectId" | "taskContext" | "setNodes" | "bindGenerationTask" | "applyGenerationTaskResult" | "showError">,
    draftSourceTaskId: string,
    resolution: string,
) {
    const label = formatVideoResolutionLabel(resolution);
    if (!videoDraftFinalResolutions(generationConfig, generationConfig.model).includes(resolution)) throw new Error(`当前渠道未开放 ${label} 成片`);
    const upgradeConfig = { ...generationConfig, vquality: resolution, videoDraftMode: false };
    let submitted = false;
    try {
        await runMtdadaGenerationTaskToConsumer(
            {
                projectId,
                nodeId,
                mode: "video",
                prompt: `生成 ${label} 成片`,
                config: upgradeConfig,
                referenceImages: [],
                referenceVideos: [],
                referenceAudios: [],
                signal: controller.signal,
                metadata: {
                    assetTitle: sourceNode?.title || "Generated Video",
                    sourceNodeId: nodeId,
                    source: "mtdada_video",
                    ...taskContext,
                    videoDraftSourceTaskId: draftSourceTaskId,
                },
            },
            {
                bindTask: (task) => {
                    if (!submitted) {
                        submitted = true;
                        setNodes((current) => current.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, videoDraftStage: "final_generating", videoDraftError: undefined, vquality: resolution } } : node)));
                    }
                    bindGenerationTask(nodeId, task);
                },
                consumeTask: (task) => applyGenerationTaskResult(nodeId, task),
            },
        );
    } catch (error) {
        const canceled = controller.signal.aborted || (error instanceof Error && error.name === "AbortError");
        const details = error instanceof Error ? error.message : `${label} 成片生成失败`;
        if (!canceled) showError(details);
        setNodes((current) =>
            current.map((node) => {
                if (node.id !== nodeId || !node.metadata) return node;
                const { videoDraftStage, taskStatus } = node.metadata;
                const failedUpgrade = videoDraftStage === "final_generating" && (taskStatus === "failed" || taskStatus === "cancelled");
                return failedUpgrade || (videoDraftStage === "draft_ready" && !canceled) ? { ...node, metadata: restoreVideoDraftAfterUpgradeFailure(node.metadata, details) } : node;
            }),
        );
    }
}

export async function executeAudioGeneration({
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
    startGenerationRequest,
    finishGenerationRequest,
    bindGenerationTask,
    applyGenerationTaskResult,
    registerPendingNodeIds,
    taskContext,
    skillMetadata,
    retryContext,
}: MtdadaGenerationExecution) {
    const spec = NODE_DEFAULT_SIZE[MtdadaNodeType.Audio];
    // 空音频节点与已有生成结果都原位产出；旧音频进入版本历史，生成期间仍可试听。
    const reuseSourceNode = canGenerateMediaInPlace(sourceNode, MtdadaNodeType.Audio);
    const isExistingAudioNode = sourceNode?.type === MtdadaNodeType.Audio && Boolean(sourceNode.metadata?.content);
    const audioId = reuseSourceNode ? nodeId : nanoid();
    const parent = sourceNode?.position || { x: 0, y: 0 };
    const keptAudioTitle = reuseSourceNode ? manualNodeTitle(mtdadaNodes.find((node) => node.id === nodeId)) : undefined;
    const audioNode: MtdadaNodeData = {
        id: audioId,
        type: MtdadaNodeType.Audio,
        title: keptAudioTitle ?? buildGenerationNodeTitle(effectivePrompt, "Generated Audio"),
        position: reuseSourceNode ? sourceNode!.position : { x: parent.x + (sourceNode?.width || spec.width) + 96, y: parent.y + ((sourceNode?.height || spec.height) - spec.height) / 2 },
        width: reuseSourceNode ? sourceNode!.width : spec.width,
        height: reuseSourceNode ? sourceNode!.height : spec.height,
        metadata: {
            ...(reuseSourceNode ? resetGenerationTaskMetadata(sourceNode?.metadata, NODE_STATUS_LOADING) : {}),
            ...(reuseSourceNode && isExistingAudioNode ? mediaVersionFieldsBeforeReplace(sourceNode) : {}),
            audioVoiceBindings: sourceNode?.metadata?.audioVoiceBindings,
            manualTitle: Boolean(keptAudioTitle),
            ...mtdadaGenerationPromptMetadata(prompt, effectivePrompt),
            status: NODE_STATUS_LOADING,
            ...buildAudioGenerationMetadata(generationConfig),
            ...skillMetadata,
        },
    };
    registerPendingNodeIds([audioId]);
    setNodes((current) =>
        reuseSourceNode ? current.map((node) => (node.id === nodeId ? { ...node, ...audioNode } : node)) : [...current.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_SUCCESS } } : node)), audioNode],
    );
    if (!reuseSourceNode) {
        const inputIds = new Set(getGenerationResourceNodes(nodeId, mtdadaNodes, mtdadaConnections).map((node) => node.id));
        if (!isExistingAudioNode || generationContext.referenceAudios.some((audio) => audio.id === nodeId)) inputIds.add(nodeId);
        const links = Array.from(inputIds, (fromNodeId) => ({ id: nanoid(), fromNodeId, toNodeId: audioId }));
        setConnections((current) => [...current, ...links]);
    }

    startGenerationRequest(audioId, nodeId, nodeId, controller);
    try {
        await runMtdadaGenerationTaskToConsumer(
            {
                projectId,
                nodeId: audioId,
                ...retryContext,
                mode: "audio",
                ...mtdadaAudioTaskInput(generationConfig, effectivePrompt, generationContext),
                config: generationConfig,
                signal: controller.signal,
                metadata: {
                    assetTitle: audioNode.title,
                    sourceNodeId: nodeId,
                    ...taskContext,
                    ...(sourceNode?.metadata?.audioVoiceBindings?.length ? { audioVoiceBindings: sourceNode.metadata.audioVoiceBindings } : {}),
                    resolvedCharacterVersions: generationContext.resolvedCharacterVersions,
                    resolvedCharacterVoiceKey: generationContext.resolvedCharacterVoices[0]?.voiceKey,
                    ...skillMetadata,
                },
            },
            {
                bindTask: (task) => bindGenerationTask(audioId, task),
                consumeTask: (task) => applyGenerationTaskResult(audioId, task),
            },
        );
    } finally {
        finishGenerationRequest(audioId, controller);
    }
}

export function mtdadaAudioTaskInput(config: MtdadaGenerationExecution["generationConfig"], prompt: string, { referenceAudios, referenceImages }: Pick<MtdadaGenerationExecution["generationContext"], "referenceAudios" | "referenceImages">) {
    return { referenceImages, referenceAudios, prompt: doubaoAudioPrompt(config, prompt, referenceAudios.length, referenceImages.length) };
}

function doubaoAudioPrompt(config: MtdadaGenerationExecution["generationConfig"], prompt: string, audioCount: number, imageCount: number) {
    if (isEvoLinkSeedAudioConfig(config)) {
        if (audioCount <= 0) return prompt;
        const next = prompt.replace(/@(音频|Audio|audio)(\d+)/g, "@audio$2");
        const missing = Array.from({ length: audioCount }, (_, index) => `@audio${index + 1}`).filter((marker) => !next.includes(marker));
        return missing.length ? `${missing.join(" ")} ${next}` : next;
    }
    if (config.audioMode === "tts") return prompt;
    if (!isDoubaoAudioConfig(config)) return prompt;
    // 参考图片模式的 text_prompt 只保留要合成的文本，图片走 references。
    if (imageCount > 0)
        return prompt
            .replace(/@(图片|音频|视频|绘图|角色|文本)\d+/g, " ")
            .replace(/[ \t]{2,}/g, " ")
            .trim();
    if (audioCount <= 0) return prompt;
    // 官方参考音频用 @Audio1、@Audio2，和 references 的顺序一致。画布里的 @音频N 只是编辑器槽位。
    const next = prompt.replace(/@音频(\d+)/g, "@Audio$1");
    const missing = Array.from({ length: audioCount }, (_, index) => `@Audio${index + 1}`).filter((marker) => !next.includes(marker));
    return missing.length ? `${missing.join(" ")} ${next}` : next;
}
