import { translate } from "@/i18n";
import { MtdadaNodeType, type MtdadaConnection, type MtdadaNodeData } from "@/types/mtdada";
import { MtdadaSyncPendingError } from "@/lib/mtdada/sync-recovery";
import { mtdadaNodeToAsset, findMtdadaNodeAsset } from "@/lib/mtdada/mtdada-node-asset";
import { useAssetStore } from "@/stores/use-asset-store";

type MtdadaImportContent = { nodes: MtdadaNodeData[]; connections: MtdadaConnection[] };
type MtdadaImportPersistence = {
    mtdadaId: string;
    read: () => MtdadaImportContent;
    write: (content: MtdadaImportContent) => void;
    persistLocal: () => Promise<void>;
    syncRemote: () => Promise<void>;
};

export type MtdadaImportSaveStatus = "synced" | "pending";

export async function applyMtdadaImport(nodes: MtdadaNodeData[], connections: MtdadaConnection[], persistence: MtdadaImportPersistence): Promise<MtdadaImportSaveStatus> {
    if (!persistence.mtdadaId.trim()) throw new Error(translate("mtdadaPage.importSave.openMtdadaFirst"));
    const current = persistence.read();
    const nodeIds = new Set(current.nodes.map((node) => node.id));
    const connectionIds = new Set(current.connections.map((connection) => connection.id));
    persistence.write({
        nodes: [
            ...current.nodes,
            ...nodes
                .filter((node) => {
                    if (nodeIds.has(node.id)) return false;
                    nodeIds.add(node.id);
                    return true;
                })
                .map((node) => bindImportAsset(persistence.mtdadaId, node)),
        ],
        connections: [
            ...current.connections,
            ...connections.filter((connection) => {
                if (connectionIds.has(connection.id)) return false;
                connectionIds.add(connection.id);
                return true;
            }),
        ],
    });
    try {
        await persistence.persistLocal();
    } catch (error) {
        throw new Error(translate("mtdadaPage.importSave.localSaveFailed"), { cause: error });
    }
    try {
        await persistence.syncRemote();
    } catch (error) {
        // 等待上限不取消后台事务；恢复旧数组会删除已提交节点或等待期间的编辑。
        if (error instanceof MtdadaSyncPendingError) return "pending";
        throw new Error(translate("mtdadaPage.importSave.cloudSaveFailed", { error: error instanceof Error ? error.message : translate("mtdadaPage.importSave.retrySave") }), { cause: error });
    }
    return "synced";
}

function bindImportAsset(mtdadaId: string, node: MtdadaNodeData): MtdadaNodeData {
    if (node.type !== MtdadaNodeType.Image && node.type !== MtdadaNodeType.Video && node.type !== MtdadaNodeType.Audio) return node;
    const store = useAssetStore.getState();
    const existing = findMtdadaNodeAsset(store.assets, node, mtdadaId);
    const input = existing ? null : mtdadaNodeToAsset(node, { mtdadaId, source: "mtdada-upload" });
    const assetId = existing?.id || (input ? store.addAsset(input) : undefined);
    // 绑定同时写入编辑器与持久化快照，避免后台补出的 assetId 被下一次编辑覆盖。
    return assetId ? { ...node, metadata: { ...node.metadata, assetId } } : node;
}
