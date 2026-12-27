import type { MtdadaNodeData, Position } from "@/types/mtdada";

export type MtdadaConnectionApproach = { nodeId: string; point: Position } | null;

/** Latch React activation; the active shell tracks subsequent pointer frames directly. */
export function latchMtdadaConnectionApproach(previous: MtdadaConnectionApproach, nodeId: string | null, point: Position): MtdadaConnectionApproach {
    if (!nodeId) return null;
    return previous?.nodeId === nodeId ? previous : { nodeId, point: { ...point } };
}

/** Mtdada-space coordinates keep the approach direction stable at every zoom level. */
export function mtdadaConnectionTilt(node: Pick<MtdadaNodeData, "position" | "width" | "height">, point?: Position) {
    if (!point || node.width <= 0 || node.height <= 0) return undefined;
    const x = Math.max(0, Math.min(1, (point.x - node.position.x) / node.width));
    const y = Math.max(0, Math.min(1, (point.y - node.position.y) / node.height));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    return { rotateX: (0.5 - y) * 16, rotateY: (x - 0.5) * 16, glareX: `${x * 100}%`, glareY: `${y * 100}%` };
}
