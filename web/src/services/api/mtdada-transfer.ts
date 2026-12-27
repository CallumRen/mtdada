import { http } from "./request";
import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";
import type { Asset } from "@/stores/use-asset-store";

export type MtdadaTransferMode = "internal" | "portable";
export type TransferFile = { id: string; aliases?: string[]; path: string; kind: string; mimeType: string; bytes: number; sha256?: string; width?: number; height?: number; durationMs?: number };
export type TransferSnapshot = { projects: MtdadaProject[]; assets: Array<{ id: string; payload: Asset; versions?: unknown[] }>; files: TransferFile[] };
export type TransferManifest = { format: "pixelshort.mtdada-transfer"; schemaVersion: 1; mode: MtdadaTransferMode; exportedAt: string; snapshot?: TransferSnapshot; ticket?: { instanceId: string; exportId: string; claim: string; expiresAt: string } };
export type TransferTarget = { mtdadaId?: string; revision?: number; x?: number; y?: number };
export type TransferResult = { projects: MtdadaProject[]; assets: Asset[]; nodeIds: string[]; connectionIds: string[] };
export type TransferImportStatus = {
    id: string;
    mode: MtdadaTransferMode;
    status: "prepared" | "importing" | "committing" | "succeeded" | "failed" | "cancelled";
    expiresAt: string;
    files: TransferFile[];
    completedFiles: string[];
    projectCount: number;
    assetCount: number;
    target: TransferTarget;
    result?: TransferResult;
    error?: string;
    reason?: string;
};
export type TransferExport = { id: string; mode: MtdadaTransferMode; expiresAt: string; manifest: TransferManifest; projectCount: number; assetCount: number; fileCount: number; bytes: number; title: string; enabled: boolean };

export const createMtdadaTransferExport = (mtdadaIds: string[], mode: MtdadaTransferMode, signal?: AbortSignal, drawings?: Record<string, Record<string, unknown>>) =>
    http.post<TransferExport>("/mtdada-transfers/exports", { mtdadaIds, mode, drawings }, { signal });
export const downloadMtdadaTransferExport = async (id: string, signal?: AbortSignal, onProgress?: (bytes: number) => void) =>
    (await http.raw<Blob>({ method: "get", url: `/mtdada-transfers/exports/${encodeURIComponent(id)}/file`, responseType: "blob", timeout: 0, signal, onDownloadProgress: (event) => onProgress?.(event.loaded) })).data;
export const closeMtdadaTransferExport = (id: string) => http.delete(`/mtdada-transfers/exports/${encodeURIComponent(id)}`);
export const listMtdadaTransferExports = () => http.get<{ items: TransferExport[] }>("/mtdada-transfers/exports");
export const prepareMtdadaTransferImport = (manifest: TransferManifest, target: TransferTarget, requestId: string, signal?: AbortSignal) => http.post<TransferImportStatus>("/mtdada-transfers/imports", { manifest, target, requestId }, { signal });
export const getMtdadaTransferImport = (id: string, signal?: AbortSignal) => http.get<TransferImportStatus>(`/mtdada-transfers/imports/${encodeURIComponent(id)}`, { signal });
export const listMtdadaTransferImports = () => http.get<{ items: TransferImportStatus[] }>("/mtdada-transfers/imports");
export const commitMtdadaTransferImport = (id: string, signal?: AbortSignal) => http.post<TransferImportStatus>(`/mtdada-transfers/imports/${encodeURIComponent(id)}/commit`, undefined, { signal, timeout: 0 });
export const cancelMtdadaTransferImport = (id: string) => http.post<TransferImportStatus>(`/mtdada-transfers/imports/${encodeURIComponent(id)}/cancel`);
export const refreshMtdadaTransferTarget = (id: string, target: TransferTarget, signal?: AbortSignal) => http.patch<TransferImportStatus>(`/mtdada-transfers/imports/${encodeURIComponent(id)}/target`, target, { signal });
export const uploadMtdadaTransferFile = (id: string, fileId: string, blob: Blob, signal?: AbortSignal, onProgress?: (bytes: number) => void) => {
    const data = new FormData();
    data.append("file", blob, fileId);
    return http.post<TransferImportStatus>(`/mtdada-transfers/imports/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`, data, { signal, timeout: 0, onUploadProgress: (event) => onProgress?.(event.loaded) });
};
