import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createMtdadaTransferHistory } from "@/lib/mtdada/mtdada-transfer-history";
import { mtdadaAppearanceForTheme } from "@/lib/mtdada/mtdada-appearance";
import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";
import type { MtdadaNodeData } from "@/types/mtdada";
import type { MtdadaHistorySnapshot } from "@/pages/mtdada/use-mtdada-history";

const dom = new Window({ url: "http://localhost/" });
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Node: dom.Node, IS_REACT_ACT_ENVIRONMENT: true }))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
const React = await import("react");
const { act } = React;
const { createRoot } = await import("react-dom/client");
const { useMtdadaHistory } = await import("@/pages/mtdada/use-mtdada-history");
afterAll(() => dom.happyDOM.abort());

test.each(["reset", "discard-future", "evict-past"])("%s 清理已经无法撤销或重做的附属文档", async (mode) => {
    let nodes: MtdadaNodeData[] = [];
    let project = { previsScenes: [] } as unknown as MtdadaProject;
    const scene = { id: "imported" } as MtdadaProject["previsScenes"][number];
    const frame = { id: "frame", metadata: { transferGroup: { nodeIds: [], sceneIds: [scene.id], clipIds: [], trackIds: [] } } } as unknown as MtdadaNodeData;
    const apply = createMtdadaTransferHistory(
        () => project,
        (patch) => {
            project = { ...project, ...patch };
        },
    );
    const retain = (ids: ReadonlySet<string>) => apply.retain(ids);
    const base = { connections: [], chatSessions: [], activeChatId: null, mtdadaAppearance: mtdadaAppearanceForTheme("light"), backgroundMode: "dots", showImageInfo: false } satisfies Omit<MtdadaHistorySnapshot, "nodes">;
    let history!: ReturnType<typeof useMtdadaHistory>;
    const noop = () => {};
    function Harness() {
        history = useMtdadaHistory({
            ...base,
            nodes,
            projectLoaded: true,
            onApplyNodeHistory: apply,
            onRetainNodeHistory: retain,
            setNodes: (next) => {
                nodes = typeof next === "function" ? next(nodes) : next;
            },
            setConnections: noop,
            setChatSessions: noop,
            setActiveChatId: noop,
            applyMtdadaAppearance: noop,
            setBackgroundMode: noop,
            setShowImageInfo: noop,
            setSelectedNodeIds: noop,
            setSelectedConnectionId: noop,
            setContextMenu: noop,
        });
        return null;
    }
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const render = async () => {
        await act(async () => {
            root.render(<Harness />);
        });
    };
    const change = async (next: MtdadaNodeData[]) => {
        nodes = next;
        await render();
        await act(async () => history.commitHistoryNow());
    };
    const travel = async (direction: "undoMtdada" | "redoMtdada") => {
        await act(async () => {
            history[direction]();
            await new Promise((resolve) => setTimeout(resolve, 5));
        });
        await render();
    };
    try {
        await render();
        await act(async () => history.resetHistory({ ...base, nodes }));
        project = { ...project, previsScenes: [scene] };
        await change([frame]);
        await travel("undoMtdada");
        expect(project.previsScenes).toEqual([]);
        await travel("redoMtdada");
        expect(project.previsScenes).toEqual([scene]);
        if (mode === "evict-past") {
            await change([]);
            await travel("undoMtdada");
            await travel("redoMtdada");
            for (let i = 0; i < 51; i++) await change([{ id: "marker", title: String(i) } as MtdadaNodeData]);
        } else {
            await travel("undoMtdada");
            if (mode === "reset") await act(async () => history.resetHistory({ ...base, nodes }));
            else await change([{ id: "marker" } as MtdadaNodeData]);
        }
        // 已淘汰的帧即使再次出现，也不能从旧撤销缓存带回附属工程文档。
        apply([], [frame]);
        expect(project.previsScenes).toEqual([]);
    } finally {
        await act(async () => root.unmount());
        host.remove();
    }
});
