import { Button, Input, InputNumber, Segmented, Slider } from "antd";
import { Tooltip } from "@/components/ui/base/tooltip";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, Dice5, Image as ImageIcon, LoaderCircle, MessageSquare, Music2, Play, Video, Workflow as WorkflowIcon, AppWindow, SlidersHorizontal } from "lucide-react";

import { Switch } from "@/components/ui/base/switch";

import {
    configuredModelMatchesCapability,
    defaultConfig,
    modelOptionName,
    resolveModelChannel,
    useEffectiveConfig,
    type AiConfig,
} from "@/stores/use-config-store";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { normalizeVideoDuration, normalizeVideoResolution } from "@/lib/video-generation-options";
import {
    defaultModelCapabilityConfig,
    modelCapabilityConfigFor,
    normalizeImageValue,
    normalizeVideoValue,
} from "@/lib/model-capabilities";
import { defaultImageParamsForModel, modelCompatibilityError, modelRequestOptions, resolveCompatibleModel, resolveModelGenerationDefaults, type ModelRequirements } from "@/lib/model-selection";
import { canonicalGenerationMetadata, nodeGenerationPrompt } from "@/lib/mtdada/generation-contract";
import type { MtdadaAudioSettingKey } from "./mtdada-audio-settings-popover";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import type { MtdadaGenerationMode, MtdadaNodeData, MtdadaNodeMetadata, MtdadaVideoEditOperation, MtdadaWorkspaceMode } from "@/types/mtdada";
import { Select } from "@/components/ui/base/select";
import { mediaSettingIssues, resolvedMediaConfig } from "@/lib/media-settings";

type MtdadaConfigNodePanelProps = {
    node: MtdadaNodeData;
    isRunning: boolean;
    inputSummary: { textCount: number; imageCount: number; videoCount: number; audioCount: number; characterCount: number };
    onConfigChange: (nodeId: string, patch: Partial<MtdadaNodeMetadata>) => void;
    onGenerate: (nodeId: string) => void;
    onComposerToggle: () => void;
    workspaceMode?: MtdadaWorkspaceMode;
};

const videoOperationOptions: Array<{ label: string; value: MtdadaVideoEditOperation }> = [
    { label: "文生视频", value: "text_to_video" },
    { label: "图生视频", value: "image_to_video" },
    { label: "全模态参考", value: "reference_to_video" },
    { label: "视频续写", value: "extend" },
    { label: "局部修改", value: "inpaint" },
    { label: "元素替换", value: "replace_element" },
    { label: "运镜调整", value: "camera_motion" },
    { label: "风格迁移", value: "style_transfer" },
    { label: "音频生视频", value: "audio_to_video" },
    { label: "版本对比", value: "compare_versions" },
];

