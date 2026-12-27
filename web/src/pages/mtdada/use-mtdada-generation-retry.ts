import { translate } from "@/i18n";
import { mtdadaAudioTaskInput } from "./mtdada-media-generation-executors";
import { hasSkillLibraryAccess } from "@/lib/skill-access";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { App } from "antd";

import { buildNodeGenerationContext, hydrateNodeGenerationContext } from "@/components/mtdada/mtdada-node-generation";
import { nodeGenerationPrompt } from "@/lib/mtdada/generation-contract";
import { imageLayerProviderMetadata, layeredGenerationCapability, layerDecompositionConfig, parseLayeredGenerationMetadata, supportsExperimentalLayerExtraction, supportsLayerDecomposition } from "@/lib/mtdada/mtdada-image-layers";
import { imageLayerOutputSize, imageLayerRemovalPrompt } from "@/lib/mtdada/mtdada-image-layer-plan";
import { extractImageLayerFromSource } from "@/services/mtdada-image-layer-source";
import { buildSourceImageLayerNodeResult } from "@/lib/mtdada/mtdada-generation-task-sync";
import { isMtdadaGenerationDurableAckError, prepareMtdadaMediaNodeAsset } from "@/services/mtdada-generation-consumer";
import { runGenerationConsumer } from "@/services/generation-consumer-lifecycle";
import { commitMtdadaGenerationResult } from "@/lib/mtdada/mtdada-generation-result";
import { resolveImageRequestSize } from "@/services/api/image-validation";
import { producedModelCandidateForGeneration } from "@/lib/mtdada/produced-model";
import type { MtdadaNodeGenerationMode } from "@/components/mtdada/mtdada-node-prompt-panel";
import { buildEmotionImageArtifacts, emotionGenerationSizeFor, emotionProviderMask, normalizeEmotionPromptForProvider, resolveEmotionEditPlan, supportsEmotionEdit } from "@/lib/mtdada/mtdada-emotion";
import {
    buildAudioGenerationMetadata,
    buildGenerationConfig,
    buildImageGenerationMetadata,
    buildVideoGenerationMetadata,
    createGenerationRetryContext,
    findRetrySourceNode,
    generationReferenceUrls,
    generationWorkflowMetadata,
    isGenerationCanceled,
    mtdadaImageReferenceLimitError,
    resetGenerationTaskMetadata,
    resolveMetadataReferences,
    resolveStoredReferenceImages,
    runBackendMtdadaGenerationTask,
    runMtdadaGenerationTaskToConsumer,
    sourceNodeReferenceImages,
    supportsVideoReferenceAudio,
} from "@/lib/mtdada/mtdada-project-generation";
import { isMtdadaWorkflowProvider } from "@/lib/mtdada/mtdada-workflow";
import { buildPortraitTexturePrompt } from "@/lib/mtdada/mtdada-portrait-texture";
import { resolveMtdadaStyleExecution } from "@/lib/mtdada/mtdada-style-execution";
import { generationFailureMetadata, unchangedModeratedPrompt } from "@/lib/generation-error";
import { modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { videoEnhanceTaskInput } from "@/lib/mtdada/mtdada-video-enhance";
import { videoDepthTaskInput } from "@/lib/mtdada/mtdada-video-depth";
import { videoProcessingSourceReference } from "@/lib/mtdada/mtdada-video-processing";
import { navigateToSettings } from "@/lib/settings-navigation";
import type { Skill } from "@/services/api/skills";
import { skillRuntime, type SkillRuntimeMetadata } from "@/services/skill-runtime";
import { queryGenerationTask, recoverGenerationTaskMedia, waitForGenerationTask, type GenerationTask } from "@/services/api/task-center";
import { resolveImageUrl } from "@/services/image-storage";
import { loadPromptMentionedAssets } from "@/services/user-data-sync";
import { useConfigStore, useEffectiveConfig } from "@/stores/use-config-store";
import type { Asset } from "@/stores/use-asset-store";
import { MtdadaNodeType, type MtdadaConnection, type MtdadaNodeData, type MtdadaNodeTypeId } from "@/types/mtdada";

type UseMtdadaGenerationRetryOptions = {
    projectId: string;
    domainProjectId?: string;
    addedSkills: Skill[];
    assets: Asset[];
    nodesRef: { current: MtdadaNodeData[] };
    connectionsRef: { current: MtdadaConnection[] };
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setRunningNodeId: Dispatch<SetStateAction<string | null>>;
    startGenerationRequest: (targetNodeId: string, originNodeId: string, runningId?: string, controller?: AbortController) => AbortController;
    finishGenerationRequest: (targetNodeId: string, controller: AbortController) => void;
    bindGenerationTask: (targetNodeId: string, task: GenerationTask) => void;
    applyGenerationTaskResult: (targetNodeId: string, task: GenerationTask) => Promise<void>;
};

const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;

export function useMtdadaGenerationRetry({
    projectId,
    domainProjectId,
    addedSkills,
    assets,
    nodesRef,
    connectionsRef,
    setNodes,
    setRunningNodeId,
    startGenerationRequest,
    finishGenerationRequest,
    bindGenerationTask,
    applyGenerationTaskResult,
}: UseMtdadaGenerationRetryOptions) {
    const { message } = App.useApp();
    const effectiveConfig = useEffectiveConfig();
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);

    return useCallback(
        async (node: MtdadaNodeData) => {
            if (node.metadata?.experimentalLayerPlan) {
                const complete = node.metadata.experimentalLayerPlan.requests.every((request) => {
                    const child = nodesRef.current.find((item) => item.id === request.nodeId);
                    return child?.metadata?.status === "success" && Boolean(child.metadata.content);
                });
                if (!complete) {
                    message.info(translate("mtdadaPage.retry.expandLayerGroup"));
                    return;
                }
                setNodes((current) =>
                    current.map((item) =>
                        item.id === node.id && item.metadata?.experimentalLayerPlan
                            ? { ...item, metadata: { ...item.metadata, status: "loading", errorDetails: undefined, experimentalLayerPlan: { ...item.metadata.experimentalLayerPlan, errorSignature: undefined, composedSignature: undefined } } }
                            : item,
                    ),
                );
                return;
            }
            // Mtdada caches may predate the failure. Consult the original task
            // before deciding to submit another paid generation.
            let sourceTask: GenerationTask | undefined;
            const localExtraction = node.metadata?.layerExtraction;
            if (localExtraction?.strategy && localExtraction.strategy.method !== "generate") {
                if (!localExtraction.source || !localExtraction.mtdada) {
                    message.error(translate("mtdadaPage.retry.layerSourceLost"));
                    return;
                }
                const controller = startGenerationRequest(node.id, localExtraction.sourceNodeId, node.id);
                setRunningNodeId(node.id);
                setNodes((current) => current.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: "loading", errorDetails: undefined } } : item)));
                try {
                    await runGenerationConsumer(controller.signal, async (signal) => {
                        const image = await extractImageLayerFromSource(localExtraction.source!, localExtraction.strategy!, localExtraction.mtdada!);
                        const result = await buildSourceImageLayerNodeResult(node, image, signal);
                        const completed = await prepareMtdadaMediaNodeAsset(projectId, result, signal);
                        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
                        if (!nodesRef.current.some((item) => item.id === node.id)) return;
                        setNodes((current) => commitMtdadaGenerationResult(current, node, completed, node.metadata?.taskId || ""));
                    });
                } catch (error) {
                    if (controller.signal.aborted || isGenerationCanceled(error)) return;
                    const details = error instanceof Error ? error.message : translate("mtdadaPage.retry.sourceExtractFailed");
                    if (!controller.signal.aborted) message.error(details);
                    setNodes((current) => current.map((item) => (item.id === node.id && item.metadata?.taskId === node.metadata?.taskId ? { ...item, metadata: { ...item.metadata, status: "error", errorDetails: details } } : item)));
                } finally {
                    finishGenerationRequest(node.id, controller);
                    setRunningNodeId((current) => (current === node.id ? null : current));
                }
                return;
            }
            if (node.metadata?.taskId) {
                try {
                    sourceTask = await queryGenerationTask(node.metadata.taskId);
                } catch (error) {
                    message.error(error instanceof Error ? error.message : translate("mtdadaPage.retry.cannotVerifyTask"));
                    return;
                }
            }
            if (
                (node.metadata?.layerDecomposition || node.metadata?.layerExtraction) &&
                sourceTask?.status === "succeeded" &&
                node.metadata?.layerExtraction?.rejectedTaskId !== sourceTask.id &&
                node.metadata?.layerExtraction?.phase !== "background-removal-required"
            ) {
                try {
                    await applyGenerationTaskResult(node.id, sourceTask);
                } catch (error) {
                    message.error(error instanceof Error ? error.message : translate("mtdadaPage.retry.layerRestoreFailed"));
                }
                return;
            }
            if (node.metadata?.layerExtraction) {
                const extraction = node.metadata.layerExtraction;
                const removing = extraction.phase === "background-removal-required" || extraction.phase === "remove-background";
                const source = removing ? node : nodesRef.current.find((item) => item.id === extraction.sourceNodeId);
                if ((!source?.metadata?.content && (removing || !extraction.source)) || !extraction.mtdada) {
                    message.error(translate("mtdadaPage.retry.layerMtdadaLost"));
                    return;
                }
                const model = removing ? extraction.backgroundRemovalModel || node.metadata.model : node.metadata.model;
                if (!model) {
                    message.error(translate("mtdadaPage.retry.layerNoModel"));
                    return;
                }
                const config = layerDecompositionConfig(buildGenerationConfig(effectiveConfig, node, "image"), model, { size: imageLayerOutputSize(effectiveConfig, model, extraction.mtdada) });
                config.transparentBackground = extraction.index > 0 ? "true" : "false";
                if (!config.size || !supportsExperimentalLayerExtraction(config, model) || !isAiConfigReady(config, model)) {
                    message.error(translate("mtdadaPage.retry.layerModelUnsupported"));
                    return;
                }
                try {
                    const profile = modelCapabilityConfigFor(config, model).image;
                    if (profile) config.size = resolveImageRequestSize(profile, config.quality, config.size)?.value || "auto";
                } catch (error) {
                    message.error(error instanceof Error ? error.message : translate("mtdadaPage.retry.invalidModelSize"));
                    return;
                }
                const parent = nodesRef.current.find((item) => item.id === extraction.groupId);
                const target = parent?.metadata?.experimentalLayerPlan?.requests.find((request) => request.nodeId === node.id)?.target || node.title;
                const prompt = removing ? imageLayerRemovalPrompt(target) : nodeGenerationPrompt(node);
                const reference =
                    !removing && extraction.source
                        ? { id: extraction.sourceNodeId, name: "原图", type: extraction.source.mimeType || "image/png", ...extraction.source }
                        : { id: source!.id, name: `${source!.title || "图层"}.png`, type: source!.metadata!.mimeType || "image/png", dataUrl: source!.metadata!.content!, storageKey: source!.metadata!.storageKey };
                const controller = startGenerationRequest(node.id, extraction.sourceNodeId, node.id);
                setRunningNodeId(node.id);
                let retryTaskId = node.metadata?.taskId;
                try {
                    if (sourceTask && (sourceTask.status === "queued" || sourceTask.status === "running")) {
                        bindGenerationTask(node.id, sourceTask);
                        const completed = await waitForGenerationTask(sourceTask.id, { initialTask: sourceTask, signal: controller.signal, timeoutMs: 25 * 60_000, onTaskUpdate: (task) => bindGenerationTask(node.id, task) });
                        await applyGenerationTaskResult(node.id, completed);
                        return;
                    }
                    retryTaskId = undefined;
                    setNodes((current) =>
                        current.map((item) =>
                            item.id === node.id
                                ? {
                                      ...item,
                                      metadata: {
                                          ...item.metadata,
                                          ...buildImageGenerationMetadata("edit", config, 1, [reference]),
                                          prompt,
                                          status: "loading",
                                          errorDetails: undefined,
                                          taskId: undefined,
                                          layerExtraction: { ...extraction, phase: removing ? "remove-background" : "extract", rejectedTaskId: undefined },
                                      },
                                  }
                                : item,
                        ),
                    );
                    const retryContext = sourceTask ? await createGenerationRetryContext(sourceTask.id, node.metadata.attemptGroupId) : {};
                    await runMtdadaGenerationTaskToConsumer(
                        {
                            projectId,
                            nodeId: node.id,
                            mode: "image",
                            prompt,
                            config,
                            referenceImages: [reference],
                            signal: controller.signal,
                            ...retryContext,
                            metadata: { retry: true, sourceNodeId: extraction.sourceNodeId, edit: removing ? "layer-background-removal" : "layer-extraction", ...imageLayerProviderMetadata(config, extraction.index) },
                        },
                        {
                            bindTask: (task) => {
                                retryTaskId = task.id;
                                bindGenerationTask(node.id, task);
                            },
                            consumeTask: (task) => applyGenerationTaskResult(node.id, task),
                        },
                    );
                    // 刷新后的手动恢复一次只发起一项付费调用，后续去背景由用户继续。
                    setNodes((current) =>
                        current.map((item) =>
                            item.id === node.id && item.metadata?.layerExtraction?.phase === "background-removal-required"
                                ? { ...item, metadata: { ...item.metadata, status: "error", errorDetails: translate("mtdadaPage.retry.needsBackgroundRemoval") } }
                                : item,
                        ),
                    );
                } catch (error) {
                    if (controller.signal.aborted || isGenerationCanceled(error)) return;
                    const details = error instanceof Error ? error.message : translate("mtdadaPage.retry.layerRetryFailed");
                    message.error(details);
                    if (!isMtdadaGenerationDurableAckError(error))
                        setNodes((current) =>
                            current.map((item) =>
                                item.id === node.id && item.metadata?.taskId === retryTaskId
                                    ? { ...item, metadata: { ...item.metadata, status: "error", errorDetails: details, layerExtraction: { ...item.metadata!.layerExtraction!, rejectedTaskId: item.metadata?.taskId } } }
                                    : item,
                            ),
                        );
                } finally {
                    finishGenerationRequest(node.id, controller);
                }
                return;
            }
            if (sourceTask?.mediaStage && sourceTask.status !== "cancelled") {
                const controller = startGenerationRequest(node.id, node.id, node.id);
                try {
                    const initialTask = sourceTask.status === "failed" ? await recoverGenerationTaskMedia(sourceTask.id) : sourceTask;
                    if (controller.signal.aborted) return;
                    bindGenerationTask(node.id, initialTask);
                    const completed = await waitForGenerationTask(initialTask.id, {
                        initialTask,
                        signal: controller.signal,
                        timeoutMs: 25 * 60_000,
                        onTaskUpdate: (task) => bindGenerationTask(node.id, task),
                    });
                    await applyGenerationTaskResult(node.id, completed);
                } catch (error) {
                    if (!controller.signal.aborted) message.error(error instanceof Error ? error.message : translate("mtdadaPage.retry.restoreSaveFailed"));
                } finally {
                    finishGenerationRequest(node.id, controller);
                }
                return;
            }
            // 处理节点按保存的参数重建请求，不能落入普通视频生成。
            const videoEnhance = node.metadata?.videoEnhance;
            const videoDepth = node.metadata?.videoDepth;
            const videoProcessing = videoDepth || videoEnhance;
            if (videoProcessing) {
                const sourceVideoNode = nodesRef.current.find((item) => item.id === videoProcessing.sourceNodeId);
                if (!sourceVideoNode || (!sourceVideoNode.metadata?.storageKey && !sourceVideoNode.metadata?.content)) {
                    message.error(translate(videoDepth ? "mtdadaPage.retry.depthSourceMissing" : "mtdadaPage.retry.enhanceSourceMissing"));
                    return;
                }
                const retryContext = node.metadata?.taskId ? await createGenerationRetryContext(node.metadata.taskId, node.metadata.attemptGroupId) : {};
                const controller = startGenerationRequest(node.id, sourceVideoNode.id, node.id);
                setRunningNodeId(node.id);
                setNodes((current) => current.map((item) => (item.id === node.id ? { ...item, metadata: { ...resetGenerationTaskMetadata(item.metadata, "loading"), errorDetails: undefined } } : item)));
                let retryTaskId: string | undefined;
                try {
                    const inputOptions = { config: effectiveConfig, source: videoProcessingSourceReference(sourceVideoNode), sourceNodeId: sourceVideoNode.id, projectId, nodeId: node.id, signal: controller.signal };
                    const input = videoDepth ? videoDepthTaskInput({ ...inputOptions, params: videoDepth }) : videoEnhanceTaskInput({ ...inputOptions, params: videoEnhance! });
                    await runMtdadaGenerationTaskToConsumer(
                        { ...input, ...retryContext },
                        {
                            bindTask: (task) => {
                                retryTaskId = task.id;
                                bindGenerationTask(node.id, task);
                            },
                            consumeTask: (task) => applyGenerationTaskResult(node.id, task),
                        },
                    );
                } catch (error) {
                    if (controller.signal.aborted || isGenerationCanceled(error)) return;
                    const details = error instanceof Error ? error.message : translate(videoDepth ? "mtdadaPage.retry.depthFailed" : "mtdadaPage.retry.enhanceFailed");
                    message.error(details);
                    if (!isMtdadaGenerationDurableAckError(error))
                        setNodes((current) => current.map((item) => (item.id === node.id && (!retryTaskId || item.metadata?.taskId === retryTaskId) ? { ...item, metadata: { ...item.metadata, status: "error", errorDetails: details } } : item)));
                } finally {
                    finishGenerationRequest(node.id, controller);
                    setRunningNodeId((current) => (current === node.id ? null : current));
                }
                return;
            }
            const retryMode = retryModeForNode(node.type);
            if (!retryMode) {
                message.warning(translate("mtdadaPage.retry.notRetryable"));
                return;
            }
            const sourceNode = node.type === MtdadaNodeType.Video && node.metadata?.videoReferenceMode ? node : findRetrySourceNode(node.id, nodesRef.current, connectionsRef.current) || node;
            const batchRoot = node.metadata?.batchRootId ? nodesRef.current.find((item) => item.id === node.metadata?.batchRootId) : null;
            const savedImageMetadata = node.type === MtdadaNodeType.Image ? { ...batchRoot?.metadata, ...node.metadata } : undefined;
            const hasSavedImageMetadata = Boolean(savedImageMetadata?.generationType);
            const generationSourceNode = (node.type === MtdadaNodeType.Config && isMtdadaWorkflowProvider(node.metadata)) || node.metadata?.workflowProvider === "model" ? node : sourceNode;
            const sourceGenerationConfig = buildGenerationConfig(effectiveConfig, generationSourceNode, retryMode);
            let generationConfig =
                hasSavedImageMetadata && savedImageMetadata
                    ? {
                          ...sourceGenerationConfig,
                          model: savedImageMetadata.model || effectiveConfig.imageModel || effectiveConfig.model || sourceGenerationConfig.model,
                          quality: savedImageMetadata.quality || effectiveConfig.quality || sourceGenerationConfig.quality,
                          size: savedImageMetadata.size || effectiveConfig.size || sourceGenerationConfig.size,
                          transparentBackground: (savedImageMetadata.transparentBackground || effectiveConfig.transparentBackground || sourceGenerationConfig.transparentBackground) === "true" ? "true" : "false",
                          count: "1",
                      }
                    : { ...sourceGenerationConfig, count: "1" };
            if (node.metadata?.layerDecomposition) generationConfig = layerDecompositionConfig(generationConfig, generationConfig.model);
            if (node.metadata?.layerDecomposition && !supportsLayerDecomposition(generationConfig, generationConfig.model)) {
                message.error(translate("mtdadaPage.retry.layerProtocolMissing"));
                return;
            }
            const retryLayeredGeneration = (() => {
                if (!node.metadata?.layeredGeneration?.enabled) return undefined;
                try {
                    const parsed = parseLayeredGenerationMetadata(node.metadata.layeredGeneration, layeredGenerationCapability(generationConfig, generationConfig.model));
                    if (!parsed) return undefined;
                    return { enabled: true as const, ...parsed };
                } catch (error) {
                    message.error(error instanceof Error ? error.message : "当前模型未启用分层生成，无法重试");
                    return null;
                }
            })();
            if (retryLayeredGeneration === null) return;
            if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                navigateToSettings({ continueCreation: true });
                return;
            }

            const retryPromptSource = node.metadata?.layerDecomposition || node.metadata?.layerExtraction ? nodeGenerationPrompt(node) : nodeGenerationPrompt(sourceNode) || nodeGenerationPrompt(node);
            const retryContextPrompt = retryMode === "image" && sourceNode.metadata?.portraitTexture ? buildPortraitTexturePrompt(retryPromptSource, sourceNode.metadata.portraitTexture) : retryPromptSource;
            if (unchangedModeratedPrompt(node.metadata, retryPromptSource)) {
                message.warning(translate("mtdadaPage.retry.promptRejected"));
                return;
            }
            let rawContext: Awaited<ReturnType<typeof hydrateNodeGenerationContext>> | null;
            try {
                const promptOnly = retryMode === "video";
                const contextAssets = await loadPromptMentionedAssets(retryContextPrompt);
                const baseContext = buildNodeGenerationContext(sourceNode.id, nodesRef.current, connectionsRef.current, retryContextPrompt, contextAssets, promptOnly);
                rawContext =
                    hasSavedImageMetadata && !baseContext.characterReferences.length
                        ? null
                        : await hydrateNodeGenerationContext(baseContext, projectId, domainProjectId, retryMode, retryMode === "video" && supportsVideoReferenceAudio(generationConfig), !promptOnly, undefined, false);
            } catch (error) {
                const failure = generationFailureMetadata(error, retryPromptSource);
                message.error(failure.errorDetails);
                setNodes((current) => current.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, ...failure } } : item)));
                return;
            }
            let skillMetadata: SkillRuntimeMetadata = hasSkillLibraryAccess()
                ? {
                      skillIds: node.metadata?.skillIds || [],
                      skillVersions: node.metadata?.skillVersions || [],
                      skillFiles: node.metadata?.skillFiles || [],
                  }
                : {};
            let context = rawContext;
            if (rawContext) {
                try {
                    const skillExecution = await skillRuntime.prepare({ profile: "mtdada", prompt: rawContext.prompt, skills: addedSkills });
                    context = { ...rawContext, prompt: skillExecution.prompt };
                    skillMetadata = skillExecution.metadata;
                } catch (error) {
                    message.error(error instanceof Error ? error.message : translate("mtdadaPage.generation.skillContextFailed"));
                    return;
                }
            }
            const prompt = (context?.characterReferences.length ? context.prompt : savedImageMetadata?.prompt || context?.prompt || "").trim();
            if (!prompt && !generationConfig.videoDraftMode) {
                message.warning(translate("mtdadaPage.retry.promptMissing"));
                return;
            }
            let mediaPrompt = prompt;
            let styleMetadata = {};
            if (node.type === MtdadaNodeType.Image) {
                try {
                    const runtime = resolveMtdadaStyleExecution(nodesRef.current, sourceNode, prompt, generationConfig, "image");
                    if (runtime) {
                        mediaPrompt = runtime.prompt;
                        styleMetadata = { styleProfileJson: runtime.profileJson, styleExecutionPlan: runtime.plan };
                    }
                } catch (error) {
                    message.error(error instanceof Error ? error.message : translate("mtdadaPage.retry.styleIncompatible"));
                    return;
                }
            }
            if (retryMode === "audio" && context?.characterReferences.length) {
                if (context.characterReferences.length !== 1) {
                    message.error(translate("mtdadaPage.generation.voiceOneCharacter"));
                    return;
                }
                const voice = context.resolvedCharacterVoices[0];
                if (!voice) {
                    message.error(translate("mtdadaPage.retry.voiceNotBound"));
                    return;
                }
                generationConfig = { ...generationConfig, audioVoice: voice.voiceKey, audioInstructions: [voice.instructions, generationConfig.audioInstructions].filter(Boolean).join("；") };
            }
            const generationType = savedImageMetadata?.generationType;
            const isEmotionRetry = Boolean(node.metadata?.emotionEdit);
            if (isEmotionRetry && !supportsEmotionEdit(modelCapabilityConfigFor(generationConfig, generationConfig.model).image!.references)) {
                message.error(translate("mtdadaPage.retry.expressionNeedsReferenceImages"));
                return;
            }
            const useReferenceImages = isEmotionRetry ? false : context?.characterReferences.length ? true : generationType ? generationType === "edit" : Boolean(context?.referenceImages.length);
            const retryReferenceImages = isEmotionRetry
                ? []
                : hasSavedImageMetadata && savedImageMetadata && !context?.characterReferences.length
                  ? await resolveMetadataReferences(savedImageMetadata)
                  : useReferenceImages
                    ? context?.referenceImages.length
                        ? context.referenceImages
                        : sourceNodeReferenceImages(batchRoot || sourceNode)
                    : [];
            if (useReferenceImages && !retryReferenceImages) {
                markMissingReferences(node.id, setNodes);
                message.error(translate("mtdadaPage.retry.referenceLost"));
                return;
            }
            const retryImages = retryReferenceImages || [];
            if (retryMode === "image") {
                const referenceLimitError = mtdadaImageReferenceLimitError(generationConfig, retryImages);
                if (referenceLimitError) {
                    message.error(referenceLimitError);
                    return;
                }
            }
            const storedVideoImages = node.type === MtdadaNodeType.Video && !node.metadata?.videoReferenceMode && !context?.referenceImages.length ? await resolveStoredReferenceImages(node.metadata?.references) : [];
            if (storedVideoImages === null) {
                markMissingReferences(node.id, setNodes);
                message.error(translate("mtdadaPage.retry.referenceLost"));
                return;
            }
            const videoReferenceImages = context?.referenceImages.length ? context.referenceImages : storedVideoImages;
            const videoContext =
                node.type === MtdadaNodeType.Video
                    ? {
                          prompt,
                          referenceImages: videoReferenceImages,
                          referenceVideos: context?.referenceVideos || [],
                          referenceAudios: context?.referenceAudios || [],
                          textCount: context?.textCount || 0,
                          imageCount: videoReferenceImages.length,
                          videoCount: context?.referenceVideos.length || 0,
                          audioCount: context?.referenceAudios.length || 0,
                      }
                    : undefined;

            const retryContext = node.metadata?.taskId ? await createGenerationRetryContext(node.metadata.taskId, node.metadata.attemptGroupId) : {};
            setRunningNodeId(node.id);
            // 新尝试必须清掉上一次的任务字段，否则卡片会沿用旧 taskCreatedAt 继续计时。
            setNodes((current) =>
                current.map((item) =>
                    item.id === node.id
                        ? {
                              ...item,
                              metadata: {
                                  ...resetGenerationTaskMetadata(item.metadata, NODE_STATUS_LOADING),
                                  taskCreatedAt: new Date().toISOString(),
                                  errorDetails: undefined,
                                  generationErrorCode: undefined,
                                  resourceReloadAvailable: undefined,
                                  failedPromptFingerprint: undefined,
                              },
                          }
                        : item,
                ),
            );
            const controller = startGenerationRequest(node.id, sourceNode.id, node.id);
            const runAndConsumeRetry = async (input: Parameters<typeof runBackendMtdadaGenerationTask>[0]) => {
                await runMtdadaGenerationTaskToConsumer(
                    { ...input, ...retryContext },
                    {
                        bindTask: (task) => bindGenerationTask(node.id, task),
                        consumeTask: (task) => applyGenerationTaskResult(node.id, task),
                    },
                );
            };

            try {
                if (node.type === MtdadaNodeType.Text) {
                    if (!context) return;
                    await runAndConsumeRetry({
                        projectId,
                        nodeId: node.id,
                        mode: "text",
                        prompt,
                        config: generationConfig,
                        referenceImages: context.referenceImages,
                        referenceVideos: context.referenceVideos,
                        signal: controller.signal,
                        metadata: { retry: true, sourceNodeId: sourceNode.id, resolvedCharacterVersions: context.resolvedCharacterVersions },
                    });
                    return;
                }
                if (node.type === MtdadaNodeType.Video) {
                    const videoGenerationMetadata = buildVideoGenerationMetadata(node, videoContext, generationConfig);
                    setNodes((current) =>
                        current.map((item) =>
                            item.id === node.id
                                ? {
                                      ...item,
                                      metadata: {
                                          ...item.metadata,
                                          prompt: mediaPrompt,
                                          model: generationConfig.model,
                                          producedModelCandidate: producedModelCandidateForGeneration(generationConfig),
                                          size: generationConfig.size,
                                          seconds: generationConfig.videoSeconds,
                                          vquality: generationConfig.vquality,
                                          generateAudio: generationConfig.videoGenerateAudio,
                                          watermark: generationConfig.videoWatermark,
                                          ...videoGenerationMetadata,
                                          ...(generationConfig.videoDraftMode ? { videoDraftStage: "draft_generating" as const, videoDraftSourceTaskId: undefined, videoDraftResolution: undefined, videoDraftError: undefined } : {}),
                                          ...styleMetadata,
                                          ...skillMetadata,
                                          references: videoContext ? generationReferenceUrls(videoContext) : item.metadata?.references,
                                      },
                                  }
                                : item,
                        ),
                    );
                    await runAndConsumeRetry({
                        projectId,
                        nodeId: node.id,
                        mode: "video",
                        prompt: mediaPrompt,
                        config: generationConfig,
                        referenceImages: videoContext?.referenceImages || [],
                        referenceVideos: videoContext?.referenceVideos || [],
                        referenceAudios: videoContext?.referenceAudios || [],
                        signal: controller.signal,
                        metadata: {
                            retry: true,
                            sourceNodeId: sourceNode.id,
                            resolvedCharacterVersions: context?.resolvedCharacterVersions || [],
                            resolvedCharacterVoices: context?.resolvedCharacterVoices || [],
                            promptTemplateOperation: node.metadata?.promptTemplateOperation,
                            promptTemplateVariables: node.metadata?.promptTemplateVariables,
                            ...videoGenerationMetadata,
                            ...styleMetadata,
                            ...skillMetadata,
                        },
                    });
                    return;
                }
                if (node.type === MtdadaNodeType.Audio) {
                    setNodes((current) => current.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, prompt, ...buildAudioGenerationMetadata(generationConfig) } } : item)));
                    await runAndConsumeRetry({
                        projectId,
                        nodeId: node.id,
                        mode: "audio",
                        ...mtdadaAudioTaskInput(generationConfig, prompt, context!),
                        config: generationConfig,
                        signal: controller.signal,
                        metadata: {
                            retry: true,
                            sourceNodeId: sourceNode.id,
                            audioVoiceBindings: sourceNode.metadata?.audioVoiceBindings,
                            resolvedCharacterVersions: context!.resolvedCharacterVersions,
                            resolvedCharacterVoiceKey: context!.resolvedCharacterVoices[0]?.voiceKey,
                        },
                    });
                    return;
                }

                const emotionEdit = node.metadata?.emotionEdit;
                if (emotionEdit) {
                    const emotionSource = nodesRef.current.find((item) => item.id === emotionEdit.sourceNodeId);
                    if (!emotionSource?.metadata?.content) throw new Error(translate("mtdadaPage.retry.emotionSourceDeleted"));
                    const sourceDataUrl = await resolveImageUrl(emotionSource.metadata.storageKey, emotionSource.metadata.content, { cacheMiss: true });
                    if (!sourceDataUrl) throw new Error(translate("mtdadaPage.retry.emotionSourceUnreadable"));
                    const artifacts = await buildEmotionImageArtifacts(sourceDataUrl, emotionEdit.faceBox, emotionSource.metadata.naturalWidth || 0, emotionSource.metadata.naturalHeight || 0);
                    const emotionSize = emotionGenerationSizeFor(modelCapabilityConfigFor(generationConfig, generationConfig.model).image!.size, artifacts.editRegion);
                    const emotionConfig = { ...generationConfig, size: emotionSize, quality: !generationConfig.quality || generationConfig.quality === "auto" ? "high" : generationConfig.quality };
                    const imageProfile = modelCapabilityConfigFor(emotionConfig, emotionConfig.model).image!;
                    const editPlan = resolveEmotionEditPlan(imageProfile.references.maskSupported);
                    const sourceReference = sourceNodeReferenceImages(emotionSource)[0];
                    if (!sourceReference) throw new Error(translate("mtdadaPage.retry.emotionSourceUnavailable"));
                    const editReference = { id: `${emotionSource.id}-${emotionEdit.presetId}-edit-region`, name: "emotion-edit-region.png", type: "image/png", dataUrl: artifacts.sourceDataUrl };
                    const characterReference = { id: `${emotionSource.id}-${emotionEdit.presetId}-character`, name: `${emotionEdit.characterName}-face.jpg`, type: "image/jpeg", dataUrl: artifacts.characterDataUrl };
                    const nextEmotionEdit = { ...emotionEdit, editRegion: artifacts.editRegion, sourceWidth: artifacts.imageWidth, sourceHeight: artifacts.imageHeight, providerSize: emotionConfig.size, editMode: editPlan.mode };
                    const providerPrompt = normalizeEmotionPromptForProvider(mediaPrompt);
                    const mask = emotionProviderMask(editPlan, { id: `${emotionSource.id}-emotion-mask`, name: "emotion-mask.png", type: "image/png", dataUrl: artifacts.maskDataUrl });
                    if (editPlan.notice) message.info(editPlan.notice);
                    const generationMetadata = { ...buildImageGenerationMetadata("edit", emotionConfig, 1, [sourceReference]), size: `${artifacts.imageWidth}x${artifacts.imageHeight}` };
                    setNodes((current) =>
                        current.map((item) =>
                            item.id === node.id
                                ? {
                                      ...item,
                                      metadata: { ...item.metadata, prompt: providerPrompt, ...generationMetadata, ...styleMetadata, ...skillMetadata, emotionEdit: nextEmotionEdit },
                                  }
                                : item,
                        ),
                    );
                    await runAndConsumeRetry({
                        projectId,
                        nodeId: node.id,
                        mode: "image",
                        prompt: providerPrompt,
                        config: emotionConfig,
                        referenceImages: [editReference, characterReference],
                        mask,
                        signal: controller.signal,
                        metadata: {
                            retry: true,
                            sourceNodeId: emotionSource.id,
                            edit: "emotion",
                            emotionEditMode: editPlan.mode,
                            emotion: nextEmotionEdit,
                            resolvedCharacterVersions: context?.resolvedCharacterVersions || [],
                            ...styleMetadata,
                            ...skillMetadata,
                        },
                    });
                    return;
                }

                const generationMetadata = savedImageMetadata?.generationType
                    ? {
                          generationType: savedImageMetadata.generationType,
                          model: generationConfig.model,
                          producedModelCandidate: producedModelCandidateForGeneration(generationConfig),
                          size: generationConfig.size,
                          quality: generationConfig.quality,
                          transparentBackground: generationConfig.transparentBackground,
                          count: savedImageMetadata.count || 1,
                          references: savedImageMetadata.references,
                          ...generationWorkflowMetadata(generationConfig),
                      }
                    : buildImageGenerationMetadata(useReferenceImages ? "edit" : "generation", generationConfig, 1, retryImages);
                setNodes((current) =>
                    current.map((item) =>
                        item.id === node.id
                            ? {
                                  ...item,
                                  metadata: { ...item.metadata, prompt: mediaPrompt, ...generationMetadata, ...styleMetadata, ...skillMetadata },
                              }
                            : item,
                    ),
                );
                await runAndConsumeRetry({
                    projectId,
                    nodeId: node.id,
                    mode: "image",
                    prompt: mediaPrompt,
                    config: generationConfig,
                    referenceImages: useReferenceImages ? retryImages : [],
                    signal: controller.signal,
                    metadata: {
                        retry: true,
                        sourceNodeId: sourceNode.id,
                        layerDecomposition: Boolean(node.metadata?.layerDecomposition),
                        ...(retryLayeredGeneration ? { layeredGeneration: retryLayeredGeneration } : {}),
                        resolvedCharacterVersions: context?.resolvedCharacterVersions || [],
                        promptTemplateOperation: node.metadata?.promptTemplateOperation,
                        promptTemplateVariables: node.metadata?.promptTemplateVariables,
                        ...styleMetadata,
                        ...skillMetadata,
                    },
                });
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const failure = generationFailureMetadata(error, retryPromptSource);
                message.error(failure.errorDetails);
                setNodes((current) => current.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, ...failure } } : item)));
            } finally {
                finishGenerationRequest(node.id, controller);
                setRunningNodeId(null);
            }
        },
        [addedSkills, applyGenerationTaskResult, assets, bindGenerationTask, connectionsRef, domainProjectId, effectiveConfig, finishGenerationRequest, isAiConfigReady, message, nodesRef, projectId, setNodes, setRunningNodeId, startGenerationRequest],
    );
}

// 生成类型必须由明确的节点契约决定，未知节点不能降级成图片任务。
function retryModeForNode(type: MtdadaNodeTypeId): MtdadaNodeGenerationMode | null {
    if (type === MtdadaNodeType.Text) return "text";
    if (type === MtdadaNodeType.Image) return "image";
    if (type === MtdadaNodeType.Video) return "video";
    if (type === MtdadaNodeType.Audio) return "audio";
    return null;
}

function markMissingReferences(nodeId: string, setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>) {
    setNodes((current) => current.map((item) => (item.id === nodeId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: translate("mtdadaPage.retry.referenceLost") } } : item)));
}
