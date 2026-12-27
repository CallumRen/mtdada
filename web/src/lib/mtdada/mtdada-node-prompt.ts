import { getNodeResourceKind } from "@/lib/mtdada/node-registry";
import type { MtdadaNodeData, MtdadaNodeMetadata } from "@/types/mtdada";
import { synchronizeGenerationSpec } from "@/lib/mtdada/generation-contract";

export type WriteMtdadaNodePromptOptions = {
    metadata?: MtdadaNodeMetadata;
    clearPromptTemplate?: boolean;
};

/**
 * A generated or authored result is committed once the node registry exposes it
 * as a resource. Text-like resources additionally require persisted content so
 * a draft prompt alone is not mistaken for a submitted result.
 */
export function mtdadaNodeHasCommittedContent(node: MtdadaNodeData) {
    const resourceKind = getNodeResourceKind(node);
    if (resourceKind === "text") return Boolean(node.metadata?.content?.trim());
    return resourceKind !== null;
}

/**
 * Update the editable prompt draft without replacing the prompt snapshot that
 * produced an existing result. Callers may provide sanitized task metadata,
 * but prompt ownership remains centralized here.
 */
export function writeMtdadaNodePrompt(node: MtdadaNodeData, prompt: string, options: WriteMtdadaNodePromptOptions = {}) {
    const metadata = options.metadata ?? node.metadata;
    const clearPromptTemplate = options.clearPromptTemplate ?? Boolean(metadata?.promptTemplateOperation);
    const promptTemplateMetadata = clearPromptTemplate
        ? { promptTemplateOperation: undefined, promptTemplateVariables: undefined }
        : {};
    // 显式提交草稿补丁，否则已有 generationSpec 会把旧提示词投影回编辑框。
    return synchronizeGenerationSpec(
        { ...node, metadata },
        mtdadaNodeHasCommittedContent(node)
            ? { ...promptTemplateMetadata, composerContent: prompt }
            : { ...promptTemplateMetadata, prompt, composerContent: prompt },
    );
}
