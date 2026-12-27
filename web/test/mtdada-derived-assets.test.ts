import { expect, test } from "bun:test";
import { mtdadaNodeToAsset, findMtdadaNodeAsset, requiresMaterializedMtdadaAsset } from "@/lib/mtdada/mtdada-node-asset";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import type { Asset } from "@/stores/use-asset-store";

const original: MtdadaNodeData = {
    id: "layer",
    type: MtdadaNodeType.Image,
    title: "前景",
    position: { x: 0, y: 0 },
    width: 400,
    height: 300,
    metadata: { taskId: "generation", content: "/original.png", storageKey: "resource:original", layerExtraction: { sourceNodeId: "source", groupId: "group", index: 1, phase: "complete" } },
};

test("原生生成图层仍须复用服务端素材，不能因缓存缺失重复登记", () => {
    expect(requiresMaterializedMtdadaAsset(original)).toBe(true);
    expect(requiresMaterializedMtdadaAsset({ ...original, metadata: { ...original.metadata, layerExtraction: { ...original.metadata!.layerExtraction!, sourceResultStorageKey: "resource:original" } } })).toBe(true);
});

test("归一化或修补后的新资源可独立保存且拒绝沿用原任务素材", () => {
    const derived = { ...original, metadata: { ...original.metadata, storageKey: "resource:normalized", layerExtraction: { ...original.metadata!.layerExtraction!, sourceResultStorageKey: "resource:original" } } };
    const asset = { ...mtdadaNodeToAsset(original, { mtdadaId: "mtdada", source: "mtdada-generation" }), id: "original-asset", createdAt: "", updatedAt: "" } as Asset;
    expect(requiresMaterializedMtdadaAsset(derived)).toBe(false);
    expect(findMtdadaNodeAsset([asset], original, "mtdada")?.id).toBe("original-asset");
    expect(findMtdadaNodeAsset([asset], derived, "mtdada")).toBeUndefined();
});

test("本地图层合成和手工上传可登记各自资源", () => {
    const composite = { ...original, metadata: { ...original.metadata, storageKey: "resource:composite", imageLayerGroup: { width: 400, height: 300, layers: [], compositeStatus: "ready" as const } } };
    expect(requiresMaterializedMtdadaAsset(composite)).toBe(false);
    expect(requiresMaterializedMtdadaAsset({ ...original, metadata: { content: "/upload.png", storageKey: "resource:upload" } })).toBe(false);
});
