import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

/** 已有媒体但没有生成配置的图片是输入素材，不提供原地生成入口。 */
export function isMtdadaImageSourceNode(node: MtdadaNodeData | null | undefined): boolean {
    if (node?.type === MtdadaNodeType.Image && node.metadata?.fileUpload) return true;
    return node?.type === MtdadaNodeType.Image
        && Boolean(node.metadata?.content)
        && !node.metadata?.generationType
        && !node.metadata?.taskId
        && !node.metadata?.generationResultPlacement
        && !node.metadata?.copiedFromNodeId
        && !node.metadata?.versionOfNodeId;
}

export function createPortraitTextureNode(source: MtdadaNodeData, id: string): MtdadaNodeData {
    return {
        id,
        type: MtdadaNodeType.Image,
        title: `${source.title || "图片"} · 人物质感`,
        position: { x: source.position.x + source.width + 96, y: source.position.y },
        width: source.width,
        height: source.height,
        metadata: {
            prompt: "@图片1",
            composerContent: "@图片1",
            generationType: "edit",
            portraitTexture: source.metadata?.portraitTexture,
        },
    };
}
export function createNineGridNode(source: MtdadaNodeData, id: string, toolId: number, label: string, type: string, icon: string): MtdadaNodeData {
    return {
        id,
        type: MtdadaNodeType.Image,
        title: `${source.title || "图片"} · ${label}`,
        position: { x: source.position.x + source.width + 96, y: source.position.y },
        width: source.width,
        height: source.height,
        metadata: {
            prompt: `@[node:${source.id}] @[tool:${type}:${toolId}:${encodeURIComponent(label)}:${icon}]`,
            composerContent: `@[node:${source.id}] @[tool:${type}:${toolId}:${encodeURIComponent(label)}:${icon}]`,
            generationType: "edit",
        },
    };
}
