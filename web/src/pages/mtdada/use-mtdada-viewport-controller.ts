import { useCallback, useEffect, useRef, type Dispatch, type MouseEvent, type SetStateAction } from "react";

import { isNodeHiddenByCollapsedFrame } from "@/lib/mtdada/mtdada-frame";
import { isHiddenBatchChild } from "@/lib/mtdada/mtdada-project-domain";
import { applyMtdadaLiveViewport, setMtdadaGestureActive } from "@/lib/mtdada/mtdada-live-viewport";
import { getMtdadaNodesBounds, viewportAtScale, viewportForBounds, type MtdadaViewportSize } from "@/lib/mtdada/mtdada-viewport";
import { MtdadaNodeType, type MtdadaNodeData, type ContextMenuState, type Position, type ViewportTransform } from "@/types/mtdada";
import { useMtdadaViewportTransition } from "./use-mtdada-viewport-transition";
type UseMtdadaViewportControllerOptions = {
    containerRef: { current: HTMLDivElement | null };
    size: MtdadaViewportSize;
    viewportRef: { current: ViewportTransform };
    nodesRef: { current: MtdadaNodeData[] };
    selectedNodeIdsRef: { current: Set<string> };
    setViewport: Dispatch<SetStateAction<ViewportTransform>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
};

