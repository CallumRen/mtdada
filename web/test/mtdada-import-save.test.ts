import { describe, expect, test } from "bun:test";
import { applyMtdadaImport } from "../src/pages/mtdada/mtdada-import-save";
import { MtdadaSyncPendingError, waitForMtdadaSync } from "../src/lib/mtdada/sync-recovery";
import { MtdadaNodeType, type MtdadaNodeData, type MtdadaConnection } from "../src/types/mtdada";
import { repairMissingMtdadaAssets } from "../src/services/mtdada-asset-repair";
import { useAssetStore } from "../src/stores/use-asset-store";
import { useMtdadaStore } from "../src/stores/mtdada/use-mtdada-store";

const node = (id: string, title = id): MtdadaNodeData => ({ id, title, type: MtdadaNodeType.Image, position: { x: 0, y: 0 }, width: 320, height: 180 });
const connection: MtdadaConnection = { id: "edge", from: "old", to: "imported" };

function editor() {
    let current = { nodes: [node("old")], connections: [] as MtdadaConnection[] };
    let durable = structuredClone(current);
    return {
        mtdadaId: "import-test",
        read: () => current,
        write: (next: typeof current) => {
            current = next;
        },
        persistLocal: async () => {
            durable = structuredClone(current);
        },
        durable: () => durable,
    };
}

