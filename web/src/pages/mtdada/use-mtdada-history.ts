import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import type { MtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import type { MtdadaBackgroundMode } from "@/lib/mtdada-theme";
import type { MtdadaAssistantSession, MtdadaConnection, MtdadaNodeData, ContextMenuState } from "@/types/mtdada";

export type MtdadaHistorySnapshot = {
    nodes: MtdadaNodeData[];
    connections: MtdadaConnection[];
    chatSessions: MtdadaAssistantSession[];
    activeChatId: string | null;
    mtdadaAppearance: MtdadaAppearance;
    backgroundMode: MtdadaBackgroundMode;
    showImageInfo: boolean;
};

type EntityChange<T> = {
    id: string;
    before?: T;
    after?: T;
};

type EntityPatch<T> = {
    changes: EntityChange<T>[];
    beforeOrder?: string[];
    afterOrder?: string[];
};

type ValuePatch<T> = {
    before: T;
    after: T;
};

type MtdadaHistoryPatch = {
    nodes?: EntityPatch<MtdadaNodeData>;
    connections?: EntityPatch<MtdadaConnection>;
    chatSessions?: EntityPatch<MtdadaAssistantSession>;
    activeChatId?: ValuePatch<string | null>;
    mtdadaAppearance?: ValuePatch<MtdadaAppearance>;
    backgroundMode?: ValuePatch<MtdadaBackgroundMode>;
    showImageInfo?: ValuePatch<boolean>;
};

type UseMtdadaHistoryOptions = MtdadaHistorySnapshot & {
    onApplyNodeHistory?: (before: MtdadaNodeData[], after: MtdadaNodeData[]) => void;
    onRetainNodeHistory?: (nodeIds: ReadonlySet<string>) => void;
    projectLoaded: boolean;
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setConnections: Dispatch<SetStateAction<MtdadaConnection[]>>;
    setChatSessions: Dispatch<SetStateAction<MtdadaAssistantSession[]>>;
    setActiveChatId: Dispatch<SetStateAction<string | null>>;
    applyMtdadaAppearance: (appearance: MtdadaAppearance) => void;
    setBackgroundMode: Dispatch<SetStateAction<MtdadaBackgroundMode>>;
    setShowImageInfo: Dispatch<SetStateAction<boolean>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
};

export function useMtdadaHistory({
    onApplyNodeHistory,
    onRetainNodeHistory,
    projectLoaded,
    nodes,
    connections,
    chatSessions,
    activeChatId,
    mtdadaAppearance,
    backgroundMode,
    showImageInfo,
    setNodes,
    setConnections,
    setChatSessions,
    setActiveChatId,
    applyMtdadaAppearance,
    setBackgroundMode,
    setShowImageInfo,
    setSelectedNodeIds,
    setSelectedConnectionId,
    setContextMenu,
}: UseMtdadaHistoryOptions) {
    const historyRef = useRef<{ past: MtdadaHistoryPatch[]; future: MtdadaHistoryPatch[] }>({ past: [], future: [] });
    const lastHistoryRef = useRef<MtdadaHistorySnapshot | null>(null);
    const historyCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const applyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const applyingHistoryRef = useRef(false);
    const historyPausedRef = useRef(false);
    const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });

    const createHistorySnapshot = useCallback(
        (): MtdadaHistorySnapshot => ({ nodes, connections, chatSessions, activeChatId, mtdadaAppearance, backgroundMode, showImageInfo }),
        [activeChatId, backgroundMode, mtdadaAppearance, chatSessions, connections, nodes, showImageInfo],
    );

    const clearCommitTimer = useCallback(() => {
        if (!historyCommitTimerRef.current) return;
        clearTimeout(historyCommitTimerRef.current);
        historyCommitTimerRef.current = null;
    }, []);

    const retainNodeHistory = useCallback(() => {
        if (!onRetainNodeHistory) return;
        const nodeIds = new Set<string>();
        for (const patch of [...historyRef.current.past, ...historyRef.current.future]) {
            for (const change of patch.nodes?.changes || []) nodeIds.add(change.id);
        }
        onRetainNodeHistory(nodeIds);
    }, [onRetainNodeHistory]);

    const resetHistory = useCallback(
        (snapshot: MtdadaHistorySnapshot) => {
            clearCommitTimer();
            if (applyTimerRef.current) {
                clearTimeout(applyTimerRef.current);
                applyTimerRef.current = null;
            }
            historyRef.current = { past: [], future: [] };
            retainNodeHistory();
            lastHistoryRef.current = snapshot;
            applyingHistoryRef.current = false;
            historyPausedRef.current = false;
            setHistoryState({ canUndo: false, canRedo: false });
        },
        [clearCommitTimer, retainNodeHistory],
    );

    const applyHistorySnapshot = useCallback(
        (snapshot: MtdadaHistorySnapshot) => {
            clearCommitTimer();
            onApplyNodeHistory?.(lastHistoryRef.current?.nodes || [], snapshot.nodes);
            applyingHistoryRef.current = true;
            lastHistoryRef.current = snapshot;
            setNodes(snapshot.nodes);
            setConnections(snapshot.connections);
            setChatSessions(snapshot.chatSessions);
            setActiveChatId(snapshot.activeChatId);
            applyMtdadaAppearance(snapshot.mtdadaAppearance);
            setBackgroundMode(snapshot.backgroundMode);
            setShowImageInfo(snapshot.showImageInfo);
            setSelectedNodeIds(new Set());
            setSelectedConnectionId(null);
            setContextMenu(null);
            if (applyTimerRef.current) clearTimeout(applyTimerRef.current);
            applyTimerRef.current = setTimeout(() => {
                applyingHistoryRef.current = false;
                applyTimerRef.current = null;
                setHistoryState({ canUndo: historyRef.current.past.length > 0, canRedo: historyRef.current.future.length > 0 });
            });
        },
        [applyMtdadaAppearance, clearCommitTimer, onApplyNodeHistory, setActiveChatId, setBackgroundMode, setChatSessions, setConnections, setContextMenu, setNodes, setSelectedConnectionId, setSelectedNodeIds, setShowImageInfo],
    );

    const undoMtdada = useCallback(() => {
        const patch = historyRef.current.past.pop();
        const current = lastHistoryRef.current;
        if (!patch || !current) return;
        historyRef.current.future.push(patch);
        applyHistorySnapshot(applyMtdadaHistoryPatch(current, patch, "before"));
    }, [applyHistorySnapshot]);

    const redoMtdada = useCallback(() => {
        const patch = historyRef.current.future.pop();
        const current = lastHistoryRef.current;
        if (!patch || !current) return;
        historyRef.current.past.push(patch);
        applyHistorySnapshot(applyMtdadaHistoryPatch(current, patch, "after"));
    }, [applyHistorySnapshot]);

    const getHistoryCleanupContext = useCallback(() => ({ history: historyRef.current, lastHistory: lastHistoryRef.current }), []);

    useEffect(() => {
        if (!projectLoaded || applyingHistoryRef.current || historyPausedRef.current) return;
        const next = createHistorySnapshot();
        const previous = lastHistoryRef.current;
        if (!previous || snapshotsShareReferences(previous, next)) return;

        clearCommitTimer();
        historyCommitTimerRef.current = setTimeout(() => {
            const current = createHistorySnapshot();
            const last = lastHistoryRef.current;
            if (!last) return;
            const patch = createMtdadaHistoryPatch(last, current);
            historyCommitTimerRef.current = null;
            lastHistoryRef.current = current;
            if (!patch) return;
            historyRef.current.past = [...historyRef.current.past.slice(-49), patch];
            historyRef.current.future = [];
            retainNodeHistory();
            setHistoryState({ canUndo: true, canRedo: false });
        }, 180);

        return clearCommitTimer;
    }, [clearCommitTimer, createHistorySnapshot, projectLoaded, retainNodeHistory]);

    useEffect(
        () => () => {
            clearCommitTimer();
            if (applyTimerRef.current) clearTimeout(applyTimerRef.current);
            onRetainNodeHistory?.(new Set());
        },
        [clearCommitTimer, onRetainNodeHistory],
    );

    const commitHistoryNow = useCallback(() => {
        clearCommitTimer();
        const current = createHistorySnapshot();
        const last = lastHistoryRef.current;
        if (!last) {
            lastHistoryRef.current = current;
            return;
        }
        const patch = createMtdadaHistoryPatch(last, current);
        lastHistoryRef.current = current;
        if (!patch) return;
        historyRef.current.past = [...historyRef.current.past.slice(-49), patch];
        historyRef.current.future = [];
        retainNodeHistory();
        setHistoryState({ canUndo: true, canRedo: false });
    }, [clearCommitTimer, createHistorySnapshot, retainNodeHistory]);
    return { getHistoryCleanupContext, historyPausedRef, historyState, redoMtdada, resetHistory, undoMtdada, commitHistoryNow };
}

