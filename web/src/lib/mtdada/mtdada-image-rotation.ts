import { resetGenerationTaskMetadata } from "@/lib/mtdada/mtdada-task-state";
import { batchOutputResultPending } from "@/lib/mtdada/mtdada-batch-references";
import { MtdadaNodeType, type MtdadaNodeData, type MtdadaNodeMetadata } from "@/types/mtdada";

export type ImageQuarterTurns = 0 | 1 | 2 | 3;
export type ImageRotationDirection = -1 | 0 | 1;
export type MtdadaImageRotation = NonNullable<MtdadaNodeMetadata["imageRotation"]>;
export type RotationImage = MtdadaImageRotation["original"];

function sameResource(left: RotationImage | undefined, right: RotationImage) {
    if (!left) return false;
    return left.storageKey && right.storageKey ? left.storageKey === right.storageKey : left.content === right.content;
}

/** Replacing an image starts a new rotation source even if the upload retained unrelated metadata. */
export function currentImageRotation(node: MtdadaNodeData): MtdadaImageRotation | undefined {
    const saved = node.metadata?.imageRotation;
    if (!saved) return undefined;
    const active = saved.quarterTurns === 0 ? saved.original : saved.variants?.[saved.quarterTurns];
    return sameResource(active, { content: node.metadata?.content || "", storageKey: node.metadata?.storageKey, width: 0, height: 0 }) ? saved : undefined;
}

export function canRotateMtdadaImage(node: MtdadaNodeData) {
    return (
        node.type === MtdadaNodeType.Image &&
        Boolean(node.metadata?.content || node.metadata?.storageKey) &&
        !node.metadata?.locked &&
        node.metadata?.status !== "loading" &&
        !node.metadata?.fileUpload &&
        !batchOutputResultPending(node.metadata) &&
        !node.metadata?.imageLayerGroup &&
        !node.metadata?.imageLayer &&
        !node.metadata?.layerExtraction
    );
}

export function nextImageQuarterTurns(current: ImageQuarterTurns, direction: ImageRotationDirection): ImageQuarterTurns {
    return direction === 0 ? 0 : (((current + direction + 4) % 4) as ImageQuarterTurns);
}

export function imageRotationSourceKey(node: MtdadaNodeData) {
    return `${node.metadata?.storageKey || node.metadata?.content || ""}:${currentImageRotation(node)?.quarterTurns || 0}`;
}

/** The new file replaces this node only. Task records and previously generated output nodes remain immutable. */
export function applyMtdadaImageRotation(node: MtdadaNodeData, rotation: MtdadaImageRotation): MtdadaNodeData {
    const image = rotation.quarterTurns === 0 ? rotation.original : rotation.variants?.[rotation.quarterTurns];
    if (!image) throw new Error("旋转后的图片资源缺失");
    const currentTurns = currentImageRotation(node)?.quarterTurns || 0;
    const swapped = (rotation.quarterTurns - currentTurns) % 2 !== 0;
    const width = swapped ? node.height : node.width;
    const height = swapped ? node.width : node.height;
    return {
        ...node,
        width,
        height,
        position: { x: node.position.x + (node.width - width) / 2, y: node.position.y + (node.height - height) / 2 },
        metadata: {
            ...resetGenerationTaskMetadata(node.metadata, "success"),
            content: image.content,
            storageKey: image.storageKey,
            naturalWidth: image.width,
            naturalHeight: image.height,
            bytes: image.bytes,
            mimeType: image.mimeType,
            previewContent: undefined,
            assetId: undefined,
            imageRotation: rotation,
        },
    };
}

/** Include legacy result rows without an input signature in the same undoable edit. */
export function commitMtdadaImageRotation(nodes: MtdadaNodeData[], nodeId: string, expectedSourceKey: string, rotation: MtdadaImageRotation) {
    const source = nodes.find((node) => node.id === nodeId);
    if (!source || !canRotateMtdadaImage(source) || imageRotationSourceKey(source) !== expectedSourceKey) return nodes;
    return nodes.map((node) => {
        if (node.id === nodeId) return applyMtdadaImageRotation(node, rotation);
        const table = node.metadata?.batchTable;
        if (!table) return node;
        const rows = table.rows.map((row) => (row.outputNodeId && row.inputNodeIds.includes(nodeId) && !row.inputChanged ? { ...row, inputChanged: true } : row));
        return rows.some((row, index) => row !== table.rows[index]) ? { ...node, metadata: { ...node.metadata, batchTable: { ...table, rows } } } : node;
    });
}
