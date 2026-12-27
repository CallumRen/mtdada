import { workspacePath } from "@/lib/workspace-routes";
import { useSkillLibraryAccess } from "@/lib/skill-access";
import { translate } from "@/i18n";
import { markAgentMtdadaEntrance } from "@/lib/mtdada/agent-mtdada-entrance";
import { agentMtdadaFocusTargets, type AgentMtdadaFocus } from "@/lib/mtdada/agent-mtdada-focus";
import { mergeAgentMtdadaEditor } from "@/lib/mtdada/agent-mtdada-patch";
import { adoptServerMediaAssetBindings, rebaseMtdadaLocalEdits } from "@/lib/mtdada/mtdada-sync-rebase";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { App } from "antd";
import { useLocation, useNavigate } from "react-router";

import { mtdadaAppearanceBaseTheme, mtdadaAppearanceForTheme, DEFAULT_MTDADA_BACKGROUND_MODE, normalizeMtdadaAppearance, type MtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import type { MtdadaBackgroundMode } from "@/lib/mtdada-theme";
import { removeMtdadaDrawing } from "@/lib/mtdada/mtdada-drawing-storage";
import { normalizeMtdadaNodeTimestamps } from "@/lib/mtdada/mtdada-node-timestamps";
import { mtdadaPersistentNodes } from "@/lib/mtdada/mtdada-persistent-nodes";
import { hydrateAssistantImages, resetInterruptedGeneration } from "@/lib/mtdada/mtdada-project-generation";
import { listAddedSkills, type Skill } from "@/services/api/skills";
import { deleteMtdadaProjectsWithRemoteSync, loadMtdadaProjectForEditing, saveRemoteUserDataNow, prepareMtdadaForCloudAction, subscribeAgentMtdadaRefresh, refreshMtdadaAfterAgent } from "@/services/user-data-sync";
import { getMtdadaSyncStatus } from "@/services/api/user-data";
import { mtdadaEditLeases } from "@/services/mtdada-edit-leases";
import { startMtdadaSyncPolling } from "@/services/mtdada-sync-polling";
import { subscribeMtdadaRealtime } from "@/services/mtdada-realtime";
import { getActiveUserScope } from "@/lib/user-scope";
import { waitForMtdadaSync } from "@/lib/mtdada/sync-recovery";
import { mtdadaDraftNavigationState, flushMtdadaStorePersistence, useMtdadaStore, type MtdadaProject } from "@/stores/mtdada/use-mtdada-store";
import { useMtdadaThemeStore } from "@/stores/mtdada/use-mtdada-theme-store";
import { useSyncProgressStore } from "@/stores/use-sync-progress-store";
import { useUserStore } from "@/stores/use-user-store";
import type { MtdadaAssistantSession, MtdadaConnection, MtdadaNodeData, ViewportTransform } from "@/types/mtdada";
import type { MtdadaHistorySnapshot } from "./use-mtdada-history";
import { trackSiteTrafficAction } from "@/services/site-traffic";

type UseMtdadaProjectLifecycleOptions = {
    projectId: string;
    projectLoaded: boolean;
    nodes: MtdadaNodeData[];
    connections: MtdadaConnection[];
    chatSessions: MtdadaAssistantSession[];
    activeChatId: string | null;
    mtdadaAppearance: MtdadaAppearance;
    backgroundMode: MtdadaBackgroundMode;
    showImageInfo: boolean;
    viewport: ViewportTransform;
    nodesRef: MutableRefObject<MtdadaNodeData[]>;
    connectionsRef: MutableRefObject<MtdadaConnection[]>;
    chatSessionsRef: MutableRefObject<MtdadaAssistantSession[]>;
    activeChatIdRef: MutableRefObject<string | null>;
    viewportRef: MutableRefObject<ViewportTransform>;
    historyPausedRef: MutableRefObject<boolean>;
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setConnections: Dispatch<SetStateAction<MtdadaConnection[]>>;
    setChatSessions: Dispatch<SetStateAction<MtdadaAssistantSession[]>>;
    setActiveChatId: Dispatch<SetStateAction<string | null>>;
    setMtdadaAppearance: Dispatch<SetStateAction<MtdadaAppearance>>;
    setBackgroundMode: Dispatch<SetStateAction<MtdadaBackgroundMode>>;
    setShowImageInfo: Dispatch<SetStateAction<boolean>>;
    setViewport: Dispatch<SetStateAction<ViewportTransform>>;
    setProjectLoaded: Dispatch<SetStateAction<boolean>>;
    resetHistory: (snapshot: MtdadaHistorySnapshot) => void;
    cleanupAssetImages: (options?: unknown) => void;
    cleanupMtdadaFiles: (extra?: unknown) => void;
};

export function useMtdadaProjectLifecycle({
    projectId,
    projectLoaded,
    nodes,
    connections,
    chatSessions,
    activeChatId,
    mtdadaAppearance,
    backgroundMode,
    showImageInfo,
    viewport,
    nodesRef,
    connectionsRef,
    chatSessionsRef,
    activeChatIdRef,
    viewportRef,
    historyPausedRef,
    setNodes,
    setConnections,
    setChatSessions,
    setActiveChatId,
    setMtdadaAppearance,
    setBackgroundMode,
    setShowImageInfo,
    setViewport,
    setProjectLoaded,
    resetHistory,
    cleanupAssetImages,
    cleanupMtdadaFiles,
}: UseMtdadaProjectLifecycleOptions) {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const location = useLocation();
    const draftIntent = location.state?.mtdadaDraft;
    const hydrated = useMtdadaStore((state) => state.hydrated);
    const sessionHydrated = useUserStore((state) => state.hydrated);
    const userId = useUserStore((state) => state.user?.id);
    const canUseSkills = useSkillLibraryAccess();
    const openProject = useMtdadaStore((state) => state.openProject);
    const updateProject = useMtdadaStore((state) => state.updateProject);
    const renameProject = useMtdadaStore((state) => state.renameProject);
    const currentProject = useMtdadaStore((state) => state.openProject(projectId));
    const isDraft = useMtdadaStore((state) => Boolean(state.getDraftProject(projectId)));
    const [addedSkills, setAddedSkills] = useState<Skill[]>([]);
    const [loadError, setLoadError] = useState("");
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [agentFocus, setAgentFocus] = useState<{ projectId: string; focus: AgentMtdadaFocus } | null>(null);
    const viewportSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const observedContentRef = useRef<MtdadaHistorySnapshot | null>(null);
    const persistentNodesRef = useRef<MtdadaNodeData[]>([]);
    const persistentNodes = useMemo(() => {
        persistentNodesRef.current = mtdadaPersistentNodes(nodes, persistentNodesRef.current);
        return persistentNodesRef.current;
    }, [nodes]);
    const editorReadyRef = useRef(false);

    useEffect(() => {
        if (!hydrated || !sessionHydrated) return;
        let cancelled = false;
        // Keep load intent on the refs until this attempt finishes. React Strict
        // Mode remounts the effect; consuming the flags here would turn "load
        // latest" into a normal open and immediately recreate the conflict.
        const keepEditor = editorReadyRef.current;
        if (!keepEditor) {
            editorReadyRef.current = false;
            setProjectLoaded(false);
            setLoadError("");
            observedContentRef.current = null;
        }
        const applyRestoredProject = (targetProject: MtdadaProject) => {
            if (cancelled) return;
            const fallbackTheme = useMtdadaThemeStore.getState().theme;
            const restoredAppearance = targetProject.appearance ? normalizeMtdadaAppearance(targetProject.appearance, fallbackTheme) : mtdadaAppearanceForTheme(fallbackTheme);
            const initialNodes = normalizeMtdadaNodeTimestamps(resetInterruptedGeneration(targetProject.nodes), {
                createdAt: targetProject.createdAt,
                updatedAt: targetProject.updatedAt,
            });
            const snapshot: MtdadaHistorySnapshot = {
                nodes: initialNodes,
                connections: targetProject.connections,
                chatSessions: targetProject.chatSessions || [],
                activeChatId: targetProject.activeChatId || null,
                mtdadaAppearance: restoredAppearance,
                backgroundMode: targetProject.backgroundMode || DEFAULT_MTDADA_BACKGROUND_MODE,
                showImageInfo: targetProject.showImageInfo || false,
            };
            observedContentRef.current = snapshot;
            chatSessionsRef.current = snapshot.chatSessions;
            activeChatIdRef.current = snapshot.activeChatId;
            const rawViewport = targetProject.viewport;
            const safeViewport =
                rawViewport &&
                typeof rawViewport === "object" &&
                typeof rawViewport.x === "number" &&
                Number.isFinite(rawViewport.x) &&
                typeof rawViewport.y === "number" &&
                Number.isFinite(rawViewport.y) &&
                typeof rawViewport.k === "number" &&
                Number.isFinite(rawViewport.k) &&
                rawViewport.k > 0
                    ? rawViewport
                    : { x: 0, y: 0, k: 1 };
            nodesRef.current = snapshot.nodes;
            connectionsRef.current = snapshot.connections;
            viewportRef.current = safeViewport;
            setNodes(snapshot.nodes);
            setConnections(snapshot.connections);
            setChatSessions(snapshot.chatSessions);
            setActiveChatId(snapshot.activeChatId);
            setMtdadaAppearance(snapshot.mtdadaAppearance);
            useMtdadaThemeStore.getState().setTheme(mtdadaAppearanceBaseTheme(snapshot.mtdadaAppearance, fallbackTheme));
            setBackgroundMode(snapshot.backgroundMode);
            setShowImageInfo(snapshot.showImageInfo);
            setViewport(safeViewport);
            resetHistory(snapshot);
            editorReadyRef.current = true;
            setProjectLoaded(true);
        };

        const load = async () => {
            const store = useMtdadaStore.getState();
            if (!store.openProject(projectId) && draftIntent?.id === projectId && draftIntent.scope === getActiveUserScope() && typeof draftIntent.title === "string") {
                store.createDraftProject(draftIntent.title, projectId);
            }
            const draft = store.getDraftProject(projectId);
            if (draft) {
                applyRestoredProject(draft);
                return;
            }
            const cachedProject = store.projects.find((p) => p.id === projectId);
            if (cachedProject) {
                // 本地已有该画布的持久化缓存：先以本地数据秒开渲染，彻底消除白屏与等待
                applyRestoredProject(cachedProject);
            }
            const loadedProject = await waitForMtdadaSync(loadMtdadaProjectForEditing(projectId, { onLoad: applyRestoredProject }));
            if (cancelled) return;
            if (!loadedProject) {
                if (!cachedProject) navigate(workspacePath("/mtdada"), { replace: true });
                return;
            }
            const project = useMtdadaStore.getState().projects.find((p) => p.id === projectId) || loadedProject;

            // 画布媒体由节点自己的视口观察器按需加载；打开时遍历并解析全部节点会让大画布形成 N+1 资源读取。
            void hydrateAssistantImages(project.chatSessions || [])
                .then((hydratedSessions) => {
                    if (!cancelled)
                        setChatSessions((current) => {
                            const merged = mergeHydratedSessions(current, hydratedSessions);
                            if (observedContentRef.current?.chatSessions === current) observedContentRef.current = { ...observedContentRef.current, chatSessions: merged };
                            return merged;
                        });
                })
                .catch(() => {
                    if (!cancelled) message.warning(translate("mtdadaPage.lifecycle.assistantAssetsRestoreFailed"));
                });
        };
        void load()
            .then(() => {
                if (cancelled) return;
            })
            .catch((error) => {
                if (cancelled) return;
                useSyncProgressStore.getState().setProjectProgress(projectId, {
                    phase: "pending",
                    errorKind: "network",
                    message: error instanceof Error ? translate("mtdadaPage.lifecycle.syncFailedWithReason", { error: error.message }) : translate("mtdadaPage.lifecycle.syncFailed"),
                });
                // A cached editor may have become ready during this very load.
                // Do not cover it with the cold-start error screen.
                if (editorReadyRef.current) setLoadError("");
                else setLoadError(error instanceof Error ? error.message : translate("mtdadaPage.lifecycle.loadFailed"));
            });
        return () => {
            cancelled = true;
        };
    }, [hydrated, sessionHydrated, loadAttempt, message, navigate, openProject, projectId, resetHistory, setActiveChatId, setBackgroundMode, setMtdadaAppearance, setChatSessions, setConnections, setNodes, setShowImageInfo, setViewport]);

    useEffect(() => {
        setAddedSkills([]);
        if (!projectLoaded || !canUseSkills) return;
        let cancelled = false;
        listAddedSkills()
            .then(({ skills }) => {
                if (!cancelled) setAddedSkills(skills);
            })
            .catch(() => {
                if (!cancelled) setAddedSkills([]);
            });
        return () => {
            cancelled = true;
        };
    }, [projectLoaded, canUseSkills, userId]);

    useEffect(
        () =>
            subscribeAgentMtdadaRefresh((project, previous, source) => {
                if (!projectLoaded || project.id !== projectId) return;
                if (source === "sync") {
                    const fallbackTheme = useMtdadaThemeStore.getState().theme;
                    const editor = {
                        ...(previous || project),
                        nodes: nodesRef.current,
                        connections: connectionsRef.current,
                        chatSessions: chatSessionsRef.current,
                        activeChatId: activeChatIdRef.current,
                        appearance: mtdadaAppearance,
                        backgroundMode,
                        showImageInfo,
                    };
                    const merged = previous ? rebaseMtdadaLocalEdits(previous, project, editor) : project;
                    // 素材绑定的修复由同步服务改写，编辑器不感知；媒体未变时直接采纳，
                    // 避免旧 assetId 在下次本地持久化时又写回云端。
                    const mergedNodes = adoptServerMediaAssetBindings(project, merged.nodes);
                    const appearance = merged.appearance ? normalizeMtdadaAppearance(merged.appearance, fallbackTheme) : mtdadaAppearanceForTheme(fallbackTheme);
                    const snapshot: MtdadaHistorySnapshot = {
                        nodes: mergedNodes,
                        connections: merged.connections,
                        chatSessions: merged.chatSessions || [],
                        activeChatId: merged.activeChatId || null,
                        mtdadaAppearance: appearance,
                        backgroundMode: merged.backgroundMode || DEFAULT_MTDADA_BACKGROUND_MODE,
                        showImageInfo: merged.showImageInfo || false,
                    };
                    observedContentRef.current = {
                        ...snapshot,
                        nodes: project.nodes,
                        connections: project.connections,
                        chatSessions: project.chatSessions || [],
                        activeChatId: project.activeChatId || null,
                        mtdadaAppearance: project.appearance ? normalizeMtdadaAppearance(project.appearance, fallbackTheme) : mtdadaAppearanceForTheme(fallbackTheme),
                        backgroundMode: project.backgroundMode || DEFAULT_MTDADA_BACKGROUND_MODE,
                        showImageInfo: project.showImageInfo || false,
                    };
                    nodesRef.current = snapshot.nodes;
                    connectionsRef.current = snapshot.connections;
                    chatSessionsRef.current = snapshot.chatSessions;
                    activeChatIdRef.current = snapshot.activeChatId;
                    setNodes(snapshot.nodes);
                    setConnections(snapshot.connections);
                    setChatSessions(snapshot.chatSessions);
                    setActiveChatId(snapshot.activeChatId);
                    setMtdadaAppearance(snapshot.mtdadaAppearance);
                    setBackgroundMode(snapshot.backgroundMode);
                    setShowImageInfo(snapshot.showImageInfo);
                    setLoadError("");
                    return;
                }
                // Merge only server-changed fields so dragging/editing other nodes can
                // continue while Agent media tasks complete. Same-field conflicts fail.
                const merged = previous ? mergeAgentMtdadaEditor(previous, project, nodesRef.current, connectionsRef.current) : project;
                if (observedContentRef.current) {
                    const observed = observedContentRef.current;
                    // Advance only the observed server fields; edits in live refs still
                    // differ from this baseline and must be persisted by the effect below.
                    const baseline = previous ? mergeAgentMtdadaEditor(previous, project, observed.nodes, observed.connections) : project;
                    observedContentRef.current = { ...observed, nodes: baseline.nodes, connections: baseline.connections };
                }
                // 在新节点第一次渲染之前登记入场顺序，节点挂载时直接带着错开的延迟出现。
                const knownNodeIds = new Set(nodesRef.current.map((node) => node.id));
                const knownConnectionIds = new Set(connectionsRef.current.map((connection) => connection.id));
                markAgentMtdadaEntrance(
                    merged.nodes.filter((node) => !knownNodeIds.has(node.id)).map((node) => node.id),
                    merged.connections.filter((connection) => !knownConnectionIds.has(connection.id)).map((connection) => connection.id),
                );
                nodesRef.current = merged.nodes;
                connectionsRef.current = merged.connections;
                setNodes(merged.nodes);
                setConnections(merged.connections);
                const focus = agentMtdadaFocusTargets(previous, project);
                if (focus) {
                    // 镜头跟随编辑器里的实际位置：用户可能正拖着其中某个节点。
                    const liveById = new Map(merged.nodes.map((node) => [node.id, node]));
                    const nodes = focus.nodes.map((node) => liveById.get(node.id)).filter((node): node is MtdadaNodeData => Boolean(node));
                    if (nodes.length) setAgentFocus({ projectId: project.id, focus: { ...focus, nodes } });
                }
            }),
        [
            projectId,
            projectLoaded,
            nodesRef,
            connectionsRef,
            chatSessionsRef,
            activeChatIdRef,
            mtdadaAppearance,
            backgroundMode,
            showImageInfo,
            setNodes,
            setConnections,
            setChatSessions,
            setActiveChatId,
            setMtdadaAppearance,
            setBackgroundMode,
            setShowImageInfo,
        ],
    );

    useEffect(() => {
        if (isDraft || !currentProject || !draftIntent) return;
        const { mtdadaDraft: _draft, ...state } = location.state;
        navigate(`${location.pathname}${location.search}${location.hash}`, { replace: true, state });
    }, [currentProject, draftIntent, isDraft, location, navigate]);

    // 新建画布在首次保存成功前没有服务端版本，提前订阅会触发无效的实时连接。
    const awaitingFirstSave = currentProject?.revision === 0;
    useEffect(() => {
        if (!projectLoaded || !sessionHydrated || isDraft || awaitingFirstSave) return;
        const scope = getActiveUserScope();
        let connected = false;
        let agentActive = false;
        // Lease maintenance must continue independently of remote notifications.
        let ticking = false;
        const tick = async () => {
            if (ticking || scope !== getActiveUserScope() || navigator.onLine === false) return;
            ticking = true;
            try {
                await mtdadaEditLeases.tick(projectId);
            } finally {
                ticking = false;
            }
        };
        const leaseTimer = setInterval(() => {
            void tick();
        }, 2000);
        void tick();
        const stop = startMtdadaSyncPolling(
            async (signal) => {
                if (scope !== getActiveUserScope()) return;
                const token = mtdadaEditLeases.statusToken(projectId);
                const status = await getMtdadaSyncStatus(projectId, signal);
                if (signal.aborted || scope !== getActiveUserScope()) return;
                agentActive = Boolean(status.agent);
                mtdadaEditLeases.status(projectId, status, token);
                const current = useMtdadaStore.getState().openProject(projectId);
                // Agent 运行时 SSE 增量会先把本地 revision 推前；轮询响应落后时不应再拉整份快照。
                if (current && (!Number.isSafeInteger(current.revision) || status.revision > current.revision!)) await refreshMtdadaAfterAgent(projectId, "sync");
            },
            undefined,
            {
                interval: () => (connected && !agentActive ? 30000 : 2000),
                listen: (wake) =>
                    subscribeMtdadaRealtime(projectId, (state, event) => {
                        const disconnected = connected && !state.connected;
                        connected = state.connected;
                        if (event === "invalidate" || disconnected) wake();
                    }),
            },
        );
        return () => {
            stop();
            clearInterval(leaseTimer);
        };
    }, [awaitingFirstSave, isDraft, projectId, projectLoaded, sessionHydrated, userId]);

    useEffect(() => {
        if (!projectLoaded || historyPausedRef.current) return;
        const snapshot = { nodes: persistentNodes, connections, chatSessions, activeChatId, mtdadaAppearance, backgroundMode, showImageInfo };
        if (!observedContentRef.current || sameMtdadaHistorySnapshot(observedContentRef.current, snapshot)) return;
        observedContentRef.current = snapshot;
        const patch = { nodes: persistentNodes, connections, chatSessions, activeChatId, appearance: mtdadaAppearance, backgroundMode, showImageInfo };
        const stored = useMtdadaStore.getState().projects.find((project) => project.id === projectId);
        // 远端结果投影到编辑器不是一次本地编辑，避免改写时间戳并触发反向保存。
        if (stored && sameMtdadaPatch(stored, patch)) return;
        updateProject(projectId, patch);
    }, [activeChatId, backgroundMode, mtdadaAppearance, chatSessions, connections, historyPausedRef, persistentNodes, projectId, projectLoaded, showImageInfo, updateProject]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
        viewportSaveTimerRef.current = setTimeout(() => {
            updateProject(projectId, { viewport: viewportRef.current });
            viewportSaveTimerRef.current = null;
        }, 500);
        return () => {
            if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
        };
    }, [projectId, projectLoaded, updateProject, viewport, viewportRef]);

    useEffect(
        () => () => {
            if (!projectLoaded) return;
            if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
            updateProject(projectId, { viewport: viewportRef.current });
        },
        [projectId, projectLoaded, updateProject, viewportRef],
    );

    const createAndOpenProject = useCallback(() => {
        trackSiteTrafficAction("new_mtdada");
        const id = useMtdadaStore.getState().createDraftProject(translate("mtdadaPage.lifecycle.defaultMtdadaName", { index: useMtdadaStore.getState().projects.length + 1 }));
        navigate(workspacePath(`/mtdada/${id}`), { state: mtdadaDraftNavigationState(id) });
    }, [message, navigate]);

    const deleteCurrentProject = useCallback(async () => {
        const drawingIds = nodesRef.current.flatMap((node) => (node.type === "drawing" && node.metadata?.drawingId ? [node.metadata.drawingId] : []));
        try {
            await deleteMtdadaProjectsWithRemoteSync([projectId]);
        } catch (error) {
            message.error(error instanceof Error ? translate("mtdadaPage.lifecycle.deleteFailedWithReason", { error: error.message }) : translate("mtdadaPage.lifecycle.deleteFailed"));
            return;
        }
        if (drawingIds.length) {
            void Promise.all(drawingIds.map((drawingId) => removeMtdadaDrawing(projectId, drawingId))).catch(() => message.warning(translate("mtdadaPage.lifecycle.drawingCacheCleanupFailed")));
        }
        cleanupAssetImages();
        navigate(workspacePath("/mtdada"));
    }, [cleanupAssetImages, message, navigate, nodesRef, projectId]);

    const renameCurrentProject = useCallback(
        (title: string) => {
            renameProject(projectId, title);
            if (useMtdadaStore.getState().getDraftProject(projectId)) return;
            // 标题是画布列表和分享入口的元数据，重命名后立即提交，避免只停留在浏览器缓存。
            void saveRemoteUserDataNow(projectId).catch((error) => {
                // 后台同步状态统一显示在同步面板，避免每次重试都打断编辑。
                void error;
            });
        },
        [message, projectId, renameProject],
    );

    const persistLocalEdits = useCallback(
        async (options: { flush?: boolean } = {}) => {
            const durableNodes = mtdadaPersistentNodes(nodesRef.current, observedContentRef.current?.nodes);
            const snapshot = { nodes: durableNodes, connections: connectionsRef.current, chatSessions, activeChatId, mtdadaAppearance, backgroundMode, showImageInfo };
            if (observedContentRef.current && !sameMtdadaHistorySnapshot(observedContentRef.current, snapshot)) {
                updateProject(projectId, {
                    nodes: durableNodes,
                    connections: connectionsRef.current,
                    chatSessions,
                    activeChatId,
                    appearance: mtdadaAppearance,
                    backgroundMode,
                    showImageInfo,
                    viewport: viewportRef.current,
                });
                observedContentRef.current = snapshot;
            }
            updateProject(projectId, { viewport: viewportRef.current });
            if (options.flush !== false) await waitForMtdadaSync(flushMtdadaStorePersistence());
        },
        [activeChatId, backgroundMode, mtdadaAppearance, chatSessions, connectionsRef, nodesRef, projectId, showImageInfo, updateProject, viewportRef],
    );

    const saveMtdadaProject = useCallback(
        async (options: { requireRemote?: boolean } = {}): Promise<boolean> => {
            try {
                await persistLocalEdits({ flush: false });
                useMtdadaStore.getState().materializeDraft(projectId);
                await waitForMtdadaSync(flushMtdadaStorePersistence());
            } catch (error) {
                console.warn("画布本地持久化暂未完成", error);
            }
            try {
                if (options.requireRemote === false) {
                    await saveRemoteUserDataNow(projectId);
                    message.success(translate("mtdadaPage.lifecycle.savedToCloud"));
                } else {
                    await prepareMtdadaForCloudAction(projectId);
                    message.success(translate("mtdadaPage.lifecycle.savedToCloud"));
                }
                return true;
            } catch (error) {
                console.warn("画布等待后台同步", error);
                return false;
            }
        },
        [message, persistLocalEdits, projectId],
    );

    const clearMtdadaFiles = useCallback(() => {
        cleanupMtdadaFiles({ projectId, nodes: [], chatSessions: [] });
    }, [cleanupMtdadaFiles, projectId]);

    return {
        loadError,
        retryLoad: () => setLoadAttempt((attempt) => attempt + 1),
        addedSkills: canUseSkills ? addedSkills : [],
        agentFocus: agentFocus?.projectId === projectId ? agentFocus.focus : null,
        clearMtdadaFiles,
        createAndOpenProject,
        currentProject,
        deleteCurrentProject,
        renameCurrentProject,
        saveMtdadaProject,
        persistLocalEdits,
        updateProject,
    };
}

