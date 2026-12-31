// 画布节点的运行状态内容：生成中（阶段、耗时、三段进度）、失败（重新获取 / 重新保存 / 重新生成）与未知节点兜底。

import { type GenerationTask } from "@/services/api/task-center";
import {
    generationPhaseHint,
    generationPhaseLabel,
    generationPhaseStep,
    generationTaskPhase,
    generationTaskSavingState,
    generationTaskShowsProgress,
    isGenerationTaskSubmissionUncertain,
    type GenerationMediaKind,
    type GenerationPhase,
} from "@/lib/generation-task-display";
import { AlertCircle, AlertTriangle, AudioLines, CloudOff, FileText, Film, Image as ImageIcon, RefreshCw, RotateCcw, ShieldAlert, Type, type LucideIcon } from "lucide-react";
import { type CSSProperties, type MouseEvent } from "react";
import { useTaskElapsed } from "@/hooks/use-task-elapsed";
import { mtdadaNodeCanResyncTask } from "@/lib/mtdada/mtdada-task-state";
import { CONTENT_MODERATION_ERROR_CODE, generationErrorMessage, isContentModerationError } from "@/lib/generation-error";
import { GenerationPhaseSteps } from "@/components/ai/generation-phase-steps";
import type { MtdadaTheme } from "@/lib/mtdada-theme";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import type { MtdadaNodeContentProps } from "./mtdada-node-content";

function mtdadaNodeGenerationKind(type: MtdadaNodeData["type"]): GenerationMediaKind {
    if (type === MtdadaNodeType.Video) return "video";
    if (type === MtdadaNodeType.Audio) return "audio";
    if (type === MtdadaNodeType.Image) return "image";
    return "text";
}

const generationKindIcon: Record<GenerationMediaKind, LucideIcon> = { image: ImageIcon, video: Film, audio: AudioLines, text: Type };

// 画布主题是随画布明暗切换的 JS 对象，这里转成局部 CSS 变量；样式统一写在 globals.css 的 .mtdada-gen-*。
function mtdadaGenerationStateStyle(theme: MtdadaTheme): CSSProperties {
    return {
        "--mtdada-gen-ink": theme.node.text,
        "--mtdada-gen-muted": theme.node.muted,
        "--mtdada-gen-track": theme.node.stroke,
        "--mtdada-gen-surface": theme.node.fill,
        "--mtdada-gen-primary": theme.accent.primary,
        "--mtdada-gen-on-primary": theme.accent.onPrimary,
        "--mtdada-gen-danger": theme.accent.danger,
    } as CSSProperties;
}

function stopMtdadaPointer(event: MouseEvent) {
    event.stopPropagation();
}

function TaskDetailButton({ node, onOpenTaskDetails }: Pick<MtdadaNodeContentProps, "node" | "onOpenTaskDetails">) {
    const taskId = node.metadata?.taskId;
    if (!taskId || !onOpenTaskDetails) return null;
    return (
        <button
            type="button"
            className="mtdada-gen-detail"
            title={`任务 ${taskId}`}
            onMouseDown={stopMtdadaPointer}
            onPointerDown={stopMtdadaPointer}
            onClick={(event) => {
                event.stopPropagation();
                onOpenTaskDetails(node);
            }}
        >
            <FileText aria-hidden="true" />
            查看详情
        </button>
    );
}

