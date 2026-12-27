import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";
import { http } from "@/services/api/request";

export type PublicMtdadaShareProject = MtdadaProject;

export type MtdadaShareStatus = {
    enabled: boolean;
    token?: string;
    expiresAt?: string;
    createdAt?: string;
};

export type PublicMtdadaShare = {
    project: MtdadaProject;
    expiresAt?: string;
};

export function getMtdadaShare(projectId: string) {
    return http.get<{ share: MtdadaShareStatus }>(`/mtdada-projects/${encodeURIComponent(projectId)}/share`);
}

export function createMtdadaShare(projectId: string, params: { expiresDays: number; rotate?: boolean }) {
    return http.post<{ share: MtdadaShareStatus }>(`/mtdada-projects/${encodeURIComponent(projectId)}/share`, params);
}

export function deleteMtdadaShare(projectId: string) {
    return http.delete<{ id: string }>(`/mtdada-projects/${encodeURIComponent(projectId)}/share`);
}

export function getPublicMtdadaShare(token: string) {
    return http.get<PublicMtdadaShare>(`/public/mtdada-shares/${encodeURIComponent(token)}`);
}