function sameMtdadaHistorySnapshot(left: MtdadaHistorySnapshot, right: MtdadaHistorySnapshot) {
    return (
        left.nodes === right.nodes &&
        left.connections === right.connections &&
        left.chatSessions === right.chatSessions &&
        left.activeChatId === right.activeChatId &&
        left.mtdadaAppearance === right.mtdadaAppearance &&
        left.backgroundMode === right.backgroundMode &&
        left.showImageInfo === right.showImageInfo
    );
}

function sameMtdadaPatch(project: MtdadaProject, patch: Pick<MtdadaProject, "nodes" | "connections" | "chatSessions" | "activeChatId" | "backgroundMode" | "showImageInfo"> & { appearance: MtdadaProject["appearance"] }) {
    return (
        project.nodes === patch.nodes &&
        project.connections === patch.connections &&
        project.chatSessions === patch.chatSessions &&
        project.activeChatId === patch.activeChatId &&
        project.appearance === patch.appearance &&
        project.backgroundMode === patch.backgroundMode &&
        project.showImageInfo === patch.showImageInfo
    );
}

function mergeHydratedSessions(currentSessions: MtdadaAssistantSession[], hydratedSessions: MtdadaAssistantSession[]) {
    const hydratedById = new Map(hydratedSessions.map((session) => [session.id, session]));
    return currentSessions.map((session) => {
        const hydrated = hydratedById.get(session.id);
        if (!hydrated) return session;
        const hydratedMessages = new Map(hydrated.messages.map((message) => [message.id, message]));
        return {
            ...session,
            messages: session.messages.map((message) => {
                const hydratedMessage = hydratedMessages.get(message.id);
                if (!hydratedMessage || !message.references?.length) return message;
                const hydratedReferences = new Map((hydratedMessage.references || []).map((reference) => [reference.id, reference]));
                return {
                    ...message,
                    references: message.references.map((reference) => {
                        const hydratedReference = hydratedReferences.get(reference.id);
                        return hydratedReference ? { ...reference, dataUrl: hydratedReference.dataUrl, storageKey: hydratedReference.storageKey } : reference;
                    }),
                };
            }),
        };
    });
}