export function useMtdadaViewportController({
    containerRef,
    size,
    viewportRef,
    nodesRef,
    selectedNodeIdsRef,
    setViewport,
    setSelectedNodeIds,
    setSelectedConnectionId,
    setContextMenu,
    setDialogNodeId,
}: UseMtdadaViewportControllerOptions) {
    const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const previewViewport = useCallback(
        (next: ViewportTransform) => {
            viewportRef.current = next;
            setMtdadaGestureActive(containerRef.current, "mtdadaViewportInteracting", true);
            applyMtdadaLiveViewport(containerRef.current, next);
        },
        [containerRef, viewportRef],
    );

    const commitViewport = useCallback(
        (next: ViewportTransform) => {
            if (commitTimerRef.current) {
                clearTimeout(commitTimerRef.current);
                commitTimerRef.current = null;
            }
            viewportRef.current = next;
            setMtdadaGestureActive(containerRef.current, "mtdadaViewportInteracting", false);
            setViewport((current) => (current.x === next.x && current.y === next.y && current.k === next.k ? current : next));
        },
        [containerRef, setViewport, viewportRef],
    );

    useEffect(
        () => () => {
            if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
            setMtdadaGestureActive(containerRef.current, "mtdadaViewportInteracting", false);
        },
        [containerRef],
    );

    const { cancelViewportTransition, transitionViewportTo } = useMtdadaViewportTransition(viewportRef, previewViewport, commitViewport);

    const screenToMtdada = useCallback(
        (clientX: number, clientY: number): Position => {
            const rect = containerRef.current?.getBoundingClientRect();
            const viewport = viewportRef.current;
            const localX = clientX - (rect?.left || 0);
            const localY = clientY - (rect?.top || 0);
            return { x: (localX - viewport.x) / viewport.k, y: (localY - viewport.y) / viewport.k };
        },
        [containerRef, viewportRef],
    );

    const getMtdadaCenter = useCallback(() => {
        const rect = containerRef.current?.getBoundingClientRect();
        return screenToMtdada((rect?.left || 0) + (rect?.width || size.width) / 2, (rect?.top || 0) + (rect?.height || size.height) / 2);
    }, [containerRef, screenToMtdada, size.height, size.width]);

    const focusNodesInView = useCallback(
        (targetNodes: MtdadaNodeData[], maxScale = 1) => {
            const bounds = getMtdadaNodesBounds(targetNodes);
            if (!bounds) return false;
            transitionViewportTo(viewportForBounds(bounds, size, { padding: 88, maxScale }));
            setContextMenu(null);
            return true;
        },
        [setContextMenu, size, transitionViewportTo],
    );

    const fitMtdadaContent = useCallback(() => {
        const nodes = nodesRef.current;
        return focusNodesInView(nodes.filter((node) => !isHiddenBatchChild(node, nodes) && !isNodeHiddenByCollapsedFrame(node, nodes)));
    }, [focusNodesInView, nodesRef]);

    const fitMtdadaSelection = useCallback(() => {
        const nodes = nodesRef.current;
        return focusNodesInView(
            nodes.filter((node) => selectedNodeIdsRef.current.has(node.id) && !isHiddenBatchChild(node, nodes) && !isNodeHiddenByCollapsedFrame(node, nodes)),
            1.25,
        );
    }, [focusNodesInView, nodesRef, selectedNodeIdsRef]);

    // 空视图返回最近节点：与适应选中一致的取景（padding 88、最大缩放 1.25），并选中该节点。
    const returnToMtdadaNode = useCallback(
        (nodeId: string) => {
            const nodes = nodesRef.current;
            const node = nodes.find((item) => item.id === nodeId && !isHiddenBatchChild(item, nodes) && !isNodeHiddenByCollapsedFrame(item, nodes));
            if (!node) return;
            setSelectedNodeIds(new Set([node.id]));
            setSelectedConnectionId(null);
            setDialogNodeId(null);
            focusNodesInView([node], 1.25);
        },
        [focusNodesInView, nodesRef, setDialogNodeId, setSelectedConnectionId, setSelectedNodeIds],
    );

    const handleMtdadaDoubleClick = useCallback(
        (event: MouseEvent<HTMLDivElement>) => {
            event.preventDefault();
            event.stopPropagation();
            setSelectedNodeIds(new Set());
            setSelectedConnectionId(null);
            setDialogNodeId(null);
            setContextMenu({ type: "mtdada", x: event.clientX, y: event.clientY, position: screenToMtdada(event.clientX, event.clientY), createOpen: true });
        },
        [screenToMtdada, setContextMenu, setDialogNodeId, setSelectedConnectionId, setSelectedNodeIds],
    );

    const selectFocusedNode = useCallback(
        (nodeId: string) => {
            const selection = new Set([nodeId]);
            selectedNodeIdsRef.current = selection;
            setSelectedNodeIds(selection);
            setSelectedConnectionId(null);
            setContextMenu(null);
        },
        [selectedNodeIdsRef, setContextMenu, setSelectedConnectionId, setSelectedNodeIds],
    );

    const focusMtdadaImageNode = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId && item.type === MtdadaNodeType.Image);
            if (!node) return;
            const scale = Math.min(1.25, Math.max(viewportRef.current.k, 0.78));
            transitionViewportTo({ x: size.width / 2 - (node.position.x + node.width / 2) * scale, y: size.height / 2 - (node.position.y + node.height / 2) * scale, k: scale });
            selectFocusedNode(node.id);
            setDialogNodeId(null);
        },
        [nodesRef, selectFocusedNode, setDialogNodeId, size.height, size.width, transitionViewportTo, viewportRef],
    );

    const focusMtdadaNode = useCallback(
        (nodeId: string, { preserveScale = false }: { preserveScale?: boolean } = {}) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (!node) return;
            const currentScale = viewportRef.current.k;
            const scale = preserveScale ? currentScale : Math.min(1.18, Math.max(currentScale, 0.72));
            transitionViewportTo({ x: size.width / 2 - (node.position.x + node.width / 2) * scale, y: size.height / 2 - (node.position.y + node.height / 2) * scale, k: scale });
            selectFocusedNode(node.id);
            setDialogNodeId(node.type === MtdadaNodeType.Drawing || node.type === MtdadaNodeType.Script ? null : node.id);
        },
        [nodesRef, selectFocusedNode, setDialogNodeId, size.height, size.width, transitionViewportTo, viewportRef],
    );

    const setZoomScale = useCallback(
        (scale: number) => {
            cancelViewportTransition();
            const next = viewportAtScale(viewportRef.current, size, scale);
            previewViewport(next);
            if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
            commitTimerRef.current = setTimeout(() => commitViewport(viewportRef.current), 120);
            setContextMenu(null);
        },
        [cancelViewportTransition, commitViewport, previewViewport, setContextMenu, size, viewportRef],
    );

    const zoomMtdadaIn = useCallback(() => setZoomScale(viewportRef.current.k + 0.1), [setZoomScale, viewportRef]);
    const zoomMtdadaOut = useCallback(() => setZoomScale(viewportRef.current.k - 0.1), [setZoomScale, viewportRef]);

    const zoomToActualSize = useCallback(() => {
        transitionViewportTo(viewportAtScale(viewportRef.current, size, 1));
    }, [size, transitionViewportTo, viewportRef]);

    const handleViewportChange = useCallback(
        (next: ViewportTransform) => {
            cancelViewportTransition();
            commitViewport(next);
            setContextMenu(null);
        },
        [cancelViewportTransition, commitViewport, setContextMenu],
    );

    const handleViewportPreviewChange = useCallback(
        (next: ViewportTransform) => {
            cancelViewportTransition();
            viewportRef.current = next;
        },
        [cancelViewportTransition, viewportRef],
    );

    return {
        fitMtdadaContent,
        fitMtdadaSelection,
        focusMtdadaImageNode,
        focusMtdadaNode,
        getMtdadaCenter,
        handleMtdadaDoubleClick,
        handleViewportChange,
        handleViewportPreviewChange,
        previewViewport,
        returnToMtdadaNode,
        screenToMtdada,
        setZoomScale,
        zoomMtdadaIn,
        zoomMtdadaOut,
        zoomToActualSize,
    };
}
