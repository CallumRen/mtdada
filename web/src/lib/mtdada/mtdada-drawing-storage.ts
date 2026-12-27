import localforage from "localforage";

import type { MtdadaDrawingEngine } from "@/lib/mtdada/mtdada-drawing-engine";
import { readImageMeta } from "@/lib/image-utils";
import { getActiveUserScope, captureUserSession, assertCurrentUserSession } from "@/lib/user-scope";
import { imageToDataUrl } from "@/services/image-storage";

export type MtdadaDrawingSnapshot = {
    version: 2;
    engine: MtdadaDrawingEngine;
    snapshot: unknown;
    revision: number;
    updatedAt: string;
    shapeCount: number;
    pageCount: number;
};

export type MtdadaDrawingRenderDraft = {
    blob: Blob;
    pageId: string;
    width: number;
    height: number;
    mimeType: string;
    background: "white";
    storageKey?: string;
    url?: string;
};

export type MtdadaDrawingRender = MtdadaDrawingRenderDraft & {
    version: 1;
    revision: number;
    updatedAt: string;
};

const drawingStore = localforage.createInstance({ name: "mtdada", storeName: "drawing_documents" });
const drawingPreviewStore = localforage.createInstance({ name: "mtdada", storeName: "drawing_previews" });
const drawingRenderStore = localforage.createInstance({ name: "mtdada", storeName: "drawing_generation_renders" });
const INITIAL_DRAWING_RENDER_MAX_DIMENSION = 2048;
const INITIAL_DRAWING_RENDER_PADDING = 24;

type LegacyMtdadaDrawingSnapshot = Omit<MtdadaDrawingSnapshot, "version" | "engine"> & { version: 1 };

function drawingKey(projectId: string, drawingId: string) {
    return `${getActiveUserScope()}:${projectId}:${drawingId}`;
}

export async function loadMtdadaDrawing(projectId: string, drawingId: string, options: { hydrateImages?: boolean } = {}) {
    if (!projectId || !drawingId) return null;
    const session = captureUserSession();
    const saved = await drawingStore.getItem<MtdadaDrawingSnapshot | LegacyMtdadaDrawingSnapshot>(drawingKey(projectId, drawingId));
    const normalized = normalizeMtdadaDrawingSnapshot(saved || (await importedDrawing(projectId, drawingId)));
    assertCurrentUserSession(session);
    if (normalized?.engine !== "excalidraw" || options.hydrateImages === false || !normalized.snapshot || typeof normalized.snapshot !== "object") return normalized;
    const snapshot = normalized.snapshot as Record<string, unknown>;
    if (!snapshot.files || typeof snapshot.files !== "object") return normalized;
    const files: Record<string, unknown> = {};
    for (const [id, value] of Object.entries(snapshot.files)) {
        if (!value || typeof value !== "object") {
            files[id] = value;
            continue;
        }
        const file = value as Record<string, unknown>;
        if (typeof file.dataURL !== "string" || file.dataURL.startsWith("data:")) {
            files[id] = file;
            continue;
        }
        const resourceId = file.dataURL.match(/\/resources\/([\w-]+)\/file/)?.[1];
        const dataURL = await imageToDataUrl({ url: file.dataURL, storageKey: resourceId ? `resource:${resourceId}` : undefined });
        assertCurrentUserSession(session);
        files[id] = { ...file, dataURL };
    }
    return { ...normalized, snapshot: { ...snapshot, files } };
}

async function importedDrawing(projectId: string, drawingId: string) {
    const { useMtdadaStore } = await import("@/stores/mtdada/use-mtdada-store");
    return (
        useMtdadaStore
            .getState()
            .openProject(projectId)
            ?.nodes.find((node) => node.metadata?.drawingId === drawingId)?.metadata?.drawingDocument || null
    );
}

