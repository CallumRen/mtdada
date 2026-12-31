import { http } from "./request";
import type { ProtocolUpstreamKind } from "@/lib/plugins/protocol-upstream";

export type RequestProtocolOperation = {
    method: string;
    path: string;
    contentType?: string;
    headers?: Record<string, unknown>;
    body?: unknown;
    [key: string]: unknown;
};

export type RequestProtocolProvider = {
    id: string;
    label: string;
    capabilities: string[];
    scopes: string[];
    auth: { type: string; field: string; header?: string; query?: string; prefix?: string; [key: string]: unknown };
    create: RequestProtocolOperation;
    poll?: RequestProtocolOperation;
    result?: RequestProtocolOperation;
    response: Record<string, unknown>;
    [key: string]: unknown;
};

export type RequestProtocolManifest = {
    apiVersion: string;
    id: string;
    name: string;
    version: string;
    author?: string;
    description?: string;
    permissions?: string[];
    runtime?: Record<string, string>;
    contributes: { providers: RequestProtocolProvider[]; [key: string]: unknown };
    [key: string]: unknown;
};

export type RequestProtocolBinding = {
    channelId: string;
    modelId: string;
    modelKey: string;
    protocolRelease?: string;
};

export type RequestProtocolRelease = {
    version: string;
    sha256: string;
    current: boolean;
    manifest: RequestProtocolManifest;
    bindings: RequestProtocolBinding[];
};

export type RequestProtocol = {
    id: string;
    providerId: string;
    version: string;
    sha256: string;
    source: string;
    upstreamKind?: ProtocolUpstreamKind;
    readOnly: boolean;
    enabled: boolean;
    updatedAt: string;
    manifest: RequestProtocolManifest;
    bindings: RequestProtocolBinding[];
    releases: RequestProtocolRelease[];
};

export async function listRequestProtocols() {
    return (await http.get<{ protocols: RequestProtocol[] }>("/admin/request-protocols")).protocols;
}
