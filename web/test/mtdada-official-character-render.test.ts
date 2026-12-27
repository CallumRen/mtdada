import { expect, test } from "bun:test";
import { mtdadaNodeUsesCustomContent } from "@/components/mtdada/mtdada-node-content";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

test("官方角色引用无需个人素材 ID 也显示角色卡", () => {
    const node: MtdadaNodeData = {
        id: "official-character",
        type: MtdadaNodeType.Text,
        title: "角色",
        position: { x: 0, y: 0 },
        width: 264,
        height: 352,
        metadata: { workflowKind: "character", officialAssetId: "official-1", characterDefinition: { role: "主角" } },
    };
    expect(mtdadaNodeUsesCustomContent(node)).toBe(true);
    expect(mtdadaNodeUsesCustomContent({ ...node, metadata: { workflowKind: "character" } })).toBe(false);
});
