import { useSyncExternalStore, type CSSProperties } from "react";
import { AlertCircle, ImageUp, FileText, Film, Music2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import { uploadPreviewClarity, uploadVeilOpacity } from "@/lib/mtdada/mtdada-file-upload";
import type { MtdadaTheme } from "@/lib/mtdada-theme";
import { setUploadPreviewThumb, subscribeUploadPreviews, UPLOAD_THUMB_FAILED, uploadPreviewThumb, uploadPreviewUrl } from "@/services/mtdada-upload-preview";
import { useMtdadaNodeActions } from "./mtdada-node-action-context";
import "./mtdada-file-upload.css";

export function MtdadaFileUploadContent({ node, theme, reduceMotion = false }: { node: MtdadaNodeData; theme: MtdadaTheme; reduceMotion?: boolean }) {
    const { t } = useTranslation();
    const { upload } = useMtdadaNodeActions();
    const failed = node.metadata?.fileUpload === "error";
    const percent = node.metadata?.fileUploadProgress;
    const saving = !failed && percent === 100;
    const label = t(node.type === MtdadaNodeType.Image ? "mtdadaA.mediaNoun.image" : node.type === MtdadaNodeType.Video ? "mtdadaA.mediaNoun.video" : node.type === MtdadaNodeType.Audio ? "mtdadaA.mediaNoun.audio" : "mtdadaA.mediaNoun.text");
    const Icon = failed ? AlertCircle : node.type === MtdadaNodeType.Video ? Film : node.type === MtdadaNodeType.Audio ? Music2 : node.type === MtdadaNodeType.Text ? FileText : ImageUp;
    const previewUrl = failed ? "" : uploadPreviewUrl(node.id);
    // 磨砂底图异步生成，生成后只让这个节点重新渲染。
    const thumb = useSyncExternalStore(subscribeUploadPreviews, () => (failed ? "" : uploadPreviewThumb(node.id)), () => "");
    const detail = failed ? node.metadata?.errorDetails || t("mtdadaA.fileUpload.retryHint") : saving ? t("mtdadaA.fileUpload.saving") : percent !== undefined ? t("mtdadaA.fileUpload.uploadedPercent", { percent }) : t("mtdadaA.fileUpload.preparing");
    const style = { "--upload-surface": theme.node.fill, "--upload-text": theme.node.text, "--upload-muted": theme.node.muted } as CSSProperties;
    const progressbar = !failed ? <span role="progressbar" aria-label={t("mtdadaA.fileUpload.progressLabel", { media: label })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={detail} className="sr-only" /> : null;

    if (previewUrl) {
        // 有本地预览时不叠加卡片：极小尺寸放大的底图天然模糊（磨砂），清晰原图按真实进度淡入。
        // 只改不透明度，不对原图使用 CSS 模糊滤镜——后者在缩放画布时逐帧重新栅格化，会拖慢整个画布。
        // 底图生成失败时退回直接显示清晰原图，不让画面一直发暗。
        const thumbReady = Boolean(thumb) && thumb !== UPLOAD_THUMB_FAILED;
        const clarity = thumb === UPLOAD_THUMB_FAILED ? 1 : uploadPreviewClarity(percent);
        return (
            <div className="mtdada-file-upload" data-preview="true" data-state={saving ? "saving" : "uploading"} data-static={reduceMotion || undefined} style={style}>
                {thumbReady ? <img className="mtdada-file-upload-thumb" src={thumb} alt="" aria-hidden="true" draggable={false} /> : null}
                {node.type === MtdadaNodeType.Video ? (
                    <video
                        className="mtdada-file-upload-preview"
                        style={{ opacity: clarity }}
                        src={previewUrl}
                        muted
                        playsInline
                        preload="metadata"
                        aria-hidden="true"
                        tabIndex={-1}
                        onLoadedData={(event) => setUploadPreviewThumb(node.id, event.currentTarget, event.currentTarget.videoWidth, event.currentTarget.videoHeight)}
                    />
                ) : (
                    <img className="mtdada-file-upload-preview" style={{ opacity: clarity }} src={previewUrl} alt="" aria-hidden="true" decoding="async" draggable={false} />
                )}
                <span className="mtdada-file-upload-chip" aria-hidden="true">
                    <span className="mtdada-file-upload-chip-dot" />
                    {saving ? t("mtdadaA.fileUpload.processing") : percent !== undefined ? `${percent}%` : t("mtdadaA.fileUpload.preparingShort")}
                </span>
                <span className="sr-only" role="status" aria-live="polite" aria-busy="true">{t("mtdadaA.fileUpload.uploadingStatus", { media: label, detail })}</span>
                {progressbar}
            </div>
        );
    }

    return (
        <div className="mtdada-file-upload" data-state={failed ? "error" : saving ? "saving" : "uploading"} data-static={reduceMotion || failed || undefined} style={style}>
            <div className="mtdada-file-upload-glow" aria-hidden="true" style={{ opacity: uploadVeilOpacity(percent) }} />
            <div className="mtdada-file-upload-frost" aria-hidden="true" style={{ opacity: uploadVeilOpacity(percent) }} />
            <div className="mtdada-file-upload-copy" role="status" aria-live="polite" aria-busy={!failed}>
                <Icon className="size-5" aria-hidden="true" />
                <span className="mtdada-file-upload-label">{failed ? t("mtdadaA.fileUpload.incomplete", { media: label }) : t("mtdadaA.fileUpload.uploading", { media: label })}</span>
                <span className="mtdada-file-upload-detail">{detail}</span>
                {progressbar}
                {failed && upload ? <button type="button" data-mtdada-no-zoom className="mtdada-file-upload-retry" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); upload(node); }}>{t("mtdadaA.fileUpload.chooseAgain")}</button> : null}
            </div>
        </div>
    );
}
