import type { Asset } from "@/stores/use-asset-store";
import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";
import { compactApiParams, http } from "@/services/api/request";

export type RemoteUserDataSummary = {
    id: string;
    folderId?: string;
    kind?: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    revision?: number;
};

export type AssetFolder = {
    id: string;
    name: string;
    position: number;
    createdAt: string;
    updatedAt: string;
};

export type RemoteAssetPage = {
    assets: Asset[];
    kindCounts: Record<string, number>;
    categoryCounts: Record<string, number>;
    folderCounts: Record<string, number>;
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
};

export type RemoteUserDataSnapshot = {
    assets: Asset[];
    projects: MtdadaProject[];
};

export type MtdadaLibrarySummary = Pick<MtdadaProject, "id" | "projectId" | "title" | "revision" | "createdAt" | "updatedAt"> & {
    nodeCount: number;
    previewNodes: MtdadaProject["nodes"];
};

export type MtdadaOperation =
    | { type: "create_mtdada"; id: string; patch?: Record<string, unknown> }
    | { type: "create_node"; node: MtdadaProject["nodes"][number] }
    | { type: "patch_node"; id: string; patch: Record<string, unknown>; before?: Record<string, unknown> }
    | { type: "remove_node"; id: string; expected?: MtdadaProject["nodes"][number] }
    | { type: "create_connection"; connection: MtdadaProject["connections"][number] }
    | { type: "update_connection"; id: string; connection: MtdadaProject["connections"][number]; expected: MtdadaProject["connections"][number] }
    | { type: "remove_connection"; id: string; expected?: MtdadaProject["connections"][number] }
    | { type: "reorder_connections"; connectionIds: string[]; expectedConnectionIds: string[] }
    | { type: "set_field"; field: "title" | "projectId" | "chatSessions" | "activeChatId" | "starterMode" | "appearance" | "backgroundMode" | "showImageInfo" | "previsScenes" | "timeline"; value: unknown; beforeValue: unknown };

export type MtdadaOperationsRequest = {
    mutationId: string;
    baseRevision?: number;
    operations: MtdadaOperation[];
    editProofs?: MtdadaEditProof[];
};

export type MtdadaEditProof = { nodeId: string; sessionId: string; token: string };
export type MtdadaEditLease = { nodeId: string; sessionId: string; expiresAt: string };
export type MtdadaAgentActivity = { runId: string; status: string; cleanupPending: boolean };
export type MtdadaSyncStatus = { revision: number; serverTime: string; leases: MtdadaEditLease[]; agent?: MtdadaAgentActivity | null };

export function getMtdadaSyncStatus(id: string, signal?: AbortSignal) {
    return http.get<MtdadaSyncStatus>(`/mtdada-projects/${encodeURIComponent(id)}/sync-status`, { signal, timeout: 8000 });
}

export function changeMtdadaEditLease(id: string, proof: MtdadaEditProof, action: "acquire" | "renew" | "release") {
    return http.post<{ serverTime: string; lease?: MtdadaEditLease; token?: string }>(`/mtdada-projects/${encodeURIComponent(id)}/edit-lease`, { ...proof, action }, { timeout: 8000 });
}

export function listRemoteMtdadaProjectsPage(options: { page: number; pageSize: number; projectId?: string; query?: string; sort?: string; signal?: AbortSignal }) {
    return http.get<{ projects: MtdadaLibrarySummary[]; page: number; pageSize: number; total: number; hasMore: boolean }>("/mtdada-projects", {
        signal: options.signal,
        params: compactApiParams({ page: options.page, pageSize: options.pageSize, projectId: options.projectId, q: options.query, sort: options.sort }),
    });
}

export function getRemoteUserDataSnapshot() {
    return http.get<RemoteUserDataSnapshot>("/user-data/snapshot", { timeout: 15_000 }).then((snapshot) => ({ ...snapshot, projects: snapshot.projects.map(normalizeRemoteMtdadaProject) }));
}

export function listRemoteAssets() {
    return http.get<{ assets: RemoteUserDataSummary[] }>("/assets");
}