export function LoadingContent({ node, theme, onOpenTaskDetails }: Pick<MtdadaNodeContentProps, "node" | "theme" | "onOpenTaskDetails">) {
    const metadata = node.metadata;
    const taskId = metadata?.taskId;
    const displayTask = {
        status: (metadata?.taskStatus || "running") as GenerationTask["status"],
        stage: metadata?.taskStage,
        mediaStage: metadata?.taskMediaStage,
        progress: metadata?.taskProgress,
    };
    const workflow = metadata?.imageLayerWorkflow;
    // 还没拿到任务 ID 时一律视为“提交中”，不展示前端占位用的阶段字符串。
    const phase: GenerationPhase = taskId ? generationTaskPhase(displayTask) : "submitting";
    const kind = mtdadaNodeGenerationKind(node.type);
    const Icon = generationKindIcon[kind];
    const uncertain = phase === "uncertain";
    const title = workflow ? (workflow.stage === "planning" ? "正在规划拆层" : `正在拆层 · 共 ${workflow.total} 张`) : metadata?.experimentalLayerPlan?.progress || generationPhaseLabel(phase, kind, metadata?.taskStage);
    const progress = taskId && generationTaskShowsProgress(displayTask) && typeof metadata?.taskProgress === "number" ? Math.max(0, Math.min(100, Math.round(metadata.taskProgress))) : null;
    const startedAt = workflow?.startedAt || metadata?.taskCreatedAt;
    const elapsed = useTaskElapsed(startedAt, taskTerminalStatus(metadata?.taskStatus) ? metadata?.taskCompletedAt : undefined);
    // 恢复监听没能确认状态时会在生成中节点上留下诊断（例如“最近任务中未找到对应记录”），以前完全不可见。
    const diagnostic = metadata?.errorDetails ? generationErrorMessage(metadata.errorDetails) : "";
    const hint = workflow ? "" : generationPhaseHint(phase, kind, metadata?.taskStage);
    const meta = uncertain ? "" : [progress !== null ? `${progress}%` : "", startedAt ? `已用时 ${elapsed}` : ""].filter(Boolean).join(" · ");
    return (
        <div className="mtdada-gen-state" data-phase={phase} data-saving={phase === "saving" ? generationTaskSavingState(metadata?.taskStage) : undefined} style={mtdadaGenerationStateStyle(theme)}>
            <span className="mtdada-gen-indicator" aria-hidden="true">
                {uncertain ? (
                    <AlertTriangle />
                ) : (
                    <>
                        <span className="mtdada-gen-ring animate-spin" />
                        <Icon />
                    </>
                )}
            </span>
            <span className="mtdada-gen-copy">
                {/* 只有阶段标题进入读屏播报；每秒变化的耗时不放进 live region。 */}
                <span className="mtdada-gen-title" role="status">
                    {title}
                </span>
                {meta ? <span className="mtdada-gen-meta">{meta}</span> : null}
                {diagnostic ? (
                    <span className="mtdada-gen-diagnostic" title={diagnostic}>
                        {diagnostic}
                    </span>
                ) : hint ? (
                    <span className="mtdada-gen-hint">{hint}</span>
                ) : null}
            </span>
            {!uncertain && !workflow ? <GenerationPhaseSteps className="mtdada-gen-steps" step={generationPhaseStep(phase)} progress={progress} /> : null}
            <TaskDetailButton node={node} onOpenTaskDetails={onOpenTaskDetails} />
        </div>
    );
}

function taskTerminalStatus(status?: string) {
    return status === "succeeded" || status === "failed" || status === "cancelled";
}

type MtdadaFailureKind = "uncertain" | "moderation" | "recover-media" | "resync" | "failed";
type MtdadaFailureView = { kind: MtdadaFailureKind; tone: "error" | "warning"; icon: LucideIcon; title: string; description: string; detail?: string };

/**
 * 失败态按“用户下一步该做什么”分类，而不是只回显错误原文：
 * 后端未确认失败的只需重新获取，作品已生成但保存失败的只需重新保存，只有真正失败才建议重新生成。
 */