function snapshotsShareReferences(before: MtdadaHistorySnapshot, after: MtdadaHistorySnapshot) {
    return (
        before.nodes === after.nodes &&
        before.connections === after.connections &&
        before.chatSessions === after.chatSessions &&
        before.activeChatId === after.activeChatId &&
        before.mtdadaAppearance === after.mtdadaAppearance &&
        before.backgroundMode === after.backgroundMode &&
        before.showImageInfo === after.showImageInfo
    );
}

function createMtdadaHistoryPatch(before: MtdadaHistorySnapshot, after: MtdadaHistorySnapshot): MtdadaHistoryPatch | null {
    const patch: MtdadaHistoryPatch = {};
    patch.nodes = createEntityPatch(before.nodes, after.nodes);
    patch.connections = createEntityPatch(before.connections, after.connections);
    patch.chatSessions = createEntityPatch(before.chatSessions, after.chatSessions);
    if (before.activeChatId !== after.activeChatId) patch.activeChatId = { before: before.activeChatId, after: after.activeChatId };
    if (before.mtdadaAppearance !== after.mtdadaAppearance) patch.mtdadaAppearance = { before: before.mtdadaAppearance, after: after.mtdadaAppearance };
    if (before.backgroundMode !== after.backgroundMode) patch.backgroundMode = { before: before.backgroundMode, after: after.backgroundMode };
    if (before.showImageInfo !== after.showImageInfo) patch.showImageInfo = { before: before.showImageInfo, after: after.showImageInfo };
    return Object.values(patch).some(Boolean) ? patch : null;
}

