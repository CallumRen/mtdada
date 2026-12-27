import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { App } from "antd";
import { AppModal } from "@/components/ui/product/app-modal";
import { Check, Maximize2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { MtdadaDrawingEditorHandle } from "@/components/mtdada/mtdada-drawing-editor-types";
import { drawingEngineForNode, drawingEngineLabel, isDrawingEngineAvailable } from "@/lib/mtdada/mtdada-drawing-engine";
import { loadMtdadaDrawing, saveMtdadaDrawing, type MtdadaDrawingSnapshot } from "@/lib/mtdada/mtdada-drawing-storage";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import { useUserStore } from "@/stores/use-user-store";
import type { MtdadaNodeData } from "@/types/mtdada";

const MtdadaDrawingTldrawEditor = lazy(() => import("@/components/mtdada/mtdada-drawing-tldraw-editor").then((module) => ({ default: module.MtdadaDrawingTldrawEditor })));
const MtdadaDrawingExcalidrawEditor = lazy(() => import("@/components/mtdada/mtdada-drawing-excalidraw-editor").then((module) => ({ default: module.MtdadaDrawingExcalidrawEditor })));

type MtdadaDrawingEditorModalProps = {
    open: boolean;
    projectId: string;
    node: MtdadaNodeData | null;
    onClose: () => void;
    onSaved: (nodeId: string, summary: Pick<MtdadaDrawingSnapshot, "engine" | "revision" | "updatedAt" | "shapeCount" | "pageCount">) => void;
};

export function MtdadaDrawingEditorModal({ open, projectId, node, onClose, onSaved }: MtdadaDrawingEditorModalProps) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const colorScheme = useActiveTheme();
    const tldrawLicenseKey = useUserStore((state) => state.drawingEngine.tldrawLicenseKey);
    const engine = drawingEngineForNode(node);
    const currentRef = useRef<MtdadaDrawingSnapshot | null>(null);
    const editorRef = useRef<MtdadaDrawingEditorHandle | null>(null);
    const [snapshot, setSnapshot] = useState<unknown>(null);
    const [loaded, setLoaded] = useState(false);
    const [entered, setEntered] = useState(false);
    const [ready, setReady] = useState(false);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState("");

    useEffect(() => {
        if (!open || !node?.metadata?.drawingId) return;
        let cancelled = false;
        setLoaded(false);
        setReady(false);
        setLoadError("");
        setSnapshot(null);
        currentRef.current = null;
        void loadMtdadaDrawing(projectId, node.metadata.drawingId)
            .then((saved) => {
                if (cancelled) return;
                if (saved && saved.engine !== engine) throw new Error(t("mtdadaA.drawingModal.engineMismatch", { expected: drawingEngineLabel(engine), actual: drawingEngineLabel(saved.engine) }));
                currentRef.current = saved;
                setSnapshot(saved?.snapshot || null);
                setLoaded(true);
            })
            .catch((error) => {
                if (cancelled) return;
                const detail = error instanceof Error ? error.message : t("mtdadaA.drawingModal.localUnreadable");
                setLoadError(detail);
                message.error(t("mtdadaA.drawingModal.loadFailed", { detail }));
            });
        return () => {
            cancelled = true;
        };
    }, [engine, message, node?.metadata?.drawingId, open, projectId, t]);

    const handleSave = async () => {
        if (!node?.metadata?.drawingId || !ready || !editorRef.current) return false;
        setSaving(true);
        try {
            const draft = await editorRef.current.createSave();
            const saved = await saveMtdadaDrawing(projectId, node.metadata.drawingId, engine, draft.snapshot, currentRef.current, draft.preview, draft.render);
            currentRef.current = saved;
            onSaved(node.id, saved);
            return true;
        } catch (error) {
            message.error(error instanceof Error ? t("mtdadaA.drawingModal.saveFailedWithReason", { reason: error.message }) : t("mtdadaA.drawingModal.saveFailed"));
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handleClose = async () => {
        if (!loadError && ready && !(await handleSave())) return;
        onClose();
    };

    const unavailable = !isDrawingEngineAvailable(engine, tldrawLicenseKey);
    // Excalidraw 挂载时用屏幕上的绘图区尺寸定位笔迹，需要等弹窗缩放结束。
    const canMountEditor = loaded && (engine !== "excalidraw" || entered);
    return (
        <AppModal flush open={open} afterOpenChange={setEntered} onCancel={() => void handleClose()} footer={null} closable={false} destroyOnHidden width="100vw" centered className="mtdada-drawing-editor-modal">
            <div className="flex h-[min(92dvh,980px)] flex-col">
                <div className="flex h-12 shrink-0 items-center justify-between border-b px-4" style={{ background: "var(--background)", borderColor: "var(--border)" }}>
                    <div className="flex min-w-0 items-center gap-2">
                        <Maximize2 className="size-4 opacity-55" />
                        <span className="truncate text-sm font-semibold">{node?.title || t("mtdadaA.drawingModal.defaultTitle")}</span>
                        <span className="text-[var(--fs-label)] opacity-45">
                            {drawingEngineLabel(engine)} · {ready ? t("mtdadaA.drawingModal.loaded") : t("mtdadaA.drawingModal.loading")}
                        </span>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            className="inline-flex h-8 items-center gap-2 rounded-md border px-3 text-xs font-medium transition hover:bg-black/5 disabled:opacity-45 dark:hover:bg-white/10"
                            disabled={!ready || saving || unavailable}
                            onClick={() => void handleSave()}
                        >
                            <Check className="size-3.5" />
                            {saving ? t("mtdadaA.drawingModal.saving") : t("mtdadaA.drawingModal.save")}
                        </button>
                        <button type="button" className="grid size-8 place-items-center rounded-md border transition hover:bg-black/5 dark:hover:bg-white/10" aria-label={t("mtdadaA.drawingModal.close")} onClick={() => void handleClose()}>
                            <X className="size-4" />
                        </button>
                    </div>
                </div>
                <div className="relative min-h-0 flex-1">
                    {unavailable ? (
                        <EditorState title={t("mtdadaA.drawingModal.tldrawUnlicensed")} detail={t("mtdadaA.drawingModal.tldrawUnlicensedDetail")} />
                    ) : loadError ? (
                        <EditorState title={t("mtdadaA.drawingModal.openFailed")} detail={loadError} />
                    ) : canMountEditor ? (
                        <Suspense fallback={<EditorState title={t("mtdadaA.drawingModal.loadingTools")} />}>
                            {engine === "excalidraw" ? (
                                <MtdadaDrawingExcalidrawEditor ref={editorRef} snapshot={snapshot} colorScheme={colorScheme} onReady={() => setReady(true)} />
                            ) : (
                                <MtdadaDrawingTldrawEditor ref={editorRef} snapshot={snapshot} colorScheme={colorScheme} onReady={() => setReady(true)} />
                            )}
                        </Suspense>
                    ) : (
                        <EditorState title={t("mtdadaA.drawingModal.preparing")} />
                    )}
                </div>
            </div>
        </AppModal>
    );
}

function EditorState({ title, detail }: { title: string; detail?: string }) {
    return (
        <div className="grid h-full place-items-center px-6 text-center">
            <div>
                <div className="text-sm font-medium">{title}</div>
                {detail ? <div className="mt-1 text-xs text-foreground/50">{detail}</div> : null}
            </div>
        </div>
    );
}