function mtdadaFailureView(node: MtdadaNodeData): MtdadaFailureView {
    const metadata = node.metadata;
    const reason = generationErrorMessage(metadata?.errorDetails);
    if (isGenerationTaskSubmissionUncertain({ status: (metadata?.taskStatus || "failed") as GenerationTask["status"], stage: metadata?.taskStage })) {
        return { kind: "uncertain", tone: "warning", icon: AlertTriangle, title: "提交结果待确认", description: "为避免重复提交，未自动重试，可在详情里核对", detail: reason };
    }
    if (metadata?.generationErrorCode === CONTENT_MODERATION_ERROR_CODE || isContentModerationError(metadata?.errorDetails)) {
        return { kind: "moderation", tone: "error", icon: ShieldAlert, title: "未通过内容审核", description: reason };
    }
    if (metadata?.taskCanRecoverMedia) return { kind: "recover-media", tone: "warning", icon: AlertTriangle, title: "作品保存未完成", description: "作品已生成，重新保存不会重新生成", detail: reason };
    if (mtdadaNodeCanResyncTask(metadata, node.type)) {
        if (node.type === "video" && metadata?.taskStatus === "failed") return { kind: "resync", tone: "warning", icon: CloudOff, title: "视频结果待取回", description: "取回后保存作品，并按原订单结算", detail: reason };
        return metadata?.resourceReloadAvailable
            ? { kind: "resync", tone: "warning", icon: CloudOff, title: "作品载入失败", description: "作品已生成，重新获取不会重新生成", detail: reason }
            : { kind: "resync", tone: "warning", icon: CloudOff, title: "状态同步中断", description: "任务仍在后台进行，重新获取不会重新生成", detail: reason };
    }
    return { kind: "failed", tone: "error", icon: AlertCircle, title: metadata?.isBatchRoot ? "部分图片未生成" : "生成失败", description: reason };
}

export function ErrorContent({ node, theme, onRetry, onReloadResource, onOpenTaskDetails }: Pick<MtdadaNodeContentProps, "node" | "theme" | "onRetry" | "onReloadResource" | "onOpenTaskDetails">) {
    const view = mtdadaFailureView(node);
    const Icon = view.icon;
    const runAction = (action?: (node: MtdadaNodeData) => void) => (event: MouseEvent) => {
        event.stopPropagation();
        action?.(node);
    };
    const actionProps = { type: "button" as const, onMouseDown: stopMtdadaPointer, onPointerDown: stopMtdadaPointer };
    return (
        <div className="mtdada-gen-state is-failure" data-tone={view.tone} style={mtdadaGenerationStateStyle(theme)}>
            <span className="mtdada-gen-indicator" aria-hidden="true">
                <Icon />
            </span>
            <span className="mtdada-gen-copy">
                <span className="mtdada-gen-title">{view.title}</span>
                <span className="mtdada-gen-reason" title={view.detail}>
                    {view.description}
                </span>
            </span>
            {view.kind === "uncertain" || view.kind === "moderation" ? (
                <TaskDetailButton node={node} onOpenTaskDetails={onOpenTaskDetails} />
            ) : (
                <span className="mtdada-gen-actions">
                    {view.kind === "recover-media" ? (
                        <button {...actionProps} className="mtdada-gen-action is-primary" onClick={runAction(onRetry)}>
                            <RefreshCw aria-hidden="true" />
                            重新保存
                        </button>
                    ) : view.kind === "resync" ? (
                        <>
                            <button {...actionProps} className="mtdada-gen-action is-primary" onClick={runAction(onReloadResource)}>
                                <RefreshCw aria-hidden="true" />
                                重新获取
                            </button>
                            <button {...actionProps} className="mtdada-gen-action" onClick={runAction(onRetry)}>
                                <RotateCcw aria-hidden="true" />
                                重新生成
                            </button>
                        </>
                    ) : (
                        <button {...actionProps} className="mtdada-gen-action is-primary" onClick={runAction(onRetry)}>
                            <RotateCcw aria-hidden="true" />
                            {node.metadata?.isBatchRoot ? "重新生成失败项" : "重新生成"}
                        </button>
                    )}
                    <TaskDetailButton node={node} onOpenTaskDetails={onOpenTaskDetails} />
                </span>
            )}
        </div>
    );
}

export function UnknownNodeContent({ theme }: Pick<MtdadaNodeContentProps, "theme">) {
    return (
        <div className="flex h-full w-full items-center justify-center text-sm" style={{ color: theme.node.placeholder }}>
            未知节点
        </div>
    );
}
