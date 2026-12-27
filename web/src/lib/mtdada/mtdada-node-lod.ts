import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

export type MtdadaNodeRenderLOD = "shell" | "preview" | "full";
export const MTDADA_THUMBNAIL_WIDTH = 128;
export const MTDADA_BATCH_PREVIEW_LIMIT = 2;

// Hysteresis prevents mounting/unmounting editors around the overview boundary.
export function mtdadaOverviewMode(scale: number, previous: boolean) {
    return previous ? scale < 0.27 : scale < 0.23;
}

// 小图的屏幕宽度容不下标题与尺寸。保留原图片，交互时再挂载控件。
export function compactMtdadaImage(node: MtdadaNodeData, scale: number) {
    if (node.type !== MtdadaNodeType.Image || node.width * scale >= MTDADA_THUMBNAIL_WIDTH) return false;
    const meta = node.metadata;
    if (!meta?.content && !meta?.storageKey) return false;
    if (meta.isBatchRoot || meta.imageLayer || meta.imageLayerGroup || meta.fileUpload) return false;
    return meta.status !== "loading" && meta.status !== "error";
}

export function resolveMtdadaNodeLOD(overview: boolean, inView: boolean, inEntry: boolean, editing: boolean): MtdadaNodeRenderLOD {
    if (editing) return "full";
    if (inView) return overview ? "preview" : "full";
    return inEntry ? "preview" : "shell";
}
