import { buildNodeGenerationContext, type NodeGenerationContext } from "@/components/mtdada/mtdada-node-generation";
import { mtdadaGenerationInputPrompt } from "@/lib/mtdada/mtdada-generation-input-prompt";
import { nodeGenerationPrompt } from "@/lib/mtdada/generation-contract";
import type { Asset } from "@/stores/use-asset-store";
import type { MtdadaBatchInputSnapshot, MtdadaConnection, MtdadaNodeData } from "@/types/mtdada";

/** Snapshot locators and compiled text, never the entire mtdada or decoded image bytes. */
export function createMtdadaBatchInputSnapshot(node: MtdadaNodeData, nodes: MtdadaNodeData[], connections: MtdadaConnection[], assets: Asset[]): MtdadaBatchInputSnapshot {
    const prompt = nodeGenerationPrompt(node).trim();
    const context = buildNodeGenerationContext(node.id, nodes, connections, mtdadaGenerationInputPrompt(node, "image", prompt), assets);
    const referenceImages = context.referenceImages.map((image) => {
        if (!image.storageKey && /^(data:|blob:)/i.test(image.dataUrl || image.url || "")) {
            throw new Error(`参考图「${image.name}」尚未保存为资源，请完成保存后重新提交批量任务`);
        }
        const source = nodes.find((candidate) => candidate.id === image.id);
        const dimensions = { width: image.width || source?.metadata?.naturalWidth, height: image.height || source?.metadata?.naturalHeight };
        return image.storageKey ? { ...image, ...dimensions, dataUrl: "", url: undefined } : { ...image, ...dimensions };
    });
    return { version: 1, prompt, context: structuredClone({ ...context, referenceImages }) };
}

/** Each attempt owns a fresh context, so hydration cannot mutate the persisted snapshot. */
export function resolveMtdadaBatchInputContext(snapshot: MtdadaBatchInputSnapshot | undefined, buildCurrentContext: () => NodeGenerationContext): NodeGenerationContext {
    return snapshot ? structuredClone(snapshot.context) : buildCurrentContext();
}