export async function saveMtdadaDrawing(projectId: string, drawingId: string, engine: MtdadaDrawingEngine, snapshot: unknown, previous?: MtdadaDrawingSnapshot | null, preview?: Blob | null, render?: MtdadaDrawingRenderDraft | null) {
    const summary = summarizeMtdadaDrawing(engine, snapshot);
    const revision = (previous?.revision || 0) + 1;
    const updatedAt = new Date().toISOString();
    const next: MtdadaDrawingSnapshot = {
        version: 2,
        engine,
        snapshot,
        revision,
        updatedAt,
        shapeCount: summary.shapeCount,
        pageCount: Math.min(summary.pageCount, 1),
    };
    await drawingStore.setItem(drawingKey(projectId, drawingId), next);
    if (preview) await drawingPreviewStore.setItem(drawingKey(projectId, drawingId), preview);
    else if (preview === null) await drawingPreviewStore.removeItem(drawingKey(projectId, drawingId));
    if (render) {
        await drawingRenderStore.setItem<MtdadaDrawingRender>(drawingKey(projectId, drawingId), {
            ...render,
            version: 1,
            revision,
            updatedAt,
        });
    } else if (render === null) await drawingRenderStore.removeItem(drawingKey(projectId, drawingId));
    return next;
}

export async function createMtdadaDrawingFromImage(projectId: string, drawingId: string, engine: MtdadaDrawingEngine, image: { url: string; storageKey?: string; name: string; mimeType?: string }) {
    const dataUrl = await imageToDataUrl({ url: image.url, storageKey: image.storageKey, name: image.name, mimeType: image.mimeType });
    if (!dataUrl?.startsWith("data:image/")) throw new Error("无法读取来源图片");

    const { width, height, mimeType } = await readImageMeta(dataUrl);
    const source = { dataUrl, width, height, mimeType: mimeType || image.mimeType || "image/png", name: image.name || "来源图片" };
    const document =
        engine === "excalidraw" ? (await import("@/lib/mtdada/mtdada-drawing-excalidraw-document")).createExcalidrawDrawingFromImage(source) : await (await import("@/lib/mtdada/mtdada-drawing-tldraw-document")).createTldrawDrawingFromImage(source);

    // 来源图必须进入绘图快照本身，不能继续依赖可能被替换或清理的原节点 URL。
    try {
        const render = await createInitialDrawingRender(dataUrl, width, height, document.pageId);
        return await saveMtdadaDrawing(projectId, drawingId, engine, document.snapshot, null, render.blob, render);
    } catch (error) {
        await removeMtdadaDrawing(projectId, drawingId).catch((cleanupError) => console.warn("清理失败的绘图初始化数据失败", cleanupError));
        throw error;
    }
}

export async function loadMtdadaDrawingPreview(projectId: string, drawingId: string) {
    if (!projectId || !drawingId) return null;
    const preview = await drawingPreviewStore.getItem<Blob>(drawingKey(projectId, drawingId));
    if (preview) return preview;
    const document = await importedDrawing(projectId, drawingId);
    if (!document?.previewStorageKey) return null;
    const { getImageBlob } = await import("@/services/image-storage");
    return getImageBlob(document.previewStorageKey);
}

export async function loadMtdadaDrawingRender(projectId: string, drawingId: string) {
    if (!projectId || !drawingId) return null;
    const saved = await drawingRenderStore.getItem<MtdadaDrawingRender>(drawingKey(projectId, drawingId));
    if (saved) return saved;
    const document = await importedDrawing(projectId, drawingId);
    if (!document?.generationRender) return null;
    const { getImageBlob } = await import("@/services/image-storage");
    const blob = await getImageBlob(document.generationRender.storageKey);
    return blob ? { ...document.generationRender, blob, version: 1 as const, revision: document.revision, updatedAt: document.updatedAt } : null;
}

export async function saveMtdadaDrawingRenderPublication(projectId: string, drawingId: string, revision: number, publication: Pick<MtdadaDrawingRenderDraft, "storageKey" | "url">) {
    const key = drawingKey(projectId, drawingId);
    const render = await drawingRenderStore.getItem<MtdadaDrawingRender>(key);
    if (!render || render.revision !== revision) return false;
    await drawingRenderStore.setItem(key, { ...render, ...publication });
    return true;
}

export async function removeMtdadaDrawing(projectId: string, drawingId: string) {
    if (!projectId || !drawingId) return;
    await Promise.all([drawingStore.removeItem(drawingKey(projectId, drawingId)), drawingPreviewStore.removeItem(drawingKey(projectId, drawingId)), drawingRenderStore.removeItem(drawingKey(projectId, drawingId))]);
}

