import { MtdadaWorkspaceAssetPanel } from "./mtdada-workspace-asset-panel";
import { MtdadaWorkspaceHistoryPanel } from "./mtdada-workspace-history-panel";
import type { InsertAssetPayload } from "./asset-picker-modal";
import { useDeferredValue, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "antd";
import { PanelLeftClose, PanelLeftOpen, Layers3, Images, ListChecks, History, X } from "lucide-react";
import { searchMtdadaNodes } from "@/lib/mtdada/mtdada-node-search";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { mtdadaDockStyle } from "@/lib/mtdada/mtdada-aceternity-style";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import type { MtdadaNodeData } from "@/types/mtdada";
import type { GenerationTask } from "@/services/api/task-center";
import { useMtdadaWorkspaceTasks } from "@/pages/mtdada/use-mtdada-workspace-tasks";
import { MtdadaWorkspaceNodeListPanel } from "./mtdada-workspace-node-list-panel";
import { MtdadaWorkspaceTaskPanel } from "./mtdada-workspace-task-panel";
import "./mtdada-workspace-panel.css";

export function MtdadaWorkspacePanel({
    heading,
    projectId,
    nodes,
    selectedNodeIds,
    onClose,
    open,
    onOpen,
    onInsertAssets,
    onFocus,
    onAssets,
    onProjectAssets,
    onCancelTask,
}: {
    heading: ReactNode;
    projectId: string;
    nodes: MtdadaNodeData[];
    selectedNodeIds: Set<string>;
    onClose: () => void;
    open: boolean;
    onOpen: () => void;
    onInsertAssets: (payloads: InsertAssetPayload[]) => Promise<unknown>;
    onFocus: (id: string) => void;
    onAssets: () => void;
    onProjectAssets?: () => void;
    onCancelTask: (task: GenerationTask) => void;
}) {
    const [tab, setTab] = useState("nodes");
    const theme = mtdadaThemes[useActiveTheme()];
    const [query, setQuery] = useState("");
    const history = tab === "history";
    const deferredQuery = useDeferredValue(query);
    const config = useEffectiveConfig();
    const results = useMemo(() => (open && tab === "nodes" ? searchMtdadaNodes(nodes, deferredQuery, nodes.length, config) : []), [open, tab, nodes, deferredQuery, config]);
    const toggleRef = useRef<HTMLButtonElement>(null);
    const closePanel = () => {
        onClose();
        toggleRef.current?.focus();
    };
    const markPointer = (event: PointerEvent<HTMLElement>) => {
        event.currentTarget.dataset.inputModality = "pointer";
    };
    const markKeyboard = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === "Tab" || event.key === "Enter" || event.key === " ") event.currentTarget.dataset.inputModality = "keyboard";
    };
    const tasks = useMtdadaWorkspaceTasks(projectId, open && (tab === "tasks" || history));
    const content = (
        <div className="mtdada-workspace-panel relative flex h-full min-h-0 flex-col text-foreground" data-mtdada-wheel-scroll>
            <button className="mtdada-workspace-close" type="button" aria-label="关闭工作区" onClick={closePanel}>
                <X className="size-4" />
            </button>
            {tab === "nodes" && <MtdadaWorkspaceNodeListPanel nodes={nodes} config={config} results={results} query={query} deferredQuery={deferredQuery} selectedNodeIds={selectedNodeIds} onQueryChange={setQuery} onFocus={onFocus} />}
            {tab === "assets" && <MtdadaWorkspaceAssetPanel onInsert={onInsertAssets} onManage={onAssets} onProjectAssets={onProjectAssets} />}
            {(tab === "tasks" || history) && (
                <>
                    {tasks.error ? (
                        <div role="alert" className="p-4">
                            任务加载失败。<Button onClick={() => void tasks.refetch()}>重试</Button>
                        </div>
                    ) : tasks.loading ? (
                        <p className="p-4">正在加载任务…</p>
                    ) : history ? (
                        <MtdadaWorkspaceHistoryPanel tasks={tasks.allTasks} refreshing={tasks.refreshing} onRefresh={() => void tasks.refetch()} onCancelTask={onCancelTask} />
                    ) : (
                        <MtdadaWorkspaceTaskPanel
                            tasks={history ? tasks.allTasks : tasks.tasks.filter((t) => t.status === "queued" || t.status === "running")}
                            refreshing={tasks.refreshing}
                            onRefresh={() => void tasks.refetch()}
                            onCancelTask={onCancelTask}
                        />
                    )}
                </>
            )}
        </div>
    );
    const entries = [
        { id: "nodes", label: "节点", icon: Layers3 },
        { id: "assets", label: "素材库", icon: Images },
        { id: "tasks", label: "任务", icon: ListChecks },
        { id: "history", label: "历史", icon: History },
    ];
    return (
        <div
            className={`mtdada-workspace-corner${open ? " is-expanded" : ""}`}
            style={{ ...mtdadaDockStyle(theme), background: undefined, boxShadow: undefined, "--mtdada-workspace-base": theme.node.panel, "--mtdada-workspace-outline": theme.toolbar.border } as CSSProperties}
            data-mtdada-no-zoom
            onWheel={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
        >
            {heading}
            <div
                className="mtdada-workspace-shell"
                onKeyDown={(event) => {
                    if (open && event.key === "Escape" && !event.defaultPrevented) {
                        event.stopPropagation();
                        closePanel();
                    }
                }}
            >
                <nav className="mtdada-workspace-rail" aria-label="画布工作区菜单" data-mtdada-wheel-scroll>
                    <div className="mtdada-workspace-rail-items">
                        {entries.map(({ id, label, icon: Icon }) => (
                            <button
                                key={id}
                                type="button"
                                className="mtdada-workspace-rail-button"
                                title={open && tab === id ? `收起${label}` : `打开${label}`}
                                aria-pressed={open && tab === id}
                                aria-expanded={open && tab === id}
                                aria-controls={open && tab === id ? "mtdada-workspace-details" : undefined}
                                onPointerDown={markPointer}
                                onKeyDown={markKeyboard}
                                onClick={() => {
                                    if (open && tab === id) onClose();
                                    else {
                                        setTab(id);
                                        onOpen();
                                    }
                                }}
                            >
                                <Icon />
                                <span>{label}</span>
                            </button>
                        ))}
                    </div>
                    <span className="mtdada-workspace-rail-divider" aria-hidden />
                    <button
                        ref={toggleRef}
                        className="mtdada-workspace-rail-button mtdada-workspace-rail-toggle"
                        type="button"
                        onClick={open ? onClose : onOpen}
                        onPointerDown={markPointer}
                        onKeyDown={markKeyboard}
                        aria-expanded={open}
                        aria-controls={open ? "mtdada-workspace-details" : undefined}
                        aria-label={open ? "折叠面板" : "展开面板"}
                        title={open ? "收起面板，扩大画布" : "展开工作区面板"}
                    >
                        {open ? <PanelLeftClose /> : <PanelLeftOpen />}
                        <span>{open ? "收起" : "展开"}</span>
                    </button>
                </nav>
                {open ? (
                    <aside id="mtdada-workspace-details" className="min-h-0 min-w-0 flex-1" aria-label="画布工作区">
                        {content}
                    </aside>
                ) : null}
            </div>
        </div>
    );
}
