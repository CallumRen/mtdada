import { useMemo } from "react";

import { AssetLibraryPickerModal, type AssetLibraryPickerItem, type AssetPickerMediaKind } from "@/components/assets/asset-library-picker-modal";
import { imageAssetInsertSource, type InsertAssetPayload } from "@/components/mtdada/asset-picker-modal";
import { compileCharacterReferencePrompt } from "@/lib/mtdada/mtdada-character-reference";
import { ASSET_CATEGORY_LABELS, normalizeAssetCategory } from "@/lib/asset-category";
import { resourceFileUrl, resourceIdFromStorageKey } from "@/services/api/resources";
import type { ProjectAsset } from "@/services/api/projects";
import { getRemoteAsset } from "@/services/api/user-data";
import { useAssetStore, type Asset } from "@/stores/use-asset-store";

const categoryLabels: Record<string, string> = { all: "全部资产", ...ASSET_CATEGORY_LABELS };

export const projectAssetModalCopy = { title: "我的素材", note: "从个人素材库选择素材" };

type ProjectPickerItem = { id: string; category: string; folderId?: string; project?: ProjectAsset; character?: ProjectAsset; media?: Asset };

export function MtdadaProjectAssetModal({
    open,
    onClose,
    onInsert,
}: {
    open: boolean;
    onClose: () => void;
    onInsert: (payloads: InsertAssetPayload[]) => Promise<void> | void;
}) {
    const mediaAssets = useAssetStore((state) => state.assets);
    const localPickerItems = useMemo<AssetLibraryPickerItem[]>(
        () =>
            mediaAssets
                .filter((asset) => asset.kind !== "model" && asset.kind !== "entity" && asset.status !== "archived")
                .map((asset) => {
                    const mediaKind = pickerMediaKind(asset.kind);
                    return {
                        id: asset.id,
                        title: asset.title || "未命名资产",
                        category: normalizeAssetCategory(asset.category),
                        kindLabel: mediaKind === "video" ? "视频" : mediaKind === "audio" ? "音频" : mediaKind === "text" ? "文本" : "图片",
                        mediaKind,
                        asset,
                        searchText: asset.tags?.join(" ") || "",
                    };
                }),
        [mediaAssets],
    );

    return (
        <AssetLibraryPickerModal
            remoteLibrary
            acceptRemoteItems
            open={open}
            mediaKinds={["image", "video", "audio", "text"]}
            items={localPickerItems}
            categoryLabels={categoryLabels}
            title={projectAssetModalCopy.title}
            confirmLabel={(count) => `引入已选资产${count ? `（${count}）` : ""}`}
            emptyTitle="此分类没有可引用资产"
            emptyDescription="可先在素材库添加内容。"
            footerNote={projectAssetModalCopy.note}
            onClose={onClose}
            onConfirm={async (ids, pickedItems) => {
                const payloads = await Promise.all(
                    ids.map(async (id) => {
                        const local = localPickerItems.find((item) => item.id === id)?.asset;
                        const media = local || (pickedItems?.some((item) => item.id === id && item.asset) ? (await getRemoteAsset(id)).asset : undefined);
                        if (!media) throw new Error("所选资产已不存在，请重新选择");
                        return toInsertPayload({ id, category: normalizeAssetCategory(media.category), media });
                    }),
                );
                if (!payloads.length) return;
                await onInsert(payloads);
                onClose();
            }}
        />
    );
}

function pickerMediaKind(value?: string): AssetPickerMediaKind {
    return value === "video" || value === "audio" || value === "text" ? value : "image";
}

