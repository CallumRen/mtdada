import type { MtdadaNodeData } from "@/types/mtdada";

export type MtdadaDrawingEngine = "tldraw" | "excalidraw";

export type MtdadaDrawingEngineSetting = {
    defaultEngine: MtdadaDrawingEngine;
    tldrawLicenseKey?: string;
    configured?: boolean;
    updatedBy?: string;
    createdAt?: string;
    updatedAt?: string;
};

export const DEFAULT_DRAWING_ENGINE: MtdadaDrawingEngine = "excalidraw";

export function drawingEngineForNode(node?: Pick<MtdadaNodeData, "metadata"> | null): MtdadaDrawingEngine {
    // 旧绘图节点没有引擎标记，其快照只能由 tldraw 读取。
    return node?.metadata?.drawingEngine === "excalidraw" ? "excalidraw" : "tldraw";
}

export function resolveTldrawLicenseKey(configuredLicenseKey?: string) {
    return configuredLicenseKey?.trim() || import.meta.env.VITE_TLDRAW_LICENSE_KEY?.trim() || undefined;
}

export function isDrawingEngineAvailable(engine: MtdadaDrawingEngine, configuredLicenseKey?: string) {
    return engine === "excalidraw" || Boolean(resolveTldrawLicenseKey(configuredLicenseKey));
}

export function drawingEngineLabel(engine: MtdadaDrawingEngine) {
    return engine === "excalidraw" ? "Excalidraw" : "tldraw";
}