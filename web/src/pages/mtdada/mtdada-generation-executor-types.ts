import type { Dispatch, SetStateAction } from "react";

import type { NodeGenerationContext } from "@/components/mtdada/mtdada-node-generation";
import type { GenerationTask } from "@/services/api/task-center";
import type { AiConfig } from "@/stores/use-config-store";
import type { StyleExecutionPlan } from "@/lib/mtdada/style-profile";
import type { SkillRuntimeMetadata } from "@/services/skill-runtime";
import type { MtdadaConnection, MtdadaNodeData } from "@/types/mtdada";

export type MtdadaGenerationExecutorDependencies = {
    projectId: string;
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setConnections: Dispatch<SetStateAction<MtdadaConnection[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    startGenerationRequest: (targetNodeId: string, originNodeId: string, runningId?: string, controller?: AbortController) => AbortController;
    finishGenerationRequest: (targetNodeId: string, controller: AbortController) => void;
    bindGenerationTask: (targetNodeId: string, task: GenerationTask) => void;
    applyGenerationTaskResult: (targetNodeId: string, task: GenerationTask) => Promise<void>;
    showError: (content: string) => void;
};

export type MtdadaGenerationExecution = MtdadaGenerationExecutorDependencies & {
    nodeId: string;
    sourceNode: MtdadaNodeData | undefined;
    mtdadaNodes: MtdadaNodeData[];
    mtdadaConnections: MtdadaConnection[];
    prompt: string;
    effectivePrompt: string;
    generationConfig: AiConfig;
    generationContext: NodeGenerationContext;
    controller: AbortController;
    editingTextNode: boolean;
    styleMetadata: { styleProfileJson?: string; styleExecutionPlan?: StyleExecutionPlan };
    skillMetadata: SkillRuntimeMetadata;
    taskContext?: { conversationId?: string; messageId?: string };
    retryContext?: { retryOf: string; attemptGroupId: string; clientOperationId: string };
    registerPendingNodeIds: (nodeIds: string[]) => void;
};
