import { translate } from "@/i18n";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { App } from "antd";

import { createShortDramaPipeline, deriveShortDramaProgress, persistShortDramaGuideDismissed, readShortDramaGuideDismissed, type MtdadaShortDramaStepId } from "@/lib/mtdada/mtdada-short-drama";
import type { MtdadaConnection, MtdadaNodeData, Position } from "@/types/mtdada";

type UseMtdadaShortDramaOptions = {
    nodes: MtdadaNodeData[];
    connections: MtdadaConnection[];
    nodesRef: { current: MtdadaNodeData[] };
    connectionsRef: { current: MtdadaConnection[] };
    selectedNodeIdsRef: { current: Set<string> };
    getMtdadaCenter: () => Position;
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setConnections: Dispatch<SetStateAction<MtdadaConnection[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setStylePickerOpen: Dispatch<SetStateAction<boolean>>;
    fitMtdadaSelection: () => boolean;
    focusMtdadaNode: (nodeId: string) => void;
    openTextEditor: (node: MtdadaNodeData) => void;
};

export function useMtdadaShortDrama({ nodes, connections, nodesRef, connectionsRef, selectedNodeIdsRef, getMtdadaCenter, setNodes, setConnections, setSelectedNodeIds, setSelectedConnectionId, setStylePickerOpen, fitMtdadaSelection, focusMtdadaNode, openTextEditor }: UseMtdadaShortDramaOptions) {
    const { message } = App.useApp();
    const dismissedRef = useRef(readShortDramaGuideDismissed());
    const [guideCollapsed, setGuideCollapsed] = useState(dismissedRef.current);
    const progress = useMemo(() => deriveShortDramaProgress(nodes, connections), [connections, nodes]);

    const selectNodes = useCallback((ids: string[]) => {
        const selection = new Set(ids);
        selectedNodeIdsRef.current = selection;
        setSelectedNodeIds(selection);
        setSelectedConnectionId(null);
    }, [selectedNodeIdsRef, setSelectedConnectionId, setSelectedNodeIds]);

    const createPipeline = useCallback(() => {
        if (nodesRef.current.length) return message.info(translate("mtdadaPage.shortDrama.mtdadaNotEmpty"));
        const pipeline = createShortDramaPipeline(getMtdadaCenter());
        nodesRef.current = pipeline.nodes;
        connectionsRef.current = pipeline.connections;
        setNodes(pipeline.nodes);
        setConnections(pipeline.connections);
        selectNodes(pipeline.nodes.map((node) => node.id));
        if (!dismissedRef.current) setGuideCollapsed(false);
        queueMicrotask(() => {
            fitMtdadaSelection();
            setStylePickerOpen(true);
        });
        message.success(translate("mtdadaPage.shortDrama.created"));
    }, [connectionsRef, fitMtdadaSelection, getMtdadaCenter, message, nodesRef, selectNodes, setConnections, setNodes, setStylePickerOpen]);

    const openStoryInput = useCallback((nodeId?: string) => {
        const storyNode = (nodeId ? nodesRef.current.find((node) => node.id === nodeId) : undefined)
            || nodesRef.current.find((node) => node.metadata?.workflowKind === "story_input")
            || nodesRef.current.find((node) => node.metadata?.workflowKind === "script");
        if (!storyNode) return;
        focusMtdadaNode(storyNode.id);
        queueMicrotask(() => openTextEditor(storyNode));
    }, [focusMtdadaNode, nodesRef, openTextEditor]);

    const activateStep = useCallback((stepId: MtdadaShortDramaStepId) => {
        const step = progress.steps.find((item) => item.id === stepId);
        if (stepId === "style") {
            if (step?.nodeId) focusMtdadaNode(step.nodeId);
            setStylePickerOpen(true);
            return;
        }
        if (stepId === "story") {
            openStoryInput(step?.nodeId);
            return;
        }
        if (step?.nodeId) focusMtdadaNode(step.nodeId);
    }, [focusMtdadaNode, openStoryInput, progress.steps, setStylePickerOpen]);

    const skipGuide = useCallback(() => {
        dismissedRef.current = true;
        persistShortDramaGuideDismissed();
        setGuideCollapsed(true);
    }, []);

    useEffect(() => {
        const dismissed = readShortDramaGuideDismissed();
        dismissedRef.current = dismissed;
        setGuideCollapsed(dismissed);
    }, []);

    useEffect(() => {
        if (!progress.completed) return;
        dismissedRef.current = true;
        persistShortDramaGuideDismissed();
        setGuideCollapsed(true);
    }, [progress.completed]);

    return {
        activateStep,
        createPipeline,
        guideCollapsed,
        openStoryInput,
        progress,
        setGuideCollapsed,
        skipGuide,
    };
}
