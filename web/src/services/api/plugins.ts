import { http } from "@/services/api/request";
import type { PluginManifest } from "@/lib/plugins/plugin-types";

export type BackendPlugin = {
    manifest: PluginManifest;
    source: string;
    fileName: string;
    package: string;
    sha256: string;
    releases?: Array<{ version: string; sha256: string }>;
    installedAt: string;
    updatedAt: string;
    status: "enabled" | "disabled" | "invalid" | string;
    error?: string;
    management: PluginManagement;
};

export type PluginManagement = {
    origin: "official" | "system";
    kind: "protocol";
    activationScope: "system";
    configurationScope: "none" | "system";
};

export type PluginState = {
    pluginId: string;
    platformAvailable: boolean;
    effectiveEnabled: boolean;
    blockedReason?: string;
};

export async function fetchAdminPlugins() {
    return http.get<{ plugins: BackendPlugin[]; states: Record<string, PluginState> }>("/admin/plugins");
}

export async function setPluginPlatformAvailability(id: string, available: boolean) {
    const result = await http.put<{ state: PluginState }>(`/admin/plugins/${encodeURIComponent(id)}/availability`, { available });
    return result.state;
}
