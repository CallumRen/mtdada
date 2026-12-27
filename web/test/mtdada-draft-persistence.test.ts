import { afterEach, beforeEach, expect, test } from "bun:test";
import localforage from "localforage";
import { setActiveUserScope } from "@/lib/user-scope";
import { apiClient } from "@/services/api/request";
import { buildMtdadaOperations, deleteMtdadaProjectsWithRemoteSync, loadMtdadaProjectForEditing, prepareMtdadaForCloudAction, resetRemoteUserDataSync, syncRemoteUserData } from "@/services/user-data-sync";
import { mtdadaDraftNavigationState, flushMtdadaStorePersistence, useMtdadaStore, withMtdadaStorePersistenceSuppressed } from "@/stores/mtdada/use-mtdada-store";
import { flushAssetStorePersistence, useAssetStore } from "@/stores/use-asset-store";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

const originalWindow = globalThis.window;
const originalAdapter = apiClient.defaults.adapter;
const originalGet = localforage.getItem;
const originalSet = localforage.setItem;
const originalRemove = localforage.removeItem;
const disk = new Map<string, unknown>();
const local = new Map<string, string>();
let writes = 0;
let requests: string[] = [];
let sequence = 0;
let scope: string;
const node = (id: string, metadata: MtdadaNodeData["metadata"] = {}): MtdadaNodeData => ({ id, type: MtdadaNodeType.Text, title: `${id}.txt`, position: { x: 0, y: 0 }, width: 200, height: 100, metadata });

beforeEach(async () => {
    resetRemoteUserDataSync();
    disk.clear();
    local.clear();
    requests = [];
    scope = `mtdada-draft-test-${++sequence}`;
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: {
            setTimeout: () => 1,
            clearTimeout: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            localStorage: {
                getItem: (key: string) => local.get(key) ?? null,
                setItem: (key: string, value: string) => local.set(key, value),
                removeItem: (key: string) => local.delete(key),
                key: (index: number) => [...local.keys()][index] ?? null,
                get length() {
                    return local.size;
                },
            },
        },
    });
    localforage.getItem = (async (key: string) => disk.get(key) ?? null) as typeof localforage.getItem;
    localforage.setItem = (async (key: string, value: unknown) => {
        writes += 1;
        disk.set(key, value);
        return value;
    }) as typeof localforage.setItem;
    localforage.removeItem = async (key: string) => {
        disk.delete(key);
    };
    setActiveUserScope(scope);
    withMtdadaStorePersistenceSuppressed(() => useMtdadaStore.setState({ projects: [], drafts: {} }));
    useAssetStore.setState({ assets: [] });
    await useMtdadaStore.persist.rehydrate();
    await flushMtdadaStorePersistence();
    await flushAssetStorePersistence();
    writes = 0;
    apiClient.defaults.adapter = async (config) => {
        requests.push(`${config.method} ${config.url}`);
        if (config.url !== "/user-data/snapshot") throw new Error(`Unexpected request: ${config.url}`);
        return { config, status: 200, statusText: "OK", headers: {}, data: { code: 0, data: { projects: [], assets: [] }, msg: "ok" } };
    };
});

afterEach(async () => {
    await flushMtdadaStorePersistence();
    await flushAssetStorePersistence();
    resetRemoteUserDataSync();
    apiClient.defaults.adapter = originalAdapter;
    localforage.getItem = originalGet;
    localforage.setItem = originalSet;
    localforage.removeItem = originalRemove;
    Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
});

test("opening, panning, zooming and empty assistant sessions never write a draft", async () => {
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject("Untitled");
    expect((await loadMtdadaProjectForEditing(id))?.id).toBe(id);
    store.updateProject(id, { viewport: { x: 100, y: -50, k: 2 }, backgroundMode: "dots", chatSessions: [{ id: "chat", title: "Chat", messages: [], createdAt: "2026-01-01", updatedAt: "2026-01-01" }] });
    await flushMtdadaStorePersistence();
    expect(useMtdadaStore.getState().projects).toHaveLength(0);
    expect(writes).toBe(0);
    expect(requests).toEqual([]);
    expect([...local.keys()].some((key) => key.includes("mtdada_store_journal"))).toBe(false);
});

test("failed, cancelled and still-pending uploads do not materialize an empty mtdada", async () => {
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject();
    store.updateProject(id, { nodes: [node("pending", { fileUpload: "uploading" })] });
    store.updateProject(id, { nodes: [node("pending", { fileUpload: "error" })] });
    store.updateProject(id, { nodes: [] });
    await flushMtdadaStorePersistence();
    expect(store.getDraftProject(id)?.nodes).toHaveLength(0);
    expect(useMtdadaStore.getState().projects).toHaveLength(0);
    expect(writes).toBe(0);
    await deleteMtdadaProjectsWithRemoteSync([id]);
    expect(store.openProject(id)).toBeNull();
    expect(requests).toEqual([]);
});

