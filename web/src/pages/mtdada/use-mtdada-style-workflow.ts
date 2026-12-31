import { translate } from "@/i18n";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { App } from "antd";

import type { MtdadaStylePreset } from "@/components/mtdada/mtdada-style-picker-modal";
import { createMtdadaNode } from "@/lib/mtdada/mtdada-project-domain";
import { createStyleProfileSnapshot, serializeStyleProfile } from "@/lib/mtdada/style-profile";
import { MtdadaNodeType, type MtdadaNodeData, type MtdadaNodeMetadata, type Position } from "@/types/mtdada";

type UseMtdadaStyleWorkflowOptions = {
    nodesRef: { current: MtdadaNodeData[] };
    selectedNodeIdsRef: { current: Set<string> };
    getMtdadaCenter: () => Position;
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    setStylePickerOpen: Dispatch<SetStateAction<boolean>>;
};

export function useMtdadaStyleWorkflow({ nodesRef, selectedNodeIdsRef, getMtdadaCenter, setNodes, setSelectedNodeIds, setSelectedConnectionId, setDialogNodeId, setStylePickerOpen }: UseMtdadaStyleWorkflowOptions) {
    const { message } = App.useApp();

    const applyMtdadaStyle = useCallback(
        (preset: MtdadaStylePreset, profileJson: string) => {
            const current = nodesRef.current.find((node) => node.type === MtdadaNodeType.Text && node.metadata?.workflowKind === "styleboard");
            const metadata: MtdadaNodeMetadata = {
                content: preset.prompt,
                prompt: preset.prompt,
                status: "success",
                workflowKind: "styleboard",
                workflowTitle: translate("mtdadaPage.style.projectStyle"),
                workflowDescription: preset.description,
                stylePresetId: preset.id,
                styleProfileJson: profileJson,
                fontSize: 14,
            };
            let styleNode: MtdadaNodeData;
            if (current) {
                styleNode = { ...current, title: translate("mtdadaPage.style.nodeTitle", { title: preset.title }), metadata: { ...current.metadata, ...metadata } };
                nodesRef.current = nodesRef.current.map((node) => (node.id === current.id ? styleNode : node));
            } else {
                styleNode = createMtdadaNode(MtdadaNodeType.Text, getMtdadaCenter(), metadata);
                styleNode.title = translate("mtdadaPage.style.nodeTitle", { title: preset.title });
                styleNode.width = 420;
                styleNode.height = 240;
                nodesRef.current = [...nodesRef.current, styleNode];
            }
            setNodes(nodesRef.current);
            const selection = new Set([styleNode.id]);
            selectedNodeIdsRef.current = selection;
            setSelectedNodeIds(selection);
            setSelectedConnectionId(null);
            setDialogNodeId(null);
            setStylePickerOpen(false);
            message.success(translate("mtdadaPage.style.applied", { title: preset.title }));
        },
        [getMtdadaCenter, message, nodesRef, selectedNodeIdsRef, setDialogNodeId, setNodes, setSelectedConnectionId, setSelectedNodeIds, setStylePickerOpen],
    );

    const selectMtdadaStyle = useCallback(
        (preset: MtdadaStylePreset) => {
            try {
                applyMtdadaStyle(preset, serializeStyleProfile(preset.profile || createStyleProfileSnapshot(preset)));
            } catch (error) {
                message.error(error instanceof Error ? error.message : translate("mtdadaPage.style.saveFailed"));
            }
        },
        [applyMtdadaStyle, message],
    );

    return { selectMtdadaStyle };
}
