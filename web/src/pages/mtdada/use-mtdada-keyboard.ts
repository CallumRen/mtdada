import { useEffect, type Dispatch, type SetStateAction } from "react";

import type { MtdadaNodeData, ContextMenuState } from "@/types/mtdada";
import { MTDADA_NODES_CLIPBOARD_CUSTOM_TYPE, extractMtdadaNodesMarker } from "@/lib/mtdada/mtdada-node-clipboard";

type UseMtdadaKeyboardOptions = {
    enabled?: boolean;
    nodesRef: { current: MtdadaNodeData[] };
    selectedNodeIdsRef: { current: Set<string> };
    selectedConnectionId: string | null;
    selectedConnectionIdsRef?: { current: Set<string> };
    setSelectedConnectionIds?: Dispatch<SetStateAction<Set<string>>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setShortcutRequestNonce: Dispatch<SetStateAction<number>>;
    setInfoNodeId: Dispatch<SetStateAction<string | null>>;
    setCropNodeId: Dispatch<SetStateAction<string | null>>;
    setRegionEditNodeId: Dispatch<SetStateAction<string | null>>;
    setAnnotationNodeId: Dispatch<SetStateAction<string | null>>;
    saveMtdadaProject: (options?: { requireRemote?: boolean }) => unknown;
    zoomToActualSize: () => void;
    fitMtdadaContent: () => void;
    fitMtdadaSelection: () => void;
    undoMtdada: () => void;
    redoMtdada: () => void;
    cancelSelectionBox: () => void;
    copySelectedNodes: () => void;
    pasteCopiedNodes: () => boolean;
    restoreCopiedNodesFromText: (value: string) => boolean;
    shouldPreferCopiedNodes: () => boolean;
    pasteSystemClipboard: (position?: undefined, clipboardEvent?: ClipboardEvent | null) => Promise<boolean> | boolean;
    deleteNodes: (ids: Set<string>) => void;
    deleteConnection: (connectionId: string) => void;
    deselectMtdada: () => void;
    onExitReferencePick?: () => void;
    zoomMtdadaIn: () => void;
    zoomMtdadaOut: () => void;
    focusMode: boolean;
    exitFocusMode: () => void;
    toggleFocusMode: () => void;
    onOpenSearch: () => void;
    beginBatchConnection: () => void;
};

type TextSelectionLike = {
    isCollapsed: boolean;
    rangeCount: number;
    toString(): string;
};

export function hasMtdadaTextSelection(selection: TextSelectionLike | null | undefined) {
    return Boolean(selection && !selection.isCollapsed && selection.rangeCount > 0 && selection.toString());
}

