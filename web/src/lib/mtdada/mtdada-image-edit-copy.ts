import { nanoid } from "nanoid";
import { isolateCopiedNodeMetadata, nextCopiedNodeTitle } from "./mtdada-node-copy";
import { findAvailableGenerationGroupPosition } from "./mtdada-generation-layout";
import { canRotateMtdadaImage } from "./mtdada-image-rotation";
import type { MtdadaConnection, MtdadaNodeData } from "@/types/mtdada";

/** A durable edit starts from the visible resource and has no generation/task ownership. */
export function createMtdadaImageEditCopy(source: MtdadaNodeData, nodes: MtdadaNodeData[]) {
    if (!canRotateMtdadaImage(source)) return undefined;
    const id = `image-${nanoid()}`;
    const metadata = isolateCopiedNodeMetadata(source, new Map([[source.id, id]]));
    delete metadata.imageRotation;
    delete metadata.locked;
    metadata.imageEditSourceNodeId = source.id;
    const side = Math.max(source.width, source.height);
    const area = findAvailableGenerationGroupPosition(nodes, { x: source.position.x + source.width + 96, y: source.position.y }, { width: side, height: side });
    const node: MtdadaNodeData = {
        ...source,
        id,
        metadata,
        title: nextCopiedNodeTitle(
            source.title,
            nodes.map((node) => node.title),
        ),
        position: { x: area.x + (side - source.width) / 2, y: area.y + (side - source.height) / 2 },
    };
    const connection: MtdadaConnection = { id: nanoid(), fromNodeId: source.id, toNodeId: id };
    return { node, connection };
}
