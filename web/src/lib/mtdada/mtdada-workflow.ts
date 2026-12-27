import type { MtdadaNodeMetadata } from "@/types/mtdada";

export type MtdadaWorkflowProvider = "model" | "runninghub";

/**
 * 统一解析画布节点的工作流渠道；旧节点可能没有 workflowProvider，
 * 但已经保存了具体工作流 ID，此时不能退回普通模型的首尾帧逻辑。
 */
export function resolveMtdadaWorkflowProvider(metadata?: MtdadaNodeMetadata): MtdadaWorkflowProvider {
    if (metadata?.workflowProvider) return metadata.workflowProvider;
    if (metadata?.runningHubWorkflowId?.trim()) return "runninghub";
    return "model";
}

export function isMtdadaWorkflowProvider(metadata?: MtdadaNodeMetadata) {
    const provider = resolveMtdadaWorkflowProvider(metadata);
    return provider === "runninghub";
}