export function toInsertPayload(item: ProjectPickerItem): InsertAssetPayload {
    if (item.character?.character) {
        return projectCharacterToInsertPayload(item.character);
    }
    const asset = item.media;
    const project = item.project;
    if (project && (!asset || project.storageKey)) {
        const resourceId = resourceIdFromStorageKey(project.storageKey);
        const remoteUrl = resourceId ? resourceFileUrl(resourceId) : "";
        if (project.mediaType === "text" && project.previewText) return { kind: "text", content: project.previewText, title: project.title, assetId: project.id };
        if (project.mediaType === "video" && remoteUrl)
            return {
                ...(asset?.kind === "video" && asset.data.storageKey === project.storageKey ? asset.data : { durationMs: project.durationMs }),
                kind: "video",
                url: remoteUrl,
                storageKey: project.storageKey,
                title: project.title,
                assetId: project.id,
            };
        if (project.mediaType === "audio" && remoteUrl)
            return {
                ...(asset?.kind === "audio" && asset.data.storageKey === project.storageKey ? asset.data : { durationMs: project.durationMs }),
                kind: "audio",
                url: remoteUrl,
                storageKey: project.storageKey,
                title: project.title,
                assetId: project.id,
            };
        if (project.mediaType === "image" && remoteUrl)
            return { ...(asset?.kind === "image" && asset.data.storageKey === project.storageKey ? asset.data : {}), kind: "image", dataUrl: remoteUrl, storageKey: project.storageKey, title: project.title, assetId: project.id };
        throw new Error(`“${project.title}”缺少可读取的内容`);
    }
    if (!asset) throw new Error("项目资产不可用");
    if (asset.kind === "text") return { kind: "text", content: asset.data.content, title: asset.title, assetId: asset.id };
    if (asset.kind === "video")
        return {
            kind: "video",
            url: projectAssetMediaUrl(asset.data.storageKey, asset.data.url),
            storageKey: asset.data.storageKey,
            title: asset.title,
            width: asset.data.width,
            height: asset.data.height,
            durationMs: asset.data.durationMs,
            bytes: asset.data.bytes,
            mimeType: asset.data.mimeType,
            assetId: asset.id,
        };
    if (asset.kind === "audio")
        return {
            kind: "audio",
            url: projectAssetMediaUrl(asset.data.storageKey, asset.data.url),
            storageKey: asset.data.storageKey,
            title: asset.title,
            durationMs: asset.data.durationMs,
            bytes: asset.data.bytes,
            mimeType: asset.data.mimeType,
            assetId: asset.id,
        };
    if (asset.kind === "image") return { kind: "image", ...imageAssetInsertSource({ storageKey: asset.data.storageKey, dataUrl: projectAssetMediaUrl(asset.data.storageKey, asset.data.dataUrl) }), title: asset.title, assetId: asset.id };
    throw new Error("当前项目资产不能直接插入画布");
}

function projectAssetMediaUrl(storageKey?: string, fallback = "") {
    const resourceId = resourceIdFromStorageKey(storageKey);
    return resourceId ? resourceFileUrl(resourceId) : fallback;
}

export function projectCharacterToInsertPayload(asset: ProjectAsset): InsertAssetPayload {
    if (!asset.character) throw new Error("项目角色信息不完整");
    const card = asset.character;
    const definition = card.definition;
    const cover =
        card.representations.find((representation) => representation.role === "turnaround_sheet") ||
        card.representations.find((representation) => representation.role === "primary") ||
        card.representations.find((representation) => representation.role === "front");
    return {
        kind: "character",
        title: asset.title,
        assetId: asset.id,
        versionId: card.versionId,
        prompt: compileCharacterReferencePrompt(asset.title, definition),
        aliases: Array.isArray(definition.aliases) ? definition.aliases.filter((alias): alias is string => typeof alias === "string") : [],
        definition,
        coverUrl: cover ? resourceFileUrl(cover.resourceId) : undefined,
        visualStatus: card.visualStatus,
        voiceStatus: card.voiceStatus,
        voiceName: card.voice?.profile.name,
        voiceProfile: card.voice
            ? {
                  name: card.voice.profile.name,
                  provider: card.voice.profile.provider,
                  language: card.voice.profile.language,
                  timbre: card.voice.profile.timbre,
              }
            : undefined,
        voiceInstructions: card.voice?.instructions,
    };
}