describe("third-party import persistence", () => {
    test("text and empty media placeholders retain their original asset-library behavior", async () => {
        const originalAssets = useAssetStore.getState().assets;
        const state = editor();
        const text = { ...node("text"), type: MtdadaNodeType.Text, metadata: { content: "TapNow text" } };
        try {
            await applyMtdadaImport([text, node("placeholder")], [], { ...state, syncRemote: async () => {} });
            expect(state.read().nodes.map((n) => n.id)).toEqual(["old", "text", "placeholder"]);
            expect(state.read().nodes[1].metadata?.assetId).toBeUndefined();
            expect(useAssetStore.getState().assets).toHaveLength(originalAssets.length);
        } finally {
            useAssetStore.setState({ assets: originalAssets });
        }
    });

    test("an empty target mtdada is rejected before staging nodes or assets", async () => {
        const state = editor();
        await expect(applyMtdadaImport([node("imported")], [], { ...state, mtdadaId: "", syncRemote: async () => {} })).rejects.toThrow("有效画布");
        expect(state.read().nodes.map((n) => n.id)).toEqual(["old"]);
    });
    test("retry and editing after a pending import keep the original media asset identity", async () => {
        const originalAssets = useAssetStore.getState().assets;
        const originalProjects = useMtdadaStore.getState().projects;
        const mtdadaId = useMtdadaStore.getState().createProject("import identity regression");
        const state = editor();
        const media = { ...node("imported"), metadata: { content: "https://libtv-res.liblib.art/fixture.png" } };
        const persistence = {
            ...state,
            mtdadaId,
            persistLocal: async () => {
                useMtdadaStore.getState().updateProject(mtdadaId, state.read());
            },
            syncRemote: async () => {
                repairMissingMtdadaAssets(new Set([mtdadaId]), true);
                throw new Error("没有写入权限");
            },
        };
        try {
            await expect(applyMtdadaImport([media], [], persistence)).rejects.toThrow("没有写入权限");
            const savedAssetId = useMtdadaStore.getState().openProject(mtdadaId)!.nodes[1].metadata?.assetId;
            expect(savedAssetId).toBeTruthy();
            expect(state.read().nodes[1].metadata?.assetId).toBe(savedAssetId);
            state.write({ ...state.read(), nodes: state.read().nodes.map((n) => (n.id === "imported" ? { ...n, title: "edited" } : n)) });
            await persistence.persistLocal();
            repairMissingMtdadaAssets(new Set([mtdadaId]), true);
            await applyMtdadaImport([media], [], {
                ...persistence,
                syncRemote: async () => {
                    repairMissingMtdadaAssets(new Set([mtdadaId]), true);
                },
            });
            expect(state.read().nodes[1].title).toBe("edited");
            expect(state.read().nodes[1].metadata?.assetId).toBe(savedAssetId);
            expect(useAssetStore.getState().assets.filter((asset) => asset.metadata?.mtdadaId === mtdadaId)).toHaveLength(1);
        } finally {
            useMtdadaStore.setState({ projects: originalProjects });
            useAssetStore.setState({ assets: originalAssets });
        }
    });
    test("a timed-out save keeps imported nodes, connections and later edits while the original transaction completes", async () => {
        const state = editor();
        let finish!: () => void;
        let committed: ReturnType<typeof state.read> | undefined;
        const transaction = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const result = await applyMtdadaImport([node("imported")], [connection], {
            ...state,
            syncRemote: () => {
                const submitted = structuredClone(state.read());
                void transaction.then(() => {
                    committed = submitted;
                });
                return waitForMtdadaSync(transaction, 5);
            },
        });
        expect(result).toBe("pending");
        expect(state.durable().nodes.map((n) => n.id)).toEqual(["old", "imported"]);
        expect(state.read().connections).toEqual([connection]);
        state.write({ ...state.read(), nodes: [...state.read().nodes, node("later")] });
        finish();
        await transaction;
        expect(committed?.nodes.map((n) => n.id)).toEqual(["old", "imported"]);
        expect(state.read().nodes.map((n) => n.id)).toEqual(["old", "imported", "later"]);
    });

    test("only a confirmed remote save reports synced", async () => {
        const state = editor();
        let remote: ReturnType<typeof state.read> | undefined;
        expect(
            await applyMtdadaImport([node("imported")], [connection], {
                ...state,
                syncRemote: async () => {
                    remote = structuredClone(state.durable());
                },
            }),
        ).toBe("synced");
        expect(remote?.nodes.map((n) => n.id)).toEqual(["old", "imported"]);
    });

    test("a rejected remote write remains an error and retrying the same batch preserves edits without duplicate nodes or connections", async () => {
        const state = editor();
        await expect(
            applyMtdadaImport([node("imported")], [connection], {
                ...state,
                syncRemote: async () => {
                    throw new Error("没有写入权限");
                },
            }),
        ).rejects.toThrow("没有写入权限");
        expect(state.durable().nodes.map((n) => n.id)).toEqual(["old", "imported"]);
        state.write({ ...state.read(), nodes: state.read().nodes.map((n) => (n.id === "imported" ? { ...n, title: "edited" } : n)) });
        await applyMtdadaImport([node("imported")], [connection], { ...state, syncRemote: async () => {} });
        expect(state.read().nodes.map((n) => n.id)).toEqual(["old", "imported"]);
        expect(state.read().nodes[1].title).toBe("edited");
        expect(state.read().connections).toEqual([connection]);
    });

    test("local persistence failure is never reported as pending cloud success and does not start the foreground remote save", async () => {
        const state = editor();
        let remoteStarted = false;
        await expect(
            applyMtdadaImport([node("imported")], [], {
                ...state,
                persistLocal: async () => {
                    throw new MtdadaSyncPendingError("本地写入超时");
                },
                syncRemote: async () => {
                    remoteStarted = true;
                },
            }),
        ).rejects.toThrow("本地");
        expect(remoteStarted).toBe(false);
        expect(state.read().nodes.map((n) => n.id)).toEqual(["old", "imported"]);
        expect(state.durable().nodes.map((n) => n.id)).toEqual(["old"]);
        await applyMtdadaImport([node("imported")], [], { ...state, syncRemote: async () => {} });
        expect(state.durable().nodes.map((n) => n.id)).toEqual(["old", "imported"]);
    });

    test("concurrent confirmation of the same batch does not append it twice", async () => {
        const state = editor();
        const save = () => applyMtdadaImport([node("imported"), node("imported")], [connection, connection], { ...state, syncRemote: async () => {} });
        await Promise.all([save(), save()]);
        expect(state.read().nodes.map((n) => n.id)).toEqual(["old", "imported"]);
        expect(state.read().connections).toEqual([connection]);
    });
});