export function useMtdadaKeyboard({
    enabled = true,
    nodesRef,
    selectedNodeIdsRef,
    selectedConnectionId,
    selectedConnectionIdsRef,
    setSelectedConnectionIds,
    setSelectedNodeIds,
    setSelectedConnectionId,
    setContextMenu,
    setShortcutRequestNonce,
    setInfoNodeId,
    setCropNodeId,
    setRegionEditNodeId,
    setAnnotationNodeId,
    saveMtdadaProject,
    zoomToActualSize,
    fitMtdadaContent,
    fitMtdadaSelection,
    undoMtdada,
    redoMtdada,
    cancelSelectionBox,
    copySelectedNodes,
    pasteCopiedNodes,
    restoreCopiedNodesFromText,
    shouldPreferCopiedNodes,
    pasteSystemClipboard,
    deleteNodes,
    deleteConnection,
    deselectMtdada,
    onExitReferencePick,
    zoomMtdadaIn,
    zoomMtdadaOut,
    focusMode,
    exitFocusMode,
    toggleFocusMode,
    onOpenSearch,
    beginBatchConnection,
}: UseMtdadaKeyboardOptions) {
    useEffect(() => {
        if (!enabled) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest(".mtdada-node-toolbar, .mtdada-node-toolbar-menu")) return;
            const key = event.key.toLowerCase();
            const isModifierShortcut = event.metaKey || event.ctrlKey;
            const isTextEditingTarget = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || Boolean(target?.closest("[contenteditable='true']"));

            if (isModifierShortcut && !event.altKey && (key === "+" || key === "=" || event.code === "NumpadAdd")) {
                event.preventDefault();
                if (!isTextEditingTarget) zoomMtdadaIn();
                return;
            }
            if (isModifierShortcut && !event.altKey && (key === "-" || key === "_" || event.code === "NumpadSubtract")) {
                event.preventDefault();
                if (!isTextEditingTarget) zoomMtdadaOut();
                return;
            }
            if (isModifierShortcut && !event.altKey && (key === "0" || event.code === "Numpad0")) {
                event.preventDefault();
                if (!isTextEditingTarget) zoomToActualSize();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "s") {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) void saveMtdadaProject({ requireRemote: false });
                return;
            }
            // Ctrl/Cmd+F is the normal shortcut; Ctrl/Cmd+F5 is also accepted
            // for mtdada users whose browser or desktop maps search to F5.
            if (isModifierShortcut && !event.altKey && (key === "f" || event.code === "F5")) {
                if (target?.closest(".ant-modal-wrap, .ant-dropdown, .ant-popover")) return;
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) {
                    if (event.shiftKey) toggleFocusMode();
                    else onOpenSearch();
                }
                return;
            }
            const isReferencePickEscape = event.key === "Escape" && Boolean(onExitReferencePick);
            if (isTextEditingTarget && !isReferencePickEscape) return;
            const isMtdadaControlTarget = Boolean(target?.closest("[data-mtdada-no-zoom]"));
            if (isMtdadaControlTarget && !isReferencePickEscape && !(isModifierShortcut && !event.altKey && (key === "c" || key === "v"))) return;
            if (event.altKey && !isModifierShortcut && key === "l") {
                event.preventDefault();
                if (!event.repeat && selectedNodeIdsRef.current.size > 0) beginBatchConnection();
                return;
            }
            if (event.key === "?" && !isModifierShortcut && !event.altKey) {
                event.preventDefault();
                setShortcutRequestNonce((value) => value + 1);
                return;
            }
            if (isModifierShortcut && !event.altKey && (key === "1" || key === "2" || key === "3")) {
                event.preventDefault();
                if (key === "1") zoomToActualSize();
                else if (key === "2") fitMtdadaContent();
                else fitMtdadaSelection();
                return;
            }
            if (isModifierShortcut && !event.altKey && key === "z") {
                event.preventDefault();
                if (event.shiftKey) redoMtdada();
                else undoMtdada();
                return;
            }
            if (isModifierShortcut && !event.altKey && key === "y") {
                event.preventDefault();
                redoMtdada();
                return;
            }
            if (isModifierShortcut && !event.altKey && key === "a") {
                event.preventDefault();
                setSelectedNodeIds(new Set(nodesRef.current.map((node) => node.id)));
                setSelectedConnectionId(null);
                setContextMenu(null);
                cancelSelectionBox();
                return;
            }
            if (isModifierShortcut && !event.altKey && key === "c") {
                if (hasMtdadaTextSelection(window.getSelection())) return;
                event.preventDefault();
                copySelectedNodes();
                return;
            }
            if (isModifierShortcut && !event.altKey && key === "v") {
                // 有些浏览器/焦点状态不会继续派发 paste 事件；内部节点复制必须有 keydown 兜底。
                if (shouldPreferCopiedNodes()) {
                    event.preventDefault();
                    if (pasteCopiedNodes()) return;
                    void navigator.clipboard
                        ?.readText?.()
                        .then((text) => {
                            if (restoreCopiedNodesFromText(text)) pasteCopiedNodes();
                        })
                        .catch(() => undefined);
                }
                return;
            }
            if (event.key === "Delete" || event.key === "Backspace") {
                const connectionIds = selectedConnectionIdsRef?.current;
                if (selectedNodeIdsRef.current.size) deleteNodes(new Set(selectedNodeIdsRef.current));
                if (connectionIds?.size) {
                    [...connectionIds].forEach((id) => deleteConnection(id));
                    if (selectedConnectionIdsRef) selectedConnectionIdsRef.current = new Set();
                    setSelectedConnectionIds?.(new Set());
                } else if (!selectedNodeIdsRef.current.size && selectedConnectionId) deleteConnection(selectedConnectionId);
            }
            if (event.key === "Escape") {
                // 先让可见浮层处理 Esc，避免关闭弹窗时连底层选择和播放一起取消。
                // AntD 可能保留已关闭的浮层 DOM，不能只判断元素存在。
                const hasFocusOverlay = Array.from(document.querySelectorAll<HTMLElement>(".ant-modal-wrap, .ant-dropdown, .ant-select-dropdown, .ant-popover, [data-mtdada-context-menu]")).some(
                    (overlay) => overlay.getClientRects().length > 0 && window.getComputedStyle(overlay).visibility !== "hidden" && !overlay.closest('[hidden], [aria-hidden="true"], [inert]'),
                );
                if (hasFocusOverlay) return;
                if (onExitReferencePick) {
                    if (document.querySelector("[data-mtdada-resource-mention-menu]")) return;
                    event.preventDefault();
                    event.stopPropagation();
                    onExitReferencePick();
                    return;
                }
                if (focusMode && !selectedNodeIdsRef.current.size) {
                    event.stopPropagation();
                    exitFocusMode();
                    return;
                }
                deselectMtdada();
                setInfoNodeId(null);
                setCropNodeId(null);
                setRegionEditNodeId(null);
                setAnnotationNodeId(null);
            }
        };

        const handlePaste = (event: ClipboardEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || target?.closest("[contenteditable='true']")) return;
            // 节点标记写入失败或仍在写入时避开旧系统图片，其余情况保持系统内容优先。
            event.preventDefault();
            const marker = extractMtdadaNodesMarker({
                custom: event.clipboardData?.getData(MTDADA_NODES_CLIPBOARD_CUSTOM_TYPE),
                html: event.clipboardData?.getData("text/html"),
                plain: event.clipboardData?.getData("text/plain"),
            });
            if (marker && restoreCopiedNodesFromText(marker) && pasteCopiedNodes()) return;
            if (shouldPreferCopiedNodes() && pasteCopiedNodes()) return;
            void (async () => {
                const handled = await pasteSystemClipboard(undefined, event);
                if (!handled) pasteCopiedNodes();
            })();
        };

        window.addEventListener("keydown", handleKeyDown, true);
        window.addEventListener("paste", handlePaste, true);
        return () => {
            window.removeEventListener("keydown", handleKeyDown, true);
            window.removeEventListener("paste", handlePaste, true);
        };
    }, [
        enabled,
        beginBatchConnection,
        cancelSelectionBox,
        copySelectedNodes,
        deleteConnection,
        deleteNodes,
        deselectMtdada,
        exitFocusMode,
        fitMtdadaContent,
        fitMtdadaSelection,
        focusMode,
        nodesRef,
        onExitReferencePick,
        onOpenSearch,
        pasteCopiedNodes,
        pasteSystemClipboard,
        redoMtdada,
        restoreCopiedNodesFromText,
        saveMtdadaProject,
        selectedConnectionId,
        selectedConnectionIdsRef,
        selectedNodeIdsRef,
        setAnnotationNodeId,
        setContextMenu,
        setCropNodeId,
        setInfoNodeId,
        setRegionEditNodeId,
        setSelectedConnectionId,
        setSelectedConnectionIds,
        setSelectedNodeIds,
        setShortcutRequestNonce,
        shouldPreferCopiedNodes,
        toggleFocusMode,
        undoMtdada,
        zoomMtdadaIn,
        zoomMtdadaOut,
        zoomToActualSize,
    ]);
}