test("browser-history refresh intent recreates only the same in-memory draft ID", async () => {
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject("剧本.v2.md");
    const intent = mtdadaDraftNavigationState(id)!;
    withMtdadaStorePersistenceSuppressed(() => useMtdadaStore.setState({ drafts: {} }));
    await useMtdadaStore.persist.rehydrate();
    expect(useMtdadaStore.getState().projects).toHaveLength(0);
    expect(store.createDraftProject(intent.mtdadaDraft.title, intent.mtdadaDraft.id)).toBe(id);
    expect(store.openProject(id)?.title).toBe("剧本.v2.md");
    expect(writes).toBe(0);
});

test("concurrent successful operations and first-save retries share one ID and survive rehydrate", async () => {
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject("创作");
    await Promise.all(
        ["one", "two"].map(async (key) => {
            await Promise.resolve();
            store.updateProject(id, { nodes: [...store.openProject(id)!.nodes, node(key, { content: key })] });
            store.materializeDraft(id);
        }),
    );
    await flushMtdadaStorePersistence();
    expect(store.getDraftProject(id)).toBeNull();
    expect(useMtdadaStore.getState().projects.map((project) => project.id)).toEqual([id]);
    expect(buildMtdadaOperations(undefined, store.openProject(id)!)[0]).toMatchObject({ type: "create_mtdada", id });
    withMtdadaStorePersistenceSuppressed(() => useMtdadaStore.setState({ projects: [], drafts: {} }));
    await useMtdadaStore.persist.rehydrate();
    expect(store.openProject(id)?.nodes.map((item) => item.id)).toEqual(["one", "two"]);
    store.updateProject(id, { nodes: [] });
    await flushMtdadaStorePersistence();
    await useMtdadaStore.persist.rehydrate();
    expect(store.openProject(id)).not.toBeNull();
    expect(store.openProject(id)?.nodes).toHaveLength(0);
});

test("explicit save retains an empty mtdada and a rejected cloud submission retains the same local ID", async () => {
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject();
    store.materializeDraft(id);
    store.materializeDraft(id);
    await flushMtdadaStorePersistence();
    expect(useMtdadaStore.getState().projects.map((project) => project.id)).toEqual([id]);
    const submitted = store.createDraftProject("Agent submission");
    await expect(prepareMtdadaForCloudAction(submitted)).rejects.toThrow();
    expect(store.getDraftProject(submitted)).toBeNull();
    expect(store.openProject(submitted)?.id).toBe(submitted);
    await expect(prepareMtdadaForCloudAction(submitted)).rejects.toThrow();
    expect(useMtdadaStore.getState().projects.filter((project) => project.id === submitted)).toHaveLength(1);
});

test("remote synchronization excludes untouched drafts across repeated syncs", async () => {
    await syncRemoteUserData(scope);
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject();
    await syncRemoteUserData(scope);
    expect(store.getDraftProject(id)).not.toBeNull();
    expect(requests.every((request) => request === "get /user-data/snapshot")).toBe(true);
});

test("concurrent first cloud saves create exactly one mtdada using the editor ID", async () => {
    await syncRemoteUserData(scope);
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject("Cloud draft");
    let creates = 0;
    let remote: ReturnType<typeof store.openProject>;
    apiClient.defaults.adapter = async (config) => {
        let data: unknown;
        if (config.url === `/mtdada-projects/${id}/operations` && config.method === "patch") {
            const body = JSON.parse(config.data);
            expect(body.operations.filter((op: { type: string }) => op.type === "create_mtdada")).toEqual([expect.objectContaining({ type: "create_mtdada", id })]);
            creates += 1;
            remote = { ...structuredClone(store.openProject(id)!), revision: 1 };
            data = { project: { id, revision: 1 }, mutationId: body.mutationId };
        } else if (config.url === `/mtdada-projects/${id}` && config.method === "get") {
            data = { project: remote };
        } else throw new Error(`Unexpected request: ${config.method} ${config.url}`);
        return { config, status: 200, statusText: "OK", headers: {}, data: { code: 0, data, msg: "ok" } };
    };
    await Promise.all([prepareMtdadaForCloudAction(id), prepareMtdadaForCloudAction(id)]);
    expect(creates).toBe(1);
    expect(store.openProject(id)?.revision).toBe(1);
    expect(useMtdadaStore.getState().projects.map((project) => project.id)).toEqual([id]);
});

test("a restored saved mtdada takes precedence over stale draft navigation state", async () => {
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject("Draft title");
    const saved = { ...store.openProject(id)!, title: "Saved title", revision: 2, nodes: [node("saved")] };
    store.replaceProjects([saved]);
    expect(store.getDraftProject(id)).toBeNull();
    expect(store.createDraftProject("Stale navigation title", id)).toBe(id);
    store.materializeDraft(id);
    expect(store.openProject(id)?.title).toBe("Saved title");
    expect(store.openProject(id)?.nodes).toHaveLength(1);
    await flushMtdadaStorePersistence();
    expect(useMtdadaStore.getState().projects).toHaveLength(1);
});

test("account changes hide drafts belonging to the previous user", () => {
    const store = useMtdadaStore.getState();
    const id = store.createDraftProject();
    setActiveUserScope("another-mtdada-draft-user");
    expect(store.openProject(id)).toBeNull();
    store.materializeDraft(id);
    expect(useMtdadaStore.getState().projects).toHaveLength(0);
    setActiveUserScope(scope);
});