export function listRemoteAssetsPage(options: { page: number; pageSize: number; kind?: string; category?: string; folderId?: string; uncategorized?: boolean; status?: string; query?: string; signal?: AbortSignal }) {
    return http.get<RemoteAssetPage>("/assets", {
        signal: options.signal,
        params: compactApiParams({
            page: options.page,
            pageSize: options.pageSize,
            kind: options.kind,
            category: options.category,
            folderId: options.folderId,
            uncategorized: options.uncategorized ? 1 : undefined,
            status: options.status,
            q: options.query,
        }),
    });
}

export function listAssetFolders() {
    return http.get<{ folders: AssetFolder[] }>("/asset-folders");
}

export function createAssetFolder(name: string) {
    return http.post<{ folder: AssetFolder }>("/asset-folders", { name });
}

export function updateAssetFolder(id: string, name: string) {
    return http.patch<{ folder: AssetFolder }>(`/asset-folders/${encodeURIComponent(id)}`, { name });
}

export function deleteAssetFolder(id: string) {
    return http.delete<{ id: string }>(`/asset-folders/${encodeURIComponent(id)}`);
}

export function moveRemoteAssetsToFolder(assetIds: string[], folderId = "") {
    return http.patch<{ assetIds: string[]; folderId: string }>("/assets/folder", { assetIds, folderId });
}

export function getRemoteAsset(id: string) {
    return http.get<{ asset: Asset }>(`/assets/${encodeURIComponent(id)}`, { timeout: 15_000 });
}

export function getRemoteAssetsByIds(ids: string[]) {
    return http.post<{ assets: Asset[] }>("/assets/batch", { ids }, { timeout: 15_000 });
}

export function upsertRemoteAsset(asset: Asset) {
    return http.put<{ asset: RemoteUserDataSummary }>(`/assets/${encodeURIComponent(asset.id)}`, { asset }, { timeout: 15_000 });
}

export function deleteRemoteAsset(id: string) {
    return http.delete<{ id: string }>(`/assets/${encodeURIComponent(id)}`);
}

export function deleteRemoteAssets(ids: string[]) {
    return http.post<{ ids: string[] }>("/assets/batch-delete", ids);
}

export function listRemoteMtdadaProjects() {
    return http.get<{ projects: RemoteUserDataSummary[] }>("/mtdada-projects");
}

function normalizeRemoteMtdadaProject(project: MtdadaProject): MtdadaProject {
    // API 创建及旧画布可缺省空会话；在读边界统一成持久层要求的数组。
    if (project.chatSessions === undefined) return { ...project, chatSessions: [] };
    if (!Array.isArray(project.chatSessions)) throw new Error("画布会话数据格式无效，请重新读取或修复画布");
    return project;
}

export function getRemoteMtdadaProject(id: string, knownProject?: MtdadaProject) {
    if (!knownProject || knownProject.id !== id || !Number.isSafeInteger(knownProject.revision)) {
        return http.get<{ project: MtdadaProject }>(`/mtdada-projects/${encodeURIComponent(id)}`, { timeout: 15_000 }).then((result) => ({ ...result, project: normalizeRemoteMtdadaProject(result.project), notModified: false }));
    }
    const etag = `"mtdada-${knownProject.revision}"`;
    return http
        .get<{ project: MtdadaProject } | { notModified: true }>(`/mtdada-projects/${encodeURIComponent(id)}`, {
            timeout: 15_000,
            headers: { "If-None-Match": etag },
            validateStatus: (status) => (status >= 200 && status < 300) || status === 304,
            allowNotModified: true,
        })
        .then((result) => ("notModified" in result ? { project: normalizeRemoteMtdadaProject(knownProject), notModified: true } : { ...result, project: normalizeRemoteMtdadaProject(result.project), notModified: false }));
}

export function applyRemoteMtdadaOperations(id: string, request: MtdadaOperationsRequest) {
    return http.patch<{ project: RemoteUserDataSummary & { revision: number }; mutationId: string }>(`/mtdada-projects/${encodeURIComponent(id)}/operations`, request, { timeout: 15_000 });
}

export function deleteRemoteMtdadaProject(id: string) {
    return http.delete<{ id: string }>(`/mtdada-projects/${encodeURIComponent(id)}`);
}