export async function cloneMtdadaDrawing(projectId: string, sourceDrawingId: string, targetDrawingId: string) {
    const [source, preview, render] = await Promise.all([loadMtdadaDrawing(projectId, sourceDrawingId), loadMtdadaDrawingPreview(projectId, sourceDrawingId), loadMtdadaDrawingRender(projectId, sourceDrawingId)]);
    if (!source) return null;
    const renderDraft = render
        ? ({
              blob: render.blob,
              pageId: render.pageId,
              width: render.width,
              height: render.height,
              mimeType: render.mimeType,
              background: render.background,
              storageKey: render.storageKey,
              url: render.url,
          } satisfies MtdadaDrawingRenderDraft)
        : undefined;
    return saveMtdadaDrawing(projectId, targetDrawingId, source.engine, source.snapshot, null, preview || undefined, renderDraft);
}

export function summarizeMtdadaDrawing(engine: MtdadaDrawingEngine, snapshot: unknown) {
    if (engine === "excalidraw") {
        const root = snapshot && typeof snapshot === "object" ? (snapshot as Record<string, unknown>) : {};
        const elements = Array.isArray(root.elements) ? root.elements : [];
        return { shapeCount: elements.filter((element) => Boolean(element) && typeof element === "object" && !(element as { isDeleted?: boolean }).isDeleted).length, pageCount: 1 };
    }
    const root = snapshot && typeof snapshot === "object" ? (snapshot as Record<string, unknown>) : {};
    const document = root.document && typeof root.document === "object" ? (root.document as Record<string, unknown>) : root;
    const pages = pagesFromSnapshot(document);
    const store = document.store;
    const shapeCount = countRecords(document.shapes, "shape:") || countRecords(store, "shape:");
    const pageCount = pages || countRecords(store, "page:");
    return { shapeCount, pageCount: Math.max(pageCount, 1) };
}

function normalizeMtdadaDrawingSnapshot(saved: MtdadaDrawingSnapshot | LegacyMtdadaDrawingSnapshot | null) {
    if (!saved) return null;
    if (saved.version === 1) return { ...saved, version: 2, engine: "tldraw" } satisfies MtdadaDrawingSnapshot;
    if (saved.version === 2 && (saved.engine === "tldraw" || saved.engine === "excalidraw")) return saved;
    throw new Error("绘图文档版本或引擎无效");
}

function pagesFromSnapshot(document: Record<string, unknown>) {
    const pages = document.pages;
    return pages && typeof pages === "object" && !Array.isArray(pages) ? Object.keys(pages).length : 0;
}

function countRecords(value: unknown, prefix: string) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
    return Object.keys(value).filter((key) => key.startsWith(prefix)).length;
}

async function createInitialDrawingRender(dataUrl: string, width: number, height: number, pageId: string): Promise<MtdadaDrawingRenderDraft> {
    const source = await loadDrawingImage(dataUrl);
    const paddedWidth = width + INITIAL_DRAWING_RENDER_PADDING * 2;
    const paddedHeight = height + INITIAL_DRAWING_RENDER_PADDING * 2;
    const scale = Math.min(1, INITIAL_DRAWING_RENDER_MAX_DIMENSION / Math.max(paddedWidth, paddedHeight));
    const mtdada = document.createElement("canvas");
    mtdada.width = Math.max(1, Math.round(paddedWidth * scale));
    mtdada.height = Math.max(1, Math.round(paddedHeight * scale));
    const context = mtdada.getContext("2d");
    if (!context) throw new Error("浏览器无法创建绘图预览");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, mtdada.width, mtdada.height);
    context.drawImage(source, Math.round(INITIAL_DRAWING_RENDER_PADDING * scale), Math.round(INITIAL_DRAWING_RENDER_PADDING * scale), Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const blob = await mtdadaToPngBlob(mtdada);
    return {
        blob,
        pageId,
        width: mtdada.width,
        height: mtdada.height,
        mimeType: "image/png",
        background: "white",
    };
}

function loadDrawingImage(dataUrl: string) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("来源图片无法载入绘图"));
        image.src = dataUrl;
    });
}

function mtdadaToPngBlob(mtdada: HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) => {
        mtdada.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("无法生成绘图预览"))), "image/png");
    });
}
