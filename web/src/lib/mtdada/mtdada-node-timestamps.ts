import { MtdadaNodeType, type MtdadaNodeData, type MtdadaNodeMetadata } from "@/types/mtdada";

type MtdadaNodeTimestampFallback = {
    createdAt?: string;
    updatedAt?: string;
};

const HYDRATED_MEDIA_KEYS = new Set<keyof MtdadaNodeMetadata>([
    "content",
    "storageKey",
    "naturalWidth",
    "naturalHeight",
    "bytes",
    "mimeType",
    "durationMs",
    "hasAudio",
    "videoPreview",
    "drawingPreviewUrl",
]);

const MEDIA_NODE_TYPES = new Set<string>([MtdadaNodeType.Image, MtdadaNodeType.Video, MtdadaNodeType.Audio, MtdadaNodeType.Drawing]);

export function mtdadaNodeCreatedAt(node: MtdadaNodeData, fallback?: string) {
    return firstValidDate(node.createdAt, node.metadata?.taskCreatedAt, node.metadata?.folder?.createdAt, fallback);
}

export function mtdadaNodeUpdatedAt(node: MtdadaNodeData, fallback?: string) {
    return firstValidDate(
        node.updatedAt,
        node.metadata?.taskUpdatedAt,
        node.metadata?.drawingUpdatedAt,
        node.metadata?.subtitleUpdatedAt,
        node.metadata?.taskCompletedAt,
        mtdadaNodeCreatedAt(node),
        fallback,
    );
}

export function normalizeMtdadaNodeTimestamps(nodes: MtdadaNodeData[], fallback: MtdadaNodeTimestampFallback = {}) {
    let changed = false;
    const normalized = nodes.map((node) => {
        const createdAt = mtdadaNodeCreatedAt(node, fallback.createdAt || fallback.updatedAt);
        const updatedAt = mtdadaNodeUpdatedAt(node, fallback.updatedAt || createdAt);
        if (createdAt === node.createdAt && updatedAt === node.updatedAt) return node;
        changed = true;
        return { ...node, ...(createdAt ? { createdAt } : {}), ...(updatedAt ? { updatedAt } : {}) };
    });
    return changed ? normalized : nodes;
}

export function stampMtdadaNodeChanges(previousNodes: MtdadaNodeData[], nextNodes: MtdadaNodeData[], now = new Date().toISOString()) {
    if (previousNodes === nextNodes) return previousNodes;
    // Most mtdada edits preserve order and replace one node. Avoid allocating a
    // 50k-entry id map and comparing metadata for every untouched node in that
    // hot path. The map fallback still handles inserts, deletes and reorders.
    const sameOrder = previousNodes.length === nextNodes.length && previousNodes.every((node, index) => node.id === nextNodes[index]?.id);
    const previousById = sameOrder ? null : new Map(previousNodes.map((node) => [node.id, node]));
    let changed = false;
    const stamped = nextNodes.map((node, index) => {
        const previous = sameOrder ? previousNodes[index] : previousById?.get(node.id);
        if (previous === node) return node;
        const createdAt = mtdadaNodeCreatedAt(node, mtdadaNodeCreatedAt(previous || node, now)) || now;
        const meaningfulChange = previous ? mtdadaNodeMeaningfullyChanged(previous, node) : false;
        const updatedAt = previous
            ? meaningfulChange
                ? now
                : mtdadaNodeUpdatedAt(node, mtdadaNodeUpdatedAt(previous, createdAt)) || createdAt
            : mtdadaNodeUpdatedAt(node, createdAt) || createdAt;
        if (node.createdAt === createdAt && node.updatedAt === updatedAt) return node;
        changed = true;
        return { ...node, createdAt, updatedAt };
    });
    return changed ? stamped : nextNodes;
}

/**
 * Update one node without routing through the generic full-array timestamp
 * reconciliation. This is used by media metadata callbacks, which can fire
 * in bursts while a large mtdada is first becoming visible.
 */
export function updateMtdadaNode(nodes: MtdadaNodeData[], nodeId: string, update: (node: MtdadaNodeData) => MtdadaNodeData, now = new Date().toISOString()) {
    return updateMtdadaNodes(nodes, new Map([[nodeId, update]]), now);
}

export function updateMtdadaNodes(nodes: MtdadaNodeData[], updates: ReadonlyMap<string, (node: MtdadaNodeData) => MtdadaNodeData>, now = new Date().toISOString()) {
    if (!updates.size) return nodes;
    let changed = false;
    const next = nodes.map((current) => {
        const update = updates.get(current.id);
        if (!update) return current;
        const updated = update(current);
        if (updated === current) return current;
        changed = true;
        const createdAt = mtdadaNodeCreatedAt(updated, mtdadaNodeCreatedAt(current, now)) || now;
        const updatedAt = mtdadaNodeMeaningfullyChanged(current, updated)
            ? now
            : mtdadaNodeUpdatedAt(updated, mtdadaNodeUpdatedAt(current, createdAt)) || createdAt;
        return updated.createdAt === createdAt && updated.updatedAt === updatedAt ? updated : { ...updated, createdAt, updatedAt };
    });
    return changed ? next : nodes;
}

function mtdadaNodeMeaningfullyChanged(previous: MtdadaNodeData, next: MtdadaNodeData) {
    if (
        previous.type !== next.type
        || previous.title !== next.title
        || previous.parentId !== next.parentId
        || previous.width !== next.width
        || previous.height !== next.height
        || previous.position.x !== next.position.x
        || previous.position.y !== next.position.y
    ) return true;
    if (previous.metadata === next.metadata) return false;

    const previousMetadata = previous.metadata || {};
    const nextMetadata = next.metadata || {};
    const keys = new Set([...Object.keys(previousMetadata), ...Object.keys(nextMetadata)] as Array<keyof MtdadaNodeMetadata>);
    for (const key of keys) {
        if (MEDIA_NODE_TYPES.has(next.type) && HYDRATED_MEDIA_KEYS.has(key)) continue;
        if (!serializableValuesEqual(previousMetadata[key], nextMetadata[key])) return true;
    }
    return false;
}

function serializableValuesEqual(left: unknown, right: unknown) {
    if (Object.is(left, right)) return true;
    if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
    try {
        return JSON.stringify(left) === JSON.stringify(right);
    } catch {
        return false;
    }
}

function firstValidDate(...values: Array<string | undefined>) {
    return values.find((value) => value && Number.isFinite(Date.parse(value)));
}
