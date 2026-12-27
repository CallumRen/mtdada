import { mtdadaNodeBounds, type MtdadaSpatialBounds, type MtdadaSpatialIndex } from "@/lib/mtdada/mtdada-spatial-index";
import type { MtdadaNodeData } from "@/types/mtdada";

export const intersectsMtdadaBounds = (a: MtdadaSpatialBounds, b: MtdadaSpatialBounds) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;

/** 预算只能裁减屏外预加载，不能裁掉屏内节点或正在交互的节点。 */
export function selectMtdadaVisibleNodes({
    index, nodeById, view, enter, retain, hiddenIds, retainedIds, forcedIds, budget,
}: {
    index: MtdadaSpatialIndex<string>;
    nodeById: ReadonlyMap<string, MtdadaNodeData>;
    view: MtdadaSpatialBounds;
    enter: MtdadaSpatialBounds;
    retain: MtdadaSpatialBounds;
    hiddenIds: ReadonlySet<string>;
    retainedIds: ReadonlySet<string>;
    forcedIds: ReadonlySet<string>;
    budget: number;
}) {
    // 先做语义过滤再预算；折叠子图和屏外缓冲区不能抢占真正可见节点的名额。
    const ids = new Set([...index.query(retain), ...forcedIds]);
    const visible: MtdadaNodeData[] = [];
    const overscan: MtdadaNodeData[] = [];
    for (const id of ids) {
        const node = nodeById.get(id);
        if (!node || hiddenIds.has(id)) continue;
        const bounds = mtdadaNodeBounds(node);
        if (forcedIds.has(id) || intersectsMtdadaBounds(bounds, view)) visible.push(node);
        else if (retainedIds.has(id) || intersectsMtdadaBounds(bounds, enter)) overscan.push(node);
    }
    return [...visible, ...overscan.slice(0, Math.max(0, budget - visible.length))];
}
