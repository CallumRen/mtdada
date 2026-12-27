import { getDataUrlByteSize } from "@/lib/image-utils";
import { mtdadaNodeVideoPreviewUrl } from "@/lib/mtdada/mtdada-media-preview";
import type { Asset, AssetCategory, NewAsset } from "@/stores/use-asset-store";
import { MtdadaNodeType, type MtdadaNodeData, type MtdadaNodeTypeId } from "@/types/mtdada";

export type MtdadaAssetSource = "mtdada-generation" | "mtdada-upload" | "mtdada-manual";

type MtdadaNodeAssetOptions = {
    mtdadaId: string;
    source: MtdadaAssetSource;
    taskId?: string;
};

export function mtdadaNodeToAsset(node: MtdadaNodeData, options: MtdadaNodeAssetOptions): NewAsset | null {
    const content = node.metadata?.content?.trim() || "";
    const storageKey = node.metadata?.storageKey?.trim() || undefined;
    const isMedia = node.type === MtdadaNodeType.Image || node.type === MtdadaNodeType.Video || node.type === MtdadaNodeType.Audio;

    // 文本素材必须直接携带正文；媒体则允许只有持久 storageKey。后者常见于页面重载后：
    // blob/object URL 已失效，但资源定位符仍可从后端重新换取可访问地址，不能因此丢掉素材记录。
    if (node.type === MtdadaNodeType.Text && !content) return null;
    if (isMedia && !content && !storageKey) return null;
    if (!isMedia && node.type !== MtdadaNodeType.Text) return null;
    const preferNodeTitle = node.metadata?.manualTitle || node.metadata?.originalFileName;
    const title = (preferNodeTitle ? node.title || node.metadata?.originalFileName : node.metadata?.prompt?.slice(0, 24)) || node.title || mtdadaAssetFallbackTitle(node.type);
    const metadata = {
        source: options.source,
        mtdadaId: options.mtdadaId,
        nodeId: node.id,
        taskId: options.taskId || node.metadata?.taskId,
        prompt: node.metadata?.prompt,
        originalFileName: node.metadata?.originalFileName,
        resourceKey: storageKey,
    };
    const base = {
        title,
        coverUrl: node.type === MtdadaNodeType.Image ? content : node.type === MtdadaNodeType.Video ? mtdadaNodeVideoPreviewUrl(node) : "",
        tags: node.metadata?.assetTags || [],
        category: mtdadaNodeAssetCategory(node),
        status: "confirmed" as const,
        source: "Mtdada",
        metadata,
    };

    if (node.type === MtdadaNodeType.Text) {
        return { ...base, kind: "text", data: { content } };
    }
    if (node.type === MtdadaNodeType.Image) {
        const dataUrl = storageKey ? "" : content;
        return {
            ...base,
            kind: "image",
            data: {
                dataUrl,
                storageKey,
                width: node.metadata?.naturalWidth || node.width,
                height: node.metadata?.naturalHeight || node.height,
                bytes: node.metadata?.bytes || getDataUrlByteSize(dataUrl),
                mimeType: node.metadata?.mimeType || "image/png",
            },
        };
    }
    if (node.type === MtdadaNodeType.Video) {
        return {
            ...base,
            kind: "video",
            data: {
                url: content,
                storageKey,
                width: node.metadata?.naturalWidth || node.width,
                height: node.metadata?.naturalHeight || node.height,
                durationMs: node.metadata?.durationMs,
                hasAudio: node.metadata?.hasAudio,
                bytes: node.metadata?.bytes || 0,
                mimeType: node.metadata?.mimeType || "video/mp4",
            },
        };
    }
    if (node.type === MtdadaNodeType.Audio) {
        return {
            ...base,
            kind: "audio",
            data: {
                url: content,
                storageKey,
                durationMs: node.metadata?.durationMs,
                bytes: node.metadata?.bytes || 0,
                mimeType: node.metadata?.mimeType || "audio/mpeg",
            },
        };
    }
    return null;
}

export function requiresMaterializedMtdadaAsset(node: MtdadaNodeData, taskId?: string) {
    const metadata = node.metadata;
    if (!(taskId || metadata?.taskId) || !metadata?.storageKey?.startsWith("resource:")) return false;
    // 图层组合成与情绪局部融合保存的是浏览器加工后的文件，不是模型原始输出。
    if (metadata.imageLayerGroup || metadata.emotionEdit?.editRegion) return false;
    const sourceKey = metadata.layerExtraction?.sourceResultStorageKey;
    return !sourceKey || sourceKey === metadata.storageKey;
}

export function findMtdadaNodeAsset(assets: Asset[], node: MtdadaNodeData, mtdadaId: string, taskId?: string) {
    const explicitId = node.metadata?.assetId;
    if (explicitId) {
        const explicit = assets.find((asset) => asset.id === explicitId);
        if (explicit && sameAssetResource(explicit, node)) return explicit;
    }
    const generationTaskId = taskId || node.metadata?.taskId;
    return assets.find((asset) => {
        if (generationTaskId && asset.metadata?.taskId === generationTaskId && asset.metadata?.nodeId === node.id) return sameAssetResource(asset, node);
        if (asset.metadata?.nodeId !== node.id) return false;
        const sourceMtdadaId = asset.metadata?.mtdadaId;
        if (sourceMtdadaId !== mtdadaId && (sourceMtdadaId || asset.metadata?.source !== "mtdada-generation")) return false;
        const nodeResourceKey = node.metadata?.storageKey;
        const assetResourceKey = typeof asset.metadata?.resourceKey === "string" ? asset.metadata.resourceKey : assetStorageKey(asset);
        return !nodeResourceKey || !assetResourceKey || nodeResourceKey === assetResourceKey;
    });
}

function sameAssetResource(asset: Asset, node: MtdadaNodeData) {
    const nodeResourceKey = node.metadata?.storageKey;
    const assetResourceKey = typeof asset.metadata?.resourceKey === "string" ? asset.metadata.resourceKey : assetStorageKey(asset);
    return !nodeResourceKey || !assetResourceKey || nodeResourceKey === assetResourceKey;
}

function assetStorageKey(asset: Asset) {
    if (asset.kind === "text" || asset.kind === "entity") return undefined;
    return asset.data.storageKey;
}

export function declaredMtdadaNodeAssetCategory(node: MtdadaNodeData): AssetCategory | undefined {
    if (node.metadata?.assetCategory) return node.metadata.assetCategory;
    if (node.metadata?.workflowKind === "character") return "character";
    if (node.metadata?.workflowKind === "scene") return "environment";
    if (node.metadata?.workflowKind === "styleboard") return "material";
    return undefined;
}

export function mtdadaNodeAssetCategory(node: MtdadaNodeData): AssetCategory {
    const declared = declaredMtdadaNodeAssetCategory(node);
    if (declared) return declared;
    if (node.type === MtdadaNodeType.Image || node.type === MtdadaNodeType.Video || node.type === MtdadaNodeType.Audio) return "material";
    return "other";
}

function mtdadaAssetFallbackTitle(type: MtdadaNodeTypeId) {
    if (type === MtdadaNodeType.Image) return "画布图片";
    if (type === MtdadaNodeType.Video) return "画布视频";
    if (type === MtdadaNodeType.Audio) return "画布音频";
    return "画布文本";
}
