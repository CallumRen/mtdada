import { translate } from "@/i18n";
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { App } from "antd";

import type { MtdadaStylePreset } from "@/components/mtdada/mtdada-style-picker-modal";
import { createMtdadaNode } from "@/lib/mtdada/mtdada-project-domain";
import { createStyleProfileSnapshot, serializeStyleProfile } from "@/lib/mtdada/style-profile";
import { updateProject as updateDomainProject } from "@/services/api/projects";
import { MtdadaNodeType, type MtdadaNodeData, type MtdadaNodeMetadata, type Position } from "@/types/mtdada";
import { getActiveUserScope } from "@/lib/user-scope";

type UseMtdadaStyleWorkflowOptions = {
    mtdadaId: string;
    domainProjectId?: string;
    nodesRef: { current: MtdadaNodeData[] };
    selectedNodeIdsRef: { current: Set<string> };
    getMtdadaCenter: () => Position;
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    setStylePickerOpen: Dispatch<SetStateAction<boolean>>;
};

export function useMtdadaStyleWorkflow({ mtdadaId, domainProjectId, nodesRef, selectedNodeIdsRef, getMtdadaCenter, setNodes, setSelectedNodeIds, setSelectedConnectionId, setDialogNodeId, setStylePickerOpen }: UseMtdadaStyleWorkflowOptions) {
    const { message } = App.useApp();
    const queryClient = useQueryClient();
    const liveContext = useRef({ mtdadaId, domainProjectId, mounted: true });
    liveContext.current = { mtdadaId, domainProjectId, mounted: liveContext.current.mounted };
    const applyingRef = useRef(false);
    useEffect(() => { liveContext.current.mounted = true; return () => { liveContext.current.mounted = false; }; }, []);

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

    const persistStyleMutation = useMutation({
        mutationFn: ({ preset, profileJson }: { preset: MtdadaStylePreset; profileJson: string }) => {
            if (!domainProjectId) throw new Error(translate("mtdadaPage.style.notLinked"));
            return updateDomainProject(domainProjectId, { stylePresetId: preset.id, styleProfileJson: profileJson });
        },
    });

    const applyMtdadaStyleAsync = useCallback(async (preset: MtdadaStylePreset) => {
        if (applyingRef.current) throw new Error(translate("mtdadaPage.style.saving"));
        const scope = getActiveUserScope();
        applyingRef.current = true;
        try {
            const profileJson = serializeStyleProfile(preset.profile || createStyleProfileSnapshot(preset));
            if (domainProjectId) {
                await persistStyleMutation.mutateAsync({ preset, profileJson });
                void queryClient.invalidateQueries({ queryKey: ["project", domainProjectId] });
            }
            if (!liveContext.current.mounted || liveContext.current.mtdadaId !== mtdadaId || liveContext.current.domainProjectId !== domainProjectId || getActiveUserScope() !== scope) throw new Error(translate("mtdadaPage.style.contextChanged"));
            applyMtdadaStyle(preset, profileJson);
        } finally { applyingRef.current = false; }
    }, [mtdadaId, domainProjectId, persistStyleMutation.mutateAsync, queryClient, applyMtdadaStyle]);

    const selectMtdadaStyle = useCallback(
        (preset: MtdadaStylePreset) => {
            void applyMtdadaStyleAsync(preset).catch((error) => message.error(error instanceof Error ? error.message : translate("mtdadaPage.style.saveFailed")));
        },
        [applyMtdadaStyleAsync, message],
    );

    return { selectMtdadaStyle, applyMtdadaStyleAsync, styleApplying: persistStyleMutation.isPending };
}
