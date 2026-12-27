import { workspacePath } from "@/lib/workspace-routes";
import { migrateMtdadaNodeModel } from "@/lib/mtdada/migrate-mtdada-node-model";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { App, Button, Dropdown } from "antd";
import { ArrowDownAZ, Clock3, Download, FileUp, History, ListFilter, LoaderCircle, Plus } from "lucide-react";
import { ListSearchInput } from "@/components/ui/base/list-search-input";

import { CollectionGrid, PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { CollectionToolbar } from "@/components/layout/collection-toolbar";
import { WorkspaceErrorState, WorkspaceLoadingState, WorkspaceNoResultsState, WorkspaceState } from "@/components/layout/workspace-state";

import { readZip } from "@/lib/zip";
import { setMediaBlob } from "@/services/file-storage";
import { setImageBlob } from "@/services/image-storage";
import { MtdadaFolderCard } from "@/components/mtdada/mtdada-folder-card";
import { MtdadaHistoryDrawer } from "@/components/mtdada/mtdada-history-drawer";
import type { MtdadaExportFile } from "@/types/mtdada-export";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import { mtdadaDraftNavigationState, flushMtdadaStorePersistence, useMtdadaStore } from "@/stores/mtdada/use-mtdada-store";
import { useMtdadaUiStore } from "@/stores/mtdada/use-mtdada-ui-store";
import { useMtdadaTransferStore } from "@/stores/mtdada/use-mtdada-transfer-store";
import { useMtdadaExport } from "@/components/mtdada/use-mtdada-export";
import { resetGenerationTaskMetadata } from "@/lib/mtdada/mtdada-task-state";
import { saveMtdadaDrawing, type MtdadaDrawingRenderDraft } from "@/lib/mtdada/mtdada-drawing-storage";
import { hasRemoteUserDataSyncSession, loadMtdadaProjectForEditing, scheduleRemoteUserDataSync } from "@/services/user-data-sync";
import { listRemoteMtdadaProjectsPage, type MtdadaLibrarySummary } from "@/services/api/user-data";
import { useUserStore } from "@/stores/use-user-store";
import { loadMtdadaProjectPage } from "@/lib/workspace-route-modules";
import { resourceFileUrl, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import { primeResourceBlobCache } from "@/services/resource-blob-cache";
import { useSyncProgressStore } from "@/stores/use-sync-progress-store";
import { ensureMtdadaNodeAsset } from "@/services/project-asset-sync";
import { useAppearanceStore } from "@/stores/use-appearance-store";
import { trackSiteTrafficAction } from "@/services/site-traffic";

const MtdadaDeleteProjectsDialog = lazy(() => import("@/components/mtdada/mtdada-delete-projects-dialog").then((module) => ({ default: module.MtdadaDeleteProjectsDialog })));

export default function MtdadaPage() {
    const { message } = App.useApp();
    const { exporting, exportProjects, canTransfer, transferHint } = useMtdadaExport();
    const brandName = useAppearanceStore((state) => state.appearance.brandName);
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const inputRef = useRef<HTMLInputElement>(null);
    const autoOpenRef = useRef(false);
    const [keyword, setKeyword] = useState("");
    const [sort, setSort] = useState<"updated" | "name" | "nodes">("updated");
    const loadMoreRef = useRef<HTMLDivElement>(null);
    const [loadedProjectCount, setLoadedProjectCount] = useState(50);
    const [openingProjectId, setOpeningProjectId] = useState("");
    const openingProjectIdRef = useRef("");
    const hydrated = useMtdadaStore((state) => state.hydrated);
    const localProjects = useMtdadaStore((state) => state.projects);
    const userId = useUserStore((state) => state.user?.id);
    const sessionHydrated = useUserStore((state) => state.hydrated);
    const [debouncedKeyword, setDebouncedKeyword] = useState("");
    useEffect(() => {
        const timer = window.setTimeout(() => setDebouncedKeyword(keyword.trim()), 250);
        return () => window.clearTimeout(timer);
    }, [keyword]);
    const libraryQuery = useInfiniteQuery({
        queryKey: ["mtdada-library", userId, sort, debouncedKeyword],
        queryFn: ({ pageParam, signal }) => listRemoteMtdadaProjectsPage({ page: pageParam, pageSize: 40, sort, query: debouncedKeyword, signal }),
        initialPageParam: 1,
        getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
        placeholderData: (previousData, previousQuery) => (sessionHydrated && previousQuery?.queryKey[1] === userId ? keepPreviousData(previousData) : undefined),
        staleTime: 60_000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        enabled: Boolean(userId) && sessionHydrated,
    });
    const localSummaries = useMemo<MtdadaLibrarySummary[]>(() => {
        const list = localProjects.map((project) => ({
            ...project,
            nodeCount: project.nodes.length,
            previewNodes: project.nodes.filter((node) => node.type === MtdadaNodeType.Image || node.type === MtdadaNodeType.Video).slice(0, 4),
        }));
        list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        return list;
    }, [localProjects]);
    const projects = useMemo<MtdadaLibrarySummary[]>(() => {
        // 登录后的列表由服务端筛选和分页，本机缓存不能冒充查询结果。
        if (userId) return sessionHydrated ? (libraryQuery.data?.pages.flatMap((page) => page.projects) ?? []) : [];
        return sessionHydrated && hydrated ? localSummaries : [];
    }, [libraryQuery.data, localSummaries, userId, sessionHydrated, hydrated]);
    const totalProjects = userId ? (libraryQuery.data?.pages[0]?.total ?? 0) : projects.length;
    const importProject = useMtdadaStore((state) => state.importProject);
    const selectedIds = useMtdadaUiStore((state) => state.selectedProjectIds);
    const deleteDialogOpen = useMtdadaUiStore((state) => state.deleteProjectIds.length > 0);
    const setDeleteIds = useMtdadaUiStore((state) => state.setDeleteProjectIds);
    const [historyOpen, setHistoryOpen] = useState(false);

    const mode = searchParams.get("mode");
    const agentMode = mode === "new" || mode === "recent" || mode === "choose";
    const handoffMode = mode === "handoff";
    const forwardedQuery = agentMode || handoffMode || searchParams.get("agent") === "1" ? `?${searchParams.toString()}` : "";
    const preloadProject = useCallback(() => {
        void loadMtdadaProjectPage().catch(() => undefined);
    }, []);
    const enterProject = useCallback(
        (id: string) => {
            if (openingProjectIdRef.current) return;
            openingProjectIdRef.current = id;
            setOpeningProjectId(id);
            preloadProject();
            window.requestAnimationFrame(() => navigate(workspacePath(`/mtdada/${id}${forwardedQuery}`), { state: mtdadaDraftNavigationState(id) }));
        },
        [forwardedQuery, navigate, preloadProject],
    );
    const createAndEnter = () => {
        trackSiteTrafficAction("new_mtdada");
        const id = useMtdadaStore.getState().createDraftProject(`自由画布 ${projects.length + 1}`);
        enterProject(id);
    };
    const filteredProjects = useMemo(() => {
        if (userId) return projects;
        const query = keyword.trim().toLowerCase();
        const values = query ? projects.filter((project) => project.title.toLowerCase().includes(query)) : [...projects];
        values.sort((a, b) => (sort === "name" ? a.title.localeCompare(b.title, "zh-CN") : sort === "nodes" ? b.nodeCount - a.nodeCount : new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()));
        return values;
    }, [keyword, projects, sort, userId]);
    const visibleProjects = userId ? filteredProjects : filteredProjects.slice(0, loadedProjectCount);
    const hasRenderableProjects = visibleProjects.length > 0;
    const hasMore = userId ? libraryQuery.hasNextPage : visibleProjects.length < filteredProjects.length;
    const sortLabel = sort === "name" ? "按名称" : sort === "nodes" ? "按节点" : "最近更新";
    const sortItems = [
        { key: "updated", label: "最近更新", icon: <Clock3 className="size-3.5" /> },
        { key: "name", label: "按名称", icon: <ArrowDownAZ className="size-3.5" /> },
        { key: "nodes", label: "按节点数量", icon: <ListFilter className="size-3.5" /> },
    ];
    useEffect(() => {
        setLoadedProjectCount(50);
    }, [keyword, sort]);
    useEffect(() => {
        const node = loadMoreRef.current;
        if (!node || !hasMore) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (!entry?.isIntersecting) return;
                if (userId) {
                    if (!libraryQuery.isFetchingNextPage && !libraryQuery.isFetchNextPageError) void libraryQuery.fetchNextPage();
                } else setLoadedProjectCount((count) => Math.min(count + 50, filteredProjects.length));
            },
            { rootMargin: "600px" },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [filteredProjects.length, visibleProjects.length, hasMore, userId, libraryQuery.fetchNextPage, libraryQuery.isFetchingNextPage, libraryQuery.isFetchNextPageError]);
    const exportSelected = async () => {
        await exportProjects(async () => {
            const selected = [];
            for (const id of selectedIds) {
                const project = await loadMtdadaProjectForEditing(id);
                if (!project) throw new Error("画布不存在，无法导出");
                selected.push(project);
            }
            return selected;
        }, `${brandName}画布-${selectedIds.length}个画布`);
    };
    const importMtdada = async (file?: File) => {
        if (file) useMtdadaTransferStore.getState().openImport({ file });
        if (inputRef.current) inputRef.current.value = "";
    };

    useEffect(() => {
        if (!hydrated || !sessionHydrated || (userId && !libraryQuery.isSuccess) || autoOpenRef.current || (mode !== "new" && mode !== "recent" && mode !== "handoff")) return;
        autoOpenRef.current = true;
        if (mode === "recent" && projects[0]?.id) {
            enterProject(projects[0].id);
            return;
        }
        const id = useMtdadaStore.getState().createDraftProject(`自由画布 ${projects.length + 1}`);
        enterProject(id);
    }, [hydrated, message, mode, projects, sessionHydrated, userId, libraryQuery.isSuccess]);

    if (hydrated && !libraryQuery.isError && (mode === "new" || mode === "recent" || mode === "handoff")) return <main className="flex h-full items-center justify-center bg-background text-sm text-stone-500">正在打开画布...</main>;

    return (
        <WorkspacePage className="studio-collection-page">
            <div className="studio-band">
                <PageHeader
                    title="自由画布"
                    description="把镜头、素材和想法留在同一张画布里。"
                    meta={<span className="app-projects-header-meta">{totalProjects} 个</span>}
                    actions={
                        <div className="collection-header-actions">
                            <Button type="primary" disabled={!hydrated} icon={<Plus />} onClick={createAndEnter}>
                                新建画布
                            </Button>
                            <Button disabled={!hydrated || !canTransfer} title={transferHint} icon={<FileUp />} onClick={() => useMtdadaTransferStore.getState().openImport({})}>
                                导入
                            </Button>
                        </div>
                    }
                />

                <CollectionToolbar
                    label="画布浏览工具"
                    active={Boolean(keyword || sort !== "updated")}
                    onReset={() => {
                        setKeyword("");
                        setSort("updated");
                    }}
                    trailing={
                        <Button type="text" icon={<History />} onClick={() => setHistoryOpen(true)}>
                            创作历史
                        </Button>
                    }
                >
                    <ListSearchInput value={keyword} placeholder="搜索画布" aria-label="搜索画布" onValueChange={setKeyword} />
                    <Dropdown trigger={["click"]} placement="bottomLeft" menu={{ items: sortItems, selectedKeys: [sort], onClick: ({ key }) => setSort(key as typeof sort) }}>
                        <Button icon={sort === "updated" ? <Clock3 /> : sort === "name" ? <ArrowDownAZ /> : <ListFilter />} aria-label="画布排序">
                            {sortLabel}
                        </Button>
                    </Dropdown>
                </CollectionToolbar>
            </div>

            <div className="collection-content">
                {selectedIds.length ? (
                    <div className="collection-selection-bar">
                        <strong className="mr-auto font-medium">已选 {selectedIds.length} 个画布</strong>
                        <Button size="small" disabled={!hydrated || !canTransfer} title={transferHint} loading={exporting} icon={<Download className="size-3.5" />} onClick={() => void exportSelected()}>
                            导出
                        </Button>
                        <Button size="small" danger disabled={!hydrated} onClick={() => setDeleteIds(selectedIds)}>
                            删除
                        </Button>
                    </div>
                ) : null}

                {userId && libraryQuery.isError && !hasRenderableProjects ? (
                    <WorkspaceErrorState compact title="画布列表读取失败" description={libraryQuery.error instanceof Error ? libraryQuery.error.message : "请检查网络后重试。"} actionLabel="重试" onRetry={() => void libraryQuery.refetch()} />
                ) : !hydrated || (userId && libraryQuery.isPending && !hasRenderableProjects) ? (
                    <WorkspaceLoadingState label="正在恢复画布" detail="读取本地缓存与账号同步状态" />
                ) : visibleProjects.length ? (
                    <>
                        <CollectionGrid className={`mtdada-collection-grid${libraryQuery.isFetching && !libraryQuery.isPlaceholderData ? " is-stale" : ""}`}>
                            {visibleProjects.map((project) => (
                                <MtdadaFolderCard key={project.id} project={project} onClick={() => enterProject(project.id)} onPrefetch={preloadProject} opening={openingProjectId === project.id} />
                            ))}
                        </CollectionGrid>
                        {libraryQuery.isError ? (
                            <p role="status" className="mt-3 text-center text-xs text-foreground/55">
                                {libraryQuery.error instanceof Error ? libraryQuery.error.message : "正在显示上次缓存的画布列表"}
                            </p>
                        ) : null}
                    </>
                ) : keyword ? (
                    <WorkspaceNoResultsState
                        icon="mtdada"
                        query={keyword}
                        onClear={() => {
                            setKeyword("");
                        }}
                    />
                ) : (
                    <WorkspaceState
                        icon="mtdada"
                        title="让第一个想法落在画布上"
                        description="图片、分镜和灵感，都可以在这里自由组织。"
                        action={
                            <Button type="primary" icon={<Plus />} disabled={!hydrated} title={hydrated ? undefined : "正在恢复本地画布，完成后可新建"} onClick={createAndEnter}>
                                新建画布
                            </Button>
                        }
                    />
                )}
                {/* 无限滚动哨兵：只在加载中显示安静的 spinner、失败时给重试；全部加载后不再输出总数文案。 */}
                {hydrated && visibleProjects.length && (hasMore || libraryQuery.isFetchNextPageError) ? (
                    <div ref={loadMoreRef} className="library-load-more" aria-live="polite" aria-busy={libraryQuery.isFetchingNextPage}>
                        {libraryQuery.isFetchNextPageError ? (
                            <Button onClick={() => void libraryQuery.fetchNextPage()}>加载失败，重试</Button>
                        ) : libraryQuery.isFetchingNextPage ? (
                            <LoaderCircle className="size-4 animate-spin" role="img" aria-label="正在加载更多画布" />
                        ) : null}
                    </div>
                ) : null}
            </div>

            <input ref={inputRef} type="file" accept="application/zip,.zip" className="hidden" onChange={(event) => void importMtdada(event.target.files?.[0])} />
            <MtdadaHistoryDrawer open={historyOpen} onClose={() => setHistoryOpen(false)} />
            {deleteDialogOpen ? (
                <Suspense fallback={null}>
                    <MtdadaDeleteProjectsDialog />
                </Suspense>
            ) : null}
        </WorkspacePage>
    );
}
