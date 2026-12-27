import { canonicalize } from "json-canonicalize";
import type { MtdadaNodeData, MtdadaNodeMetadata } from "@/types/mtdada";

const pollingFields: (keyof MtdadaNodeMetadata)[] = [
    "taskStatus",
    "taskProgress",
    "taskStage",
    "taskMediaStage",
    "taskCanRecoverMedia",
    "taskProvider",
    "taskStartedAt",
    "taskCompletedAt",
    "taskDurationMs",
    "taskErrorCode",
    "taskOfficialStatus",
    "taskReceiptRecorded",
    "errorDetails",
    "generationErrorCode",
    "resourceReloadAvailable",
    "failedPromptFingerprint",
];
const projections = new WeakMap<MtdadaNodeData, MtdadaNodeData>();
const serialized = new WeakMap<MtdadaNodeData, string>();

function persistentNode(node: MtdadaNodeData) {
    const cached = projections.get(node);
    if (cached) return cached;
    const metadata = node.metadata;
    if (!metadata?.taskId) return node;
    const transient = metadata.status === "loading" ? [...pollingFields, "taskUpdatedAt" as const] : ["taskUpdatedAt" as const];
    if (!transient.some((key) => key in metadata)) return node;
    const nextMetadata = { ...metadata };
    for (const key of transient) delete nextMetadata[key];
    const next = { ...node, metadata: nextMetadata };
    projections.set(node, next);
    return next;
}

function serialize(node: MtdadaNodeData) {
    let value = serialized.get(node);
    if (value === undefined) {
        value = canonicalize(node);
        serialized.set(node, value);
    }
    return value;
}

/** Keep task identity and edits durable; recover live progress from the task API. */
export function mtdadaPersistentNodes(nodes: MtdadaNodeData[], previous: MtdadaNodeData[] = []): MtdadaNodeData[] {
    if (nodes === previous) return nodes;
    const previousById = new Map(previous.map((node) => [node.id, node]));
    const next = nodes.map((node) => {
        const projected = persistentNode(node);
        const old = previousById.get(node.id);
        return old && (old === projected || serialize(old) === serialize(projected)) ? old : projected;
    });
    return previous.length === next.length && next.every((node, index) => node === previous[index]) ? previous : next;
}
