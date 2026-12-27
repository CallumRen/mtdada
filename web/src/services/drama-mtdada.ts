import { getDramaMtdada, registerDramaMtdadaAssets } from "@/services/api/drama";
import { createMtdadaProjectWithRemoteSync, loadAssetsForUse, localSavedRemotePendingMessage, saveRemoteUserDataNow } from "@/services/user-data-sync";
import { useMtdadaStore } from "@/stores/mtdada/use-mtdada-store";

// 短剧 ↔ 精修画布的副作用：找到或新建作品的精修画布、拼跳转地址、为投送的媒体登记素材记录。

export const DRAMA_MTDADA_PARAM = "drama";
export const DRAMA_MTDADA_FOCUS_PARAM = "dramaFocus";
export const DRAMA_MTDADA_EDITOR_PARAM = "dramaEditor";
export type DramaMtdadaEditor = "mtdada" | "previs" | "timeline";

export function parseDramaMtdadaEditor(value: string | null | undefined): DramaMtdadaEditor | null {
    if (!value || value === "mtdada") return "mtdada";
    return value === "previs" || value === "timeline" ? value : null;
}

/** 从制作台跳到画布时要投送或定位的对象。 */
export type DramaMtdadaFocus = { kind: "cast"; castId: string } | { kind: "segment"; episodeId: string; segmentIndex: number } | { kind: "episode"; episodeId: string } | { kind: "final"; episodeId: string };

export function encodeDramaMtdadaFocus(focus: DramaMtdadaFocus) {
    switch (focus.kind) {
        case "cast":
            return `cast:${focus.castId}`;
        case "segment":
            return `segment:${focus.episodeId}:${focus.segmentIndex}`;
        default:
            return `${focus.kind}:${focus.episodeId}`;
    }
}

export function parseDramaMtdadaFocus(value: string | null | undefined): DramaMtdadaFocus | null {
    const [kind, id, index] = (value || "").split(":");
    if (!id) return null;
    if (kind === "cast") return { kind, castId: id };
    if (kind === "segment") {
        const segmentIndex = Number(index);
        return Number.isInteger(segmentIndex) && segmentIndex >= 0 ? { kind, episodeId: id, segmentIndex } : null;
    }
    if (kind === "episode" || kind === "final") return { kind, episodeId: id };
    return null;
}

/** 作品的精修画布：服务端最近使用的关联画布，其次是本机尚未同步的关联画布，都没有时新建。 */
export async function resolveDramaMtdada(drama: { id: string; name: string }) {
    const { mtdadaId } = await getDramaMtdada(drama.id);
    if (mtdadaId) return mtdadaId;
    const local = useMtdadaStore
        .getState()
        .projects.filter((project) => project.projectId === drama.id)
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    if (local) return local.id;
    const created = await createMtdadaProjectWithRemoteSync(`${drama.name} · 精修画布`, drama.id);
    if (created.syncError) console.warn("精修画布已在本机创建，云端保存稍后重试", created.syncError);
    return created.id;
}

export function dramaMtdadaPath(mtdadaId: string, dramaId: string, focus?: DramaMtdadaFocus, editor: DramaMtdadaEditor = "mtdada") {
    if (editor !== "mtdada" && focus?.kind !== "segment") throw new Error("请选择需要精修的剧情段");
    const params = new URLSearchParams({ [DRAMA_MTDADA_PARAM]: dramaId });
    if (focus) params.set(DRAMA_MTDADA_FOCUS_PARAM, encodeDramaMtdadaFocus(focus));
    if (editor !== "mtdada") params.set(DRAMA_MTDADA_EDITOR_PARAM, editor);
    return `/mtdada/${encodeURIComponent(mtdadaId)}?${params.toString()}`;
}

export async function openDramaMtdadaPath(drama: { id: string; name: string }, focus?: DramaMtdadaFocus, editor: DramaMtdadaEditor = "mtdada") {
    if (editor !== "mtdada" && focus?.kind !== "segment") throw new Error("请选择需要精修的剧情段");
    return dramaMtdadaPath(await resolveDramaMtdada(drama), drama.id, focus, editor);
}

export type DramaMtdadaAssetItem = { resourceId: string; title?: string; category?: string };

const DRAMA_ASSET_BATCH = 64;

/**
 * 为投送到画布的短剧媒体登记素材记录并载入本机素材库：画布保存要求媒体节点由当前用户的素材引用资源。
 * 同一资源服务端只登记一次，重复投送直接复用。返回值里缺少的资源已不可用，由调用方决定是否继续。
 */
export async function ensureDramaMtdadaAssets(dramaId: string, items: DramaMtdadaAssetItem[]) {
    const byResource = new Map<string, DramaMtdadaAssetItem>();
    for (const item of items) if (item.resourceId && !byResource.has(item.resourceId)) byResource.set(item.resourceId, item);
    const pending = [...byResource.values()];
    const assetIds = new Map<string, string>();
    for (let offset = 0; offset < pending.length; offset += DRAMA_ASSET_BATCH) {
        const { assets } = await registerDramaMtdadaAssets(dramaId, pending.slice(offset, offset + DRAMA_ASSET_BATCH));
        for (const asset of assets) assetIds.set(asset.resourceId, asset.assetId);
    }
    if (assetIds.size) await loadAssetsForUse([...new Set(assetIds.values())]);
    return assetIds;
}

/**
 * 画布分镜交给短剧自动制作后，把原画布关联到新作品，成为它的精修画布；已关联其他项目的画布不改。
 * 本地关联立即生效；云端同步失败时返回提示文案由调用方展示，关联不回滚。
 */
export async function linkMtdadaToDrama(mtdadaId: string, dramaId: string): Promise<{ linked: boolean; warning?: string }> {
    const store = useMtdadaStore.getState();
    const mtdada = store.projects.find((project) => project.id === mtdadaId);
    if (!mtdada || mtdada.projectId) return { linked: false };
    store.updateProject(mtdadaId, { projectId: dramaId });
    try {
        await saveRemoteUserDataNow(mtdadaId);
        return { linked: true };
    } catch (error) {
        return { linked: true, warning: localSavedRemotePendingMessage("画布已在本机关联到新短剧", error) };
    }
}