export function MtdadaConfigNodePanel({ node, isRunning, inputSummary, onConfigChange, onGenerate, onComposerToggle, workspaceMode = "professional" }: MtdadaConfigNodePanelProps) {
    const globalConfig = useEffectiveConfig();
    const theme = mtdadaThemes[useActiveTheme()];
    const mode = node.metadata?.generationMode === "video" || node.metadata?.generationMode === "audio" ? node.metadata.generationMode : "image";
    node = { ...node, metadata: canonicalGenerationMetadata(node, mode) };
    const simpleMode = workspaceMode === "simple";
    const requirements: ModelRequirements = {
        capability: mode,
        input: inputSummary,
        videoOperation: node.metadata?.videoEditOperation,
        videoSeconds: mode === "video" ? (node.metadata?.seconds ?? globalConfig.videoSeconds) : undefined,
        options: modelRequestOptions(
            {
                ...globalConfig,
                size: node.metadata?.size || globalConfig.size,
                quality: node.metadata?.quality || globalConfig.quality,
                count: String(node.metadata?.count || globalConfig.count),
                videoSeconds: node.metadata?.seconds ?? globalConfig.videoSeconds,
                vquality: node.metadata?.vquality || globalConfig.vquality,
                videoGenerateAudio: node.metadata?.generateAudio ?? globalConfig.videoGenerateAudio,
                videoWatermark: node.metadata?.watermark ?? globalConfig.videoWatermark,
                audioVoice: node.metadata?.audioVoice ?? globalConfig.audioVoice,
                audioFormat: node.metadata?.audioFormat || globalConfig.audioFormat,
                audioSpeed: node.metadata?.audioSpeed || globalConfig.audioSpeed,
                audioLanguage: node.metadata?.audioLanguage || globalConfig.audioLanguage,
                audioDialect: node.metadata?.audioDialect || globalConfig.audioDialect,
            },
            mode,
        ),
    };
    const config = buildModelNodeConfig(globalConfig, node, mode, requirements);
    const chipStyle = { background: theme.node.fill, color: theme.node.text };
    const hasAnyInput = Boolean(inputSummary.textCount || inputSummary.imageCount || inputSummary.videoCount || inputSummary.audioCount || inputSummary.characterCount);
    const hasComposerContent = Boolean(nodeGenerationPrompt(node).trim());
    const capabilityError = mediaSettingIssues(config, mode).map((item) => item.message).join("；");
    const canGenerate = (hasComposerContent || (mode === "audio" ? inputSummary.textCount > 0 : hasAnyInput)) && !capabilityError;

    return (
        <div className="mtdada-config-node-panel thin-scrollbar flex h-full w-full cursor-move flex-col gap-4 overflow-y-auto px-4 pb-4 pt-8 text-sm" style={{ color: theme.node.text }} onWheel={(event) => event.stopPropagation()}>
            <div className="flex min-h-9 items-center justify-between gap-3">
                <div className="shrink-0 text-sm font-semibold">{simpleMode ? "快速生成" : "生成配置"}</div>
                {simpleMode ? (
                    <span className="rounded-md px-2 py-1 text-[var(--fs-tiny)]" style={{ background: theme.node.fill, color: theme.node.muted }}>
                        自动配置
                    </span>
                ) : (
                    <div className="cursor-default" data-mtdada-no-zoom onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
                        <Segmented
                            size="small"
                            className="mtdada-config-mode !rounded-md !p-0.5"
                            value={mode}
                            onChange={(value) => onConfigChange(node.id, { generationMode: value as MtdadaGenerationMode })}
                            options={[
                                {
                                    value: "image",
                                    label: (
                                        <span className="inline-flex items-center gap-1">
                                            <ImageIcon className="size-3.5" />
                                            生图
                                        </span>
                                    ),
                                },
                                {
                                    value: "video",
                                    label: (
                                        <span className="inline-flex items-center gap-1">
                                            <Video className="size-3.5" />
                                            视频
                                        </span>
                                    ),
                                },
                                {
                                    value: "audio",
                                    label: (
                                        <span className="inline-flex items-center gap-1">
                                            <Music2 className="size-3.5" />
                                            音频
                                        </span>
                                    ),
                                },
                            ]}
                        />
                    </div>
                )}
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-2">
                <InputChip label="提示词" value={`${inputSummary.textCount} 个`} style={chipStyle} />
                <InputChip label="参考图" value={`${inputSummary.imageCount} 张`} style={chipStyle} />
                <InputChip label="参考视频" value={`${inputSummary.videoCount} 个`} style={chipStyle} />
                <InputChip label="参考音频" value={`${inputSummary.audioCount} 个`} style={chipStyle} />
                {inputSummary.characterCount ? <InputChip label="角色卡" value={`${inputSummary.characterCount} 个`} style={chipStyle} /> : null}
            </div>

            <button
                type="button"
                className="mtdada-config-prompt-button group flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left"
                style={{ background: theme.node.fill, color: theme.node.text }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={onComposerToggle}
            >
                <span className="grid size-7 shrink-0 place-items-center rounded-md" style={{ background: theme.node.panel }}>
                    {simpleMode ? <MessageSquare className="size-3.5" /> : <SlidersHorizontal className="size-3.5" />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-[var(--fs-label)] font-semibold">{simpleMode ? "编辑生成内容" : "组装提示词"}</span>
                    <span className="block truncate text-[var(--fs-tiny)]" style={{ color: theme.node.muted }}>
                        {hasComposerContent ? "已填写，可继续编辑或引用素材" : "输入提示词，或用 @ 引用连接素材"}
                    </span>
                </span>
                <ChevronDown className="size-3.5 -rotate-90 opacity-45 transition-opacity duration-150 group-hover:opacity-80" />
            </button>

            {mode === "video" && !simpleMode ? (
                <div className="cursor-default" data-mtdada-no-zoom onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()}>
                    <div
                        className="flex h-9 min-w-0 items-center gap-2 rounded-lg border px-2 text-[var(--fs-label)]"
                        style={{ background: theme.node.fill, borderColor: theme.node.stroke, color: theme.node.text }}
                        title="已连接的图片、视频和音频会按当前工作流字段映射自动传入"
                    >
                        <ImageIcon className="size-3.5 shrink-0 opacity-75" />
                        <span className="shrink-0 font-medium">全能参考</span>
                        <span className="min-w-0 truncate opacity-60">已连接媒体自动映射</span>
                    </div>
                </div>
            ) : null}

            {simpleMode ? (
                <div className="rounded-lg px-3 py-2 text-[var(--fs-label)]" style={{ background: theme.node.fill, color: theme.node.muted }}>
                    将使用当前默认模型与生成参数
                </div>
            ) : (
                <div className="flex min-w-0 flex-col gap-3">
                    <span className="text-xs" style={{ color: theme.node.muted }}>{modelOptionName(config.model) || "请选择模型"}</span>
                </div>
            )}


            {capabilityError ? (
                <div className="rounded-lg px-3 py-2 text-[var(--fs-tiny)]" style={{ background: theme.accent.danger + "18", color: theme.accent.danger }}>
                    {capabilityError}
                </div>
            ) : null}

            <Button type="primary" className="mt-auto !h-9 !w-full !cursor-pointer !rounded-lg" disabled={isRunning || !canGenerate} onMouseDown={(event) => event.stopPropagation()} onClick={() => onGenerate(node.id)}>
                <span className="inline-flex items-center gap-2">
                    {isRunning ? (
                        <>
                            <LoaderCircle className="size-4 animate-spin" />
                            <span>生成中</span>
                        </>
                    ) : (
                        <>
                            <span>生成</span>
                            <Play className="size-4" />
                            <span>开始生成</span>
                        </>
                    )}
                </span>
            </Button>
        </div>
    );
}

function defaultVideoOperation(inputSummary: MtdadaConfigNodePanelProps["inputSummary"]): MtdadaVideoEditOperation {
    const visualInputCount = inputSummary.imageCount + inputSummary.characterCount;
    if (inputSummary.audioCount > 0 && visualInputCount === 0 && inputSummary.videoCount === 0) return "audio_to_video";
    if (inputSummary.videoCount > 0) return "extend";
    if (visualInputCount > 0) return "image_to_video";
    return "text_to_video";
}

function InputChip({ label, value, style }: { label: string; value: string; style: CSSProperties }) {
    return (
        <div className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[var(--fs-label)]" style={style}>
            <span>{label}</span>
            <span className="font-medium">{value}</span>
        </div>
    );
}

function buildModelNodeConfig(globalConfig: AiConfig, node: MtdadaNodeData, mode: MtdadaGenerationMode, requirements: ModelRequirements): AiConfig {
    node = { ...node, metadata: canonicalGenerationMetadata(node, mode) };
    const defaultModel = mode === "image" ? globalConfig.imageModel : mode === "video" ? globalConfig.videoModel : mode === "audio" ? globalConfig.audioModel : globalConfig.textModel;
    const fallbackModel = mode === "image" ? defaultConfig.imageModel : mode === "video" ? defaultConfig.videoModel : mode === "audio" ? defaultConfig.audioModel : defaultConfig.textModel;
    const storedModel = node.metadata?.model;
    const preferredModel = storedModel && configuredModelMatchesCapability(globalConfig, storedModel, mode) ? storedModel : defaultModel && configuredModelMatchesCapability(globalConfig, defaultModel, mode) ? defaultModel : fallbackModel;
    const model = resolveCompatibleModel(globalConfig, preferredModel, mode === "image" ? { ...requirements, imageSize: node.metadata?.size || globalConfig.size || defaultConfig.size } : requirements) || preferredModel;
    const generationDefaults = resolveModelGenerationDefaults(
        globalConfig,
        model,
        mode === "image" ? "image" : mode === "video" ? "video" : undefined,
        mode === "image"
            ? {
                  size: node.metadata?.size,
                  imageResolution: node.metadata?.imageResolution,
                  imageParameters: node.metadata?.imageParameters,
                  quality: node.metadata?.quality,
                  transparentBackground: node.metadata?.transparentBackground,
                  count: String(node.metadata?.count || globalConfig.mtdadaImageCount || globalConfig.count || defaultConfig.count),
              }
            : {
                  size: node.metadata?.size,
                  videoSeconds: node.metadata?.seconds,
                  vquality: node.metadata?.vquality,
                  videoGenerateAudio: node.metadata?.generateAudio,
                  videoWatermark: node.metadata?.watermark,
              },
        {
            size: globalConfig.size || defaultConfig.size,
            imageResolution: globalConfig.imageResolution || defaultConfig.imageResolution,
            imageParameters: globalConfig.imageParameters ?? "{}",
            quality: globalConfig.quality || defaultConfig.quality,
            transparentBackground: globalConfig.transparentBackground || defaultConfig.transparentBackground,
            count: String(globalConfig.mtdadaImageCount || globalConfig.count || defaultConfig.count),
            videoSeconds: globalConfig.videoSeconds || defaultConfig.videoSeconds,
            vquality: globalConfig.vquality || defaultConfig.vquality,
            videoGenerateAudio: globalConfig.videoGenerateAudio || defaultConfig.videoGenerateAudio,
            videoWatermark: globalConfig.videoWatermark || defaultConfig.videoWatermark,
        },
    );
    const videoProfile = mode === "video" ? modelCapabilityConfigFor(globalConfig, model).video! : undefined;
    const result: AiConfig = {
        ...globalConfig,
        model,
        quality: generationDefaults.quality ?? globalConfig.quality ?? defaultConfig.quality,
        imageResolution: generationDefaults.imageResolution ?? globalConfig.imageResolution ?? defaultConfig.imageResolution,
        imageParameters: generationDefaults.imageParameters ?? globalConfig.imageParameters ?? "{}",
        size: generationDefaults.size ?? globalConfig.size ?? defaultConfig.size,
        transparentBackground: generationDefaults.transparentBackground || "false",
        videoSeconds: generationDefaults.videoSeconds ?? normalizeVideoDuration(globalConfig.videoSeconds || defaultConfig.videoSeconds),
        vquality: generationDefaults.vquality ?? normalizeVideoResolution(globalConfig.vquality || defaultConfig.vquality),
        videoGenerateAudio: videoProfile?.generateAudio.supported ? (generationDefaults.videoGenerateAudio ?? String(videoProfile.generateAudio.default)) : "false",
        videoWatermark: videoProfile?.watermark.supported ? (generationDefaults.videoWatermark ?? String(videoProfile.watermark.default)) : "false",
        audioVoice: node.metadata?.audioVoice ?? globalConfig.audioVoice ?? defaultConfig.audioVoice,
        audioFormat: node.metadata?.audioFormat || globalConfig.audioFormat || defaultConfig.audioFormat,
        audioSpeed: node.metadata?.audioSpeed || globalConfig.audioSpeed || defaultConfig.audioSpeed,
        audioLanguage: node.metadata?.audioLanguage || globalConfig.audioLanguage || defaultConfig.audioLanguage,
        audioDialect: node.metadata?.audioDialect || globalConfig.audioDialect || defaultConfig.audioDialect,
        audioInstructions: node.metadata?.audioInstructions || globalConfig.audioInstructions || defaultConfig.audioInstructions,
        audioEmotionControlMethod: node.metadata?.audioEmotionControlMethod || globalConfig.audioEmotionControlMethod || defaultConfig.audioEmotionControlMethod,
        audioEmotionRandom: node.metadata?.audioEmotionRandom || globalConfig.audioEmotionRandom || defaultConfig.audioEmotionRandom,
        audioEmotionHappy: node.metadata?.audioEmotionHappy || globalConfig.audioEmotionHappy || defaultConfig.audioEmotionHappy,
        audioEmotionAngry: node.metadata?.audioEmotionAngry || globalConfig.audioEmotionAngry || defaultConfig.audioEmotionAngry,
        audioEmotionSad: node.metadata?.audioEmotionSad || globalConfig.audioEmotionSad || defaultConfig.audioEmotionSad,
        audioEmotionAfraid: node.metadata?.audioEmotionAfraid || globalConfig.audioEmotionAfraid || defaultConfig.audioEmotionAfraid,
        audioEmotionDisgusted: node.metadata?.audioEmotionDisgusted || globalConfig.audioEmotionDisgusted || defaultConfig.audioEmotionDisgusted,
        audioEmotionMelancholic: node.metadata?.audioEmotionMelancholic || globalConfig.audioEmotionMelancholic || defaultConfig.audioEmotionMelancholic,
        audioEmotionSurprised: node.metadata?.audioEmotionSurprised || globalConfig.audioEmotionSurprised || defaultConfig.audioEmotionSurprised,
        audioEmotionCalm: node.metadata?.audioEmotionCalm || globalConfig.audioEmotionCalm || defaultConfig.audioEmotionCalm,
        count: generationDefaults.count || String(node.metadata?.count || (mode === "image" ? globalConfig.mtdadaImageCount || globalConfig.count : globalConfig.count) || defaultConfig.count),
    };
    return resolvedMediaConfig(result, mode);
}

function videoConfigPatch(key: keyof AiConfig, value: string) {
    if (key === "videoSeconds") return { seconds: value };
    if (key === "videoGenerateAudio") return { generateAudio: value };
    if (key === "videoWatermark") return { watermark: value };
    if (key === "videoArkPrivateAssetUpload") return { arkPrivateAssetUpload: value };
    return { [key]: value };
}

function audioConfigPatch(key: MtdadaAudioSettingKey, value: string) {
    if (key === "audioVoice") return { audioVoice: value };
    if (key === "audioFormat") return { audioFormat: value };
    if (key === "audioSpeed") return { audioSpeed: value };
    if (key === "audioLanguage") return { audioLanguage: value };
    if (key === "audioDialect") return { audioDialect: value };
    if (key === "audioInstructions") return { audioInstructions: value };
    return { [key]: value };
}
