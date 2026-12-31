import { compactApiParams, http } from "@/services/api/request";
import type { AssetCategory } from "@/lib/asset-category";

export type ProjectAsset = {
    id: string;
    title: string;
    mediaType: string;
    category: AssetCategory;
    status: string;
    primaryVersionId?: string;
    versionCount: number;
    usages: string[];
    folderId?: string;
    position: number;
    storageKey?: string;
    durationMs?: number;
    previewText?: string;
    updatedAt: string;
    character?: CharacterCardSummary;
    visual?: { definition: Record<string, unknown>; status: "missing" | "ready" };
    source?: string;
};

export type CharacterRepresentation = {
    id: string;
    resourceId: string;
    mediaType: string;
    role: "primary" | "front" | "side" | "back" | "turnaround_sheet" | "expression_sheet" | string;
};

export type VoiceProfile = {
    id: string;
    name: string;
    provider: string;
    voiceKey: string;
    language: string;
    timbre: string;
    sampleResourceId?: string;
    compatibleModels: string[];
    status: string;
};

export type CharacterCardSummary = {
    versionId: string;
    version: number;
    definition: Record<string, unknown>;
    representations: CharacterRepresentation[];
    voice?: { profile: VoiceProfile; instructions: string };
    visualStatus: "missing" | "partial" | "ready" | string;
    voiceStatus: "missing" | "ready" | "unavailable" | string;
};

export type ProjectCharacterDetail = {
    asset: ProjectAsset;
    character: CharacterCardSummary;
};

export function listVoiceProfiles() {
    return http.get<{ profiles: VoiceProfile[] }>("/voice-profiles");
}

export type CharacterListPage = {
    characters: ProjectCharacterDetail[];
    page: number;
    pageSize: number;
    total: number;
    hasMore: boolean;
};

export function listCharacters(options: { page?: number; pageSize?: number; query?: string; ids?: string[] } = {}) {
    return http.get<CharacterListPage>("/characters", {
        params: compactApiParams({
            page: options.page,
            pageSize: options.pageSize,
            q: options.query,
            ids: options.ids?.length ? options.ids.join(",") : undefined,
        }),
    });
}

export function getCharacter(assetId: string) {
    return http.get<ProjectCharacterDetail>(`/characters/${encodeURIComponent(assetId)}`);
}

export function createCharacter(input: { name: string; definition?: Record<string, unknown>; imageResourceId?: string; audioResourceId?: string; voiceName?: string; instructions?: string }) {
    return http.post<ProjectCharacterDetail>("/characters", input);
}

export function updateCharacter(assetId: string, input: { name: string; definition: Record<string, unknown> }) {
    return http.patch<ProjectCharacterDetail>(`/characters/${encodeURIComponent(assetId)}`, input);
}

export function replaceCharacterRepresentations(assetId: string, representations: Array<{ role: string; resourceId: string; metadata?: Record<string, unknown> }>, definition?: Record<string, unknown>) {
    return http.put<ProjectCharacterDetail>(`/characters/${encodeURIComponent(assetId)}/representations`, { representations, ...(definition ? { definition } : {}) });
}

export function bindCharacterVoice(assetId: string, input: { sampleResourceId?: string; voiceName?: string; instructions?: string }) {
    return http.put<ProjectCharacterDetail>(`/characters/${encodeURIComponent(assetId)}/voice`, input);
}

export function unbindCharacterVoice(assetId: string) {
    return http.delete<ProjectCharacterDetail>(`/characters/${encodeURIComponent(assetId)}/voice`);
}
