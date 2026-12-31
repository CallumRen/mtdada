import { http } from "@/services/api/request";
import { isTextWire, type ModelProtocolDefinition, type ProtocolCapability } from "@/lib/model-protocols";

type PluginProviderCatalogItem = {
    imageParameters?: import("@/lib/image-parameters").ImageParameter[];
    id: string;
    version: string;
    releases?: ModelProtocolDefinition["releases"];
    name: string;
    vendor: string;
    upstreamKind?: ModelProtocolDefinition["upstreamKind"];
    categories: string[];
    scopes: string[];
    create?: string;
    poll?: string;
    contentType?: string;
    enabled: boolean;
    unavailableReason?: string;
    baseUrl?: string;
    parameters?: Array<{
        name: string;
        type: string;
        required?: boolean;
        description?: string;
        values?: string[];
        mapping?: string;
    }>;
    workflows?: Array<{
        id: string;
        label: string;
        providerId: string;
        capability: ProtocolCapability;
        parameters: Array<{ name: string; type: string; required?: boolean; description?: string; values?: string[]; mapping?: string }>;
        defaults?: Record<string, string | number | boolean>;
    }>;
    textWire?: string;
    requiresSecretKey?: boolean;
};

export async function fetchPluginProviderCatalog(scope: string, capability?: ProtocolCapability) {
    const result = await http.get<{ providers: PluginProviderCatalogItem[] }>("/plugins/catalog", { params: { scope, capability } });
    return result.providers.filter((item) => item.enabled && !item.unavailableReason).map(toProviderDefinition);
}

function toProviderDefinition(item: PluginProviderCatalogItem): ModelProtocolDefinition {
    return {
        value: item.id,
        label: item.name,
        vendor: item.vendor,
        upstreamKind: item.upstreamKind,
        version: item.version,
        releases: item.releases,
        capability: (item.categories[0] || "text") as ProtocolCapability,
        create: item.create || "",
        poll: item.poll,
        contentType: item.contentType || "application/json",
        media: `${item.vendor} · ${item.version}`,
        enabled: item.enabled && !item.unavailableReason,
        baseUrl: item.baseUrl,
        parameters: item.parameters || [],
        imageParameters: item.imageParameters,
        workflows: item.workflows || [],
        textWire: isTextWire(item.textWire) ? item.textWire : undefined,
        requiresSecretKey: item.requiresSecretKey === true,
    };
}