function createEntityPatch<T extends { id: string }>(before: T[], after: T[]): EntityPatch<T> | undefined {
    const beforeById = new Map(before.map((item) => [item.id, item]));
    const afterById = new Map(after.map((item) => [item.id, item]));
    const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
    const changes: EntityChange<T>[] = [];
    ids.forEach((id) => {
        const beforeItem = beforeById.get(id);
        const afterItem = afterById.get(id);
        if (beforeItem !== afterItem) changes.push({ id, before: beforeItem, after: afterItem });
    });

    const beforeOrder = before.map((item) => item.id);
    const afterOrder = after.map((item) => item.id);
    const orderChanged = beforeOrder.length !== afterOrder.length || beforeOrder.some((id, index) => id !== afterOrder[index]);
    if (!changes.length && !orderChanged) return undefined;
    return {
        changes,
        beforeOrder: orderChanged ? beforeOrder : undefined,
        afterOrder: orderChanged ? afterOrder : undefined,
    };
}

function applyMtdadaHistoryPatch(snapshot: MtdadaHistorySnapshot, patch: MtdadaHistoryPatch, side: "before" | "after"): MtdadaHistorySnapshot {
    return {
        nodes: patch.nodes ? applyEntityPatch(snapshot.nodes, patch.nodes, side) : snapshot.nodes,
        connections: patch.connections ? applyEntityPatch(snapshot.connections, patch.connections, side) : snapshot.connections,
        chatSessions: patch.chatSessions ? applyEntityPatch(snapshot.chatSessions, patch.chatSessions, side) : snapshot.chatSessions,
        activeChatId: patch.activeChatId ? patch.activeChatId[side] : snapshot.activeChatId,
        mtdadaAppearance: patch.mtdadaAppearance ? patch.mtdadaAppearance[side] : snapshot.mtdadaAppearance,
        backgroundMode: patch.backgroundMode ? patch.backgroundMode[side] : snapshot.backgroundMode,
        showImageInfo: patch.showImageInfo ? patch.showImageInfo[side] : snapshot.showImageInfo,
    };
}

function applyEntityPatch<T extends { id: string }>(current: T[], patch: EntityPatch<T>, side: "before" | "after") {
    const byId = new Map(current.map((item) => [item.id, item]));
    patch.changes.forEach((change) => {
        const value = change[side];
        if (value) byId.set(change.id, value);
        else byId.delete(change.id);
    });

    // 成员增删时按补丁记录恢复精确顺序；仅内容变化时保留当前顺序，避免无意义数组抖动。
    const order = side === "before" ? patch.beforeOrder : patch.afterOrder;
    if (!order) return current.map((item) => byId.get(item.id)).filter((item): item is T => Boolean(item));
    return order.map((id) => byId.get(id)).filter((item): item is T => Boolean(item));
}
