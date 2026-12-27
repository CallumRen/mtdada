import { compactApiParams, http } from "@/services/api/request";
import type { PublicMtdadaShareProject } from "@/services/api/mtdada-share";

export type DiscoverMtdadaStatus = "draft" | "published" | "unpublished";
export type DiscoverSortKey = "recommend" | "clones" | "likes" | "latest";

export type DiscoverMtdadaItem = {
    id: string;
    sourceMtdadaId?: string;
    title: string;
    description: string;
    coverResourceId: string;
    coverUrl: string;
    category: string;
    tags: string[];
    nodeCount: number;
    assetCount: number;
    totalBytes: number;
    status: DiscoverMtdadaStatus;
    sortOrder: number;
    viewCount: number;
    likeCount: number;
    cloneCount: number;
    liked: boolean;
    publishedAt?: string | null;
    createdAt: string;
    updatedAt: string;
};

export type DiscoverCategoryFacet = {
    category: string;
    count: number;
};

export type DiscoverMtdadaPage = {
    items: DiscoverMtdadaItem[];
    categories: DiscoverCategoryFacet[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
};

export type PublicDiscoverMtdadaDetail = {
    item: DiscoverMtdadaItem;
    project: PublicMtdadaShareProject;
};

export type DiscoverCloneStatus = {
    cloneId: string;
    discoverId: string;
    status: "running" | "succeeded" | "failed";
    progress: number;
    stage: string;
    newMtdadaId?: string;
    copiedAssetCount: number;
    copiedBytes: number;
    copiedAssetIds?: string[];
    error?: string;
};

export type DiscoverSourceMtdadaSummary = {
    id: string;
    userId: string;
    title: string;
    updatedAt: string;
};

export type AdminCreateDiscoverMtdadaBody = {
    sourceMtdadaId: string;
    title?: string;
    description?: string;
    coverResourceId?: string;
    category?: string;
    tags?: string[];
    sortOrder?: number;
    publishNow?: boolean;
};

export type AdminUpdateDiscoverMtdadaBody = {
    title?: string;
    description?: string;
    coverResourceId?: string;
    category?: string;
    tags?: string[];
    sortOrder?: number;
    refreshSnapshot?: boolean;
};

export function listPublicDiscoverMtdadaBoards(params: { page?: number; pageSize?: number; category?: string; q?: string; sort?: DiscoverSortKey }, signal?: AbortSignal) {
    return http.get<DiscoverMtdadaPage>("/public/discover/mtdada-boards", {
        params: compactApiParams({
            page: params.page ?? 1,
            pageSize: params.pageSize ?? 20,
            category: params.category && params.category !== "all" && params.category !== "全部" ? params.category : undefined,
            q: params.q?.trim() || undefined,
            sort: params.sort || undefined,
        }),
        signal,
        session: "public",
    });
}

export function getPublicDiscoverMtdada(id: string, signal?: AbortSignal) {
    return http.get<PublicDiscoverMtdadaDetail>(`/public/discover/mtdada-boards/${encodeURIComponent(id)}`, {
        signal,
        session: "public",
    });
}

export function toggleDiscoverMtdadaLike(id: string) {
    return http.post<{ liked: boolean; likeCount: number }>(`/discover/mtdada-boards/${encodeURIComponent(id)}/like`);
}

export function cloneDiscoverMtdada(id: string) {
    return http.post<{ clone: DiscoverCloneStatus }>(`/discover/mtdada-boards/${encodeURIComponent(id)}/clone`);
}

export function getDiscoverCloneStatus(cloneId: string, signal?: AbortSignal) {
    return http.get<{ clone: DiscoverCloneStatus }>(`/discover/clones/${encodeURIComponent(cloneId)}`, { signal });
}

export function listAdminDiscoverSourceMtdadaBoards(q?: string, limit = 30, signal?: AbortSignal) {
    return http.get<{ items: DiscoverSourceMtdadaSummary[] }>("/admin/discover/source-mtdada-boards", {
        params: compactApiParams({ q: q?.trim() || undefined, limit }),
        signal,
    });
}

export function listAdminDiscoverMtdadaBoards(params: { page?: number; pageSize?: number; status?: DiscoverMtdadaStatus | "all"; category?: string; q?: string; sort?: DiscoverSortKey }, signal?: AbortSignal) {
    return http.get<DiscoverMtdadaPage>("/admin/discover/mtdada-boards", {
        params: compactApiParams({
            page: params.page ?? 1,
            pageSize: params.pageSize ?? 20,
            status: params.status && params.status !== "all" ? params.status : undefined,
            category: params.category && params.category !== "all" ? params.category : undefined,
            q: params.q?.trim() || undefined,
            sort: params.sort || undefined,
        }),
        signal,
    });
}

export function getAdminDiscoverMtdada(id: string, signal?: AbortSignal) {
    return http.get<PublicDiscoverMtdadaDetail>(`/admin/discover/mtdada-boards/${encodeURIComponent(id)}`, { signal });
}

export function createAdminDiscoverMtdada(body: AdminCreateDiscoverMtdadaBody) {
    return http.post<{ item: DiscoverMtdadaItem }>("/admin/discover/mtdada-boards", body);
}

export function updateAdminDiscoverMtdada(id: string, body: AdminUpdateDiscoverMtdadaBody) {
    return http.patch<{ item: DiscoverMtdadaItem }>(`/admin/discover/mtdada-boards/${encodeURIComponent(id)}`, body);
}

export function publishAdminDiscoverMtdada(id: string) {
    return http.patch<{ item: DiscoverMtdadaItem }>(`/admin/discover/mtdada-boards/${encodeURIComponent(id)}/publish`);
}

export function unpublishAdminDiscoverMtdada(id: string) {
    return http.patch<{ item: DiscoverMtdadaItem }>(`/admin/discover/mtdada-boards/${encodeURIComponent(id)}/unpublish`);
}

export function deleteAdminDiscoverMtdada(id: string) {
    return http.delete<{ id: string }>(`/admin/discover/mtdada-boards/${encodeURIComponent(id)}`);
}
