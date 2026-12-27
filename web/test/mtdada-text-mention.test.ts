import { expect, test } from "bun:test";
import { mtdadaReferenceCycleNodeIds, connectMtdadaResourceMention, getDisallowedMtdadaReferenceTypes, isMtdadaReferenceTypeAllowed } from "@/lib/mtdada/mtdada-resource-mention";
import { buildNodeGenerationContext } from "@/components/mtdada/mtdada-node-generation";
import { mtdadaResourceMentionToken } from "@/lib/mtdada/mtdada-resource-references";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

const nodes: MtdadaNodeData[] = [
    { id: "text", type: MtdadaNodeType.Text, title: "镜头正文", position: { x: 0, y: 0 }, width: 300, height: 200, metadata: { content: "清晨，人物推开木门" } },
    { id: "video", type: MtdadaNodeType.Video, title: "镜头1", position: { x: 500, y: 0 }, width: 300, height: 200 },
];

test("selecting an unconnected text mention connects and expands its content for video generation", () => {
    const linked = connectMtdadaResourceMention(nodes, [], "video", "text", "edge");
    expect(linked.connections).toEqual([{ id: "edge", fromNodeId: "text", toNodeId: "video" }]);
    expect(linked.reference.active).toBe(true);
    const prompt = `${mtdadaResourceMentionToken(linked.reference)} 缓慢运镜`;
    const context = buildNodeGenerationContext("video", linked.nodes, linked.connections, prompt, []);
    expect(context.prompt).toContain("清晨，人物推开木门");
    expect(context.prompt).toContain("缓慢运镜");
    expect(connectMtdadaResourceMention(linked.nodes, linked.connections, "video", "text", "duplicate").connections).toHaveLength(1);
});

test("text mentions follow a connected Config and reject cycles, self references and locked targets", () => {
    const config: MtdadaNodeData = { ...nodes[1], id: "config", type: MtdadaNodeType.Config };
    const other: MtdadaNodeData = { ...nodes[0], id: "other" };
    const linked = connectMtdadaResourceMention(
        [...nodes, config, other],
        [
            { id: "config-edge", fromNodeId: "video", toNodeId: "config" },
            { id: "existing", fromNodeId: "other", toNodeId: "config" },
        ],
        "video",
        "text",
        "edge",
    );
    expect(linked.connections[2].toNodeId).toBe("config");
    expect(linked.reference.label).toBe("文本2");
    expect(linked.reference.nodeId).toBe("text");
    expect(() => connectMtdadaResourceMention(nodes, [{ id: "reverse", fromNodeId: "video", toNodeId: "text" }], "video", "text", "edge")).toThrow("循环");
    expect(() => connectMtdadaResourceMention(nodes, [], "text", "text", "edge")).toThrow();
    expect(() =>
        connectMtdadaResourceMention(
            nodes.map((node) => (node.id === "video" ? { ...node, metadata: { locked: true } } : node)),
            [],
            "video",
            "text",
            "edge",
        ),
    ).toThrow();
});

test("appending a text reference preserves existing mention numbering with an empty Config", () => {
    const other: MtdadaNodeData = { ...nodes[0], id: "other", metadata: { content: "原有文本" } };
    const config: MtdadaNodeData = { ...nodes[1], id: "config", type: MtdadaNodeType.Config };
    const linked = connectMtdadaResourceMention(
        [...nodes, other, config],
        [
            { id: "old", fromNodeId: "other", toNodeId: "video" },
            { id: "config", fromNodeId: "video", toNodeId: "config" },
        ],
        "video",
        "text",
        "new",
    );
    expect(linked.connections[2].toNodeId).toBe("video");
    expect(linked.reference.label).toBe("文本2");
    const context = buildNodeGenerationContext("video", linked.nodes, linked.connections, "@文本1 @文本2", []);
    expect(context.prompt).toContain("原有文本");
    expect(context.prompt).toContain("清晨，人物推开木门");
});

for (const type of [MtdadaNodeType.Image, MtdadaNodeType.Video]) {
    test(`selecting an unconnected ${type} creates an active media input`, () => {
        const source: MtdadaNodeData = { ...nodes[0], id: "media", type, metadata: { content: "https://example.com/media", storageKey: "resource:media" } };
        const linked = connectMtdadaResourceMention([...nodes, source], [], "video", source.id, "media-edge");
        expect(linked.connections).toEqual([{ id: "media-edge", fromNodeId: "media", toNodeId: "video" }]);
        expect(linked.reference.active).toBe(true);
        expect(linked.reference.kind).toBe(type === MtdadaNodeType.Image ? "image" : "video");
        const context = buildNodeGenerationContext("video", linked.nodes, linked.connections, mtdadaResourceMentionToken(linked.reference), []);
        expect(type === MtdadaNodeType.Image ? context.referenceImages : context.referenceVideos).toHaveLength(1);
        expect(connectMtdadaResourceMention(linked.nodes, linked.connections, "video", "media", "duplicate").connections).toHaveLength(1);
    });
}

test("mtdada and asset reference menus share the generation node type restrictions", () => {
    const types = [MtdadaNodeType.Text, MtdadaNodeType.Image, MtdadaNodeType.Video, MtdadaNodeType.Audio] as const;
    const allowedTypes = (type: MtdadaNodeType) => types.filter((source) => isMtdadaReferenceTypeAllowed(getDisallowedMtdadaReferenceTypes(type), source));
    expect(allowedTypes(MtdadaNodeType.Text)).toEqual(types);
    expect(allowedTypes(MtdadaNodeType.Video)).toEqual(types);
    expect(allowedTypes(MtdadaNodeType.Image)).toEqual([MtdadaNodeType.Text, MtdadaNodeType.Image]);
    expect(allowedTypes(MtdadaNodeType.Audio)).toEqual([MtdadaNodeType.Text, MtdadaNodeType.Audio]);
    expect(isMtdadaReferenceTypeAllowed(getDisallowedMtdadaReferenceTypes(MtdadaNodeType.Audio), "character")).toBe(true);

    const image = { ...nodes[1], id: "image", type: MtdadaNodeType.Image };
    const video = { ...nodes[1], metadata: { storageKey: "resource:video" } };
    expect(() => connectMtdadaResourceMention([image, video], [], image.id, video.id, "invalid")).toThrow("当前节点类型不支持");
});

test("mtdada picker excludes direct and transitive cycle candidates", () => {
    const edges = [
        { id: "one", fromNodeId: "target", toNodeId: "child" },
        { id: "two", fromNodeId: "child", toNodeId: "grandchild" },
        { id: "three", fromNodeId: "already-linked", toNodeId: "target" },
        { id: "four", fromNodeId: "grandchild", toNodeId: "child" },
    ];
    expect(mtdadaReferenceCycleNodeIds(edges, "target")).toEqual(new Set(["target", "child", "grandchild"]));
});
