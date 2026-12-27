import { workspacePath } from "@/lib/workspace-routes";
import { Check, Clapperboard, CloudUpload, Download, FileText, Frame, Image as ImageIcon, MoreHorizontal, Music2, Pencil, Play, Plus, Settings2, SquareDashed, Trash2, Video, X, Blocks } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { App, Dropdown, Input } from "antd";

import { useMtdadaStore, type MtdadaProject } from "@/stores/mtdada/use-mtdada-store";
import { useMtdadaUiStore } from "@/stores/mtdada/use-mtdada-ui-store";
import { useMtdadaExport } from "./use-mtdada-export";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import { resourceFileUrl, resourceIdFromStorageKey } from "@/services/api/resources";
import { resolveBackendApiUrl } from "@/stores/use-config-store";
import { CachedResourceImage } from "@/components/cached-resource-image";
import { MediaPlaceholder } from "@/components/ui/product/media-placeholder";
import { cn } from "@/lib/utils";
import { useSyncProgressStore } from "@/stores/use-sync-progress-store";
import { resolveMediaUrl } from "@/services/file-storage";
import { hasRemoteUserDataSyncSession, loadMtdadaProjectForEditing, saveRemoteUserDataNow } from "@/services/user-data-sync";
import { RelativeTime } from "@/components/ui/product/relative-time";

type ProjectPreviewMedia = { node: MtdadaNodeData; url: string; storageKey?: string };
const projectPreviewMediaCache = new WeakMap<MtdadaNodeData[], { first?: ProjectPreviewMedia; latest?: ProjectPreviewMedia }>();

export function MtdadaCreateCard({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
    return (
        <button type="button" className="app-mtdada-create-card" disabled={disabled} onClick={onClick}>
            <span className="app-mtdada-create-preview">
                <Plus className="app-mtdada-create-icon" />
            </span>
            <span className="app-mtdada-create-title">新建画布</span>
            <span className="app-mtdada-create-meta">从空白开始</span>
        </button>
    );
}

export function MtdadaProjectCard({ project, projectName, variant = "library", readOnly = false, footer }: { project: MtdadaProject; projectName?: string; variant?: "library" | "recent"; readOnly?: boolean; footer?: ReactNode }) {
    const { message } = App.useApp();
    const { exporting, exportProjects, canTransfer, transferHint } = useMtdadaExport();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const renameProject = useMtdadaStore((state) => state.renameProject);
    const selectedIds = useMtdadaUiStore((state) => state.selectedProjectIds);
    const editingId = useMtdadaUiStore((state) => state.editingProjectId);
    const editingTitle = useMtdadaUiStore((state) => state.editingProjectTitle);
    const startEditing = useMtdadaUiStore((state) => state.startEditingProject);
    const setEditingTitle = useMtdadaUiStore((state) => state.setEditingProjectTitle);
    const stopEditing = useMtdadaUiStore((state) => state.stopEditingProject);
    const toggleSelected = useMtdadaUiStore((state) => state.toggleSelectedProjectId);
    const setDeleteIds = useMtdadaUiStore((state) => state.setDeleteProjectIds);
    const editing = editingId === project.id;
    const selected = selectedIds.includes(project.id);
    const open = () => navigate(workspacePath(`/mtdada/${project.id}${searchParams.size ? `?${searchParams}` : ""}`));
    const saveTitle = async () => {
        stopEditing();
        if (!hasRemoteUserDataSyncSession()) {
            renameProject(project.id, editingTitle);
            return;
        }
        try {
            await loadMtdadaProjectForEditing(project.id);
            renameProject(project.id, editingTitle);
            await saveRemoteUserDataNow(project.id);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "重命名失败");
        }
    };

    const compact = variant === "recent";
    return (
        <article className={cn("app-mtdada-project-card group h-full cursor-pointer", compact ? "is-recent" : "is-library", selected && "is-selected")} onClick={() => (!editing || readOnly) && open()}>
            <div className="app-mtdada-project-preview relative">
                <button
                    type="button"
                    className={cn("mtdada-project-preview-button block w-full overflow-hidden text-left", compact ? "aspect-[16/10]" : "aspect-video")}
                    onClick={(event) => {
                        event.stopPropagation();
                        open();
                    }}
                >
                    <ProjectPreview project={project} />
                </button>
                {!compact && !readOnly ? (
                    <span className={`mtdada-project-select ${selected ? "is-visible" : ""}`} onClick={(event) => event.stopPropagation()}>
                        <input type="checkbox" checked={selected} onChange={(event) => toggleSelected(project.id, event.target.checked)} className="app-mtdada-project-checkbox" aria-label={`选择 ${project.title}`} />
                    </span>
                ) : null}
                <div className="mtdada-project-cover-meta" aria-hidden="true">
                    <span className="mtdada-project-node-count">{project.nodes.length} 节点</span>
                </div>
            </div>

            <div className={cn("app-mtdada-project-body", compact ? "is-compact" : "")}>
                <div className="mtdada-project-heading-row">
                    {editing && !readOnly ? (
                        <Input
                            className="mtdada-project-title-input"
                            value={editingTitle}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => setEditingTitle(event.target.value)}
                            onKeyDown={(event) => event.key === "Enter" && saveTitle()}
                            autoFocus
                        />
                    ) : (
                        <button
                            type="button"
                            className="mtdada-project-title-button"
                            onClick={(event) => {
                                event.stopPropagation();
                                open();
                            }}
                        >
                            <h2>{project.title}</h2>
                        </button>
                    )}
                    {editing && !readOnly ? (
                        <div className="mtdada-project-actions" onClick={(event) => event.stopPropagation()}>
                            <button type="button" onClick={saveTitle} aria-label="保存名称">
                                <Check className="size-3.5" />
                            </button>
                            <button type="button" onClick={stopEditing} aria-label="取消重命名">
                                <X className="size-3.5" />
                            </button>
                        </div>
                    ) : !readOnly ? (
                        <div className="mtdada-project-actions" onClick={(event) => event.stopPropagation()}>
                            <button type="button" onClick={() => startEditing(project.id, project.title)} aria-label={`重命名 ${project.title}`} title="重命名">
                                <Pencil className="size-3.5" />
                            </button>
                            <Dropdown
                                trigger={["click"]}
                                menu={{
                                    onClick: ({ domEvent }) => domEvent.stopPropagation(),
                                    items: [
                                        {
                                            key: "export",
                                            icon: <Download className="size-3.5" />,
                                            label: <span title={transferHint}>导出画布</span>,
                                            disabled: exporting || !canTransfer,
                                            onClick: () => void exportProjects(async () => [project], project.title || "画布"),
                                        },
                                        { type: "divider" },
                                        { key: "delete", danger: true, icon: <Trash2 className="size-3.5" />, label: "删除", onClick: () => setDeleteIds([project.id]) },
                                    ],
                                }}
                            >
                                <button type="button" aria-label={`${project.title} 画布操作`} title="更多操作">
                                    <MoreHorizontal className="size-4" />
                                </button>
                            </Dropdown>
                        </div>
                    ) : null}
                </div>
                <div className="mtdada-project-stats">
                    <span>{projectName || "自由画布"}</span>
                    <span aria-hidden="true">·</span>
                    <RelativeTime value={project.updatedAt} suffix="修改" />
                </div>
                {footer ? (
                    <div className="mtdada-project-card-footer" onClick={(event) => event.stopPropagation()}>
                        {footer}
                    </div>
                ) : null}
            </div>
        </article>
    );
}

/**
 * quiet：内容库卡片用的安静占位。空白画布与仅视频画布共用同一张浅渐变底 + 42px 图标 tile，
 * 不再输出「空白画布 / 等待第一幕」文案；其他调用方保持原有占位。
 */
export function ProjectPreview({ project, preferLatestImage = false, quiet = false, mosaic = false }: { project: Pick<MtdadaProject, "id" | "nodes">; preferLatestImage?: boolean; quiet?: boolean; mosaic?: boolean }) {
    const syncProgress = useSyncProgressStore((state) => state.syncingProjects[project.id]);
    const isSyncing = Boolean(syncProgress && (syncProgress.phase === "uploading" || syncProgress.phase === "saving"));
    const media = projectPreviewMedia(project.nodes, preferLatestImage);
    const mosaicItems = mosaic ? projectPreviewMediaList(project.nodes, 3, preferLatestImage) : [];
    const quietPlaceholder = (icon: ReactNode, kind: "empty" | "video") => (
        <div className="mtdada-project-placeholder size-full" data-kind={kind}>
            <span className="mtdada-project-placeholder-tile">{icon}</span>
        </div>
    );

    const content = mosaicItems.length ? (
        <div className="mtdada-project-mosaic size-full" data-count={mosaicItems.length}>
            {mosaicItems.map((item, index) => (
                <span key={item.node.id || index} className="mtdada-project-mosaic-cell">
                    <ProjectPreviewTile media={item} />
                </span>
            ))}
        </div>
    ) : quiet && media?.node.type === MtdadaNodeType.Video ? (
        quietPlaceholder(<Video aria-hidden="true" />, "video")
    ) : quiet && !media && !project.nodes.length ? (
        quietPlaceholder(<SquareDashed aria-hidden="true" />, "empty")
    ) : media ? (
        <div className="mtdada-project-media size-full">
            {media.node.type === MtdadaNodeType.Video ? (
                <div className="mtdada-project-video size-full">
                    <Video className="size-8" aria-label={media.node.title || "项目视频"} />
                </div>
            ) : (
                <CachedResourceImage
                    storageKey={media.storageKey}
                    src={media.url}
                    alt={media.node.title || "项目图片"}
                    loading="lazy"
                    decoding="async"
                    className="size-full min-h-0 object-cover"
                    fallback={<MediaPlaceholder failed />}
                    loadingFallback={<MediaPlaceholder label="正在读取封面" />}
                />
            )}
        </div>
    ) : !project.nodes.length ? (
        <div className="mtdada-project-empty size-full">
            <Plus className="mtdada-project-empty-icon" />
            <span>空白画布</span>
            <small>等待第一幕</small>
        </div>
    ) : (
        <div className="mtdada-project-preview-mtdada relative size-full overflow-hidden">
            {buildNodePreviewLayout(project.nodes.slice(0, 8)).map(({ node, style }) => {
                const presentation = getNodePresentation(node);
                return (
                    <span key={node.id} className="mtdada-project-preview-node absolute flex min-w-0 items-center gap-2 overflow-hidden" style={style}>
                        <span className="mtdada-project-preview-node-icon">{presentation.icon}</span>
                        <span className="mtdada-project-preview-node-label">{node.title || presentation.label}</span>
                    </span>
                );
            })}
        </div>
    );

    return (
        <div className="relative size-full overflow-hidden">
            {content}
            {isSyncing && syncProgress ? (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-stone-950/75 p-3 text-center backdrop-blur-sm transition-opacity duration-200 pointer-events-none select-none" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-2 text-amber-400">
                        <CloudUpload className="size-4 animate-bounce" />
                        <span className="text-xs font-medium tracking-wide">云端同步中</span>
                    </div>
                    <div className="w-full max-w-[150px] space-y-1">
                        {syncProgress.total > 0 ? (
                            <>
                                <div className="flex items-center justify-between text-[var(--fs-label)] text-white/80">
                                    <span>媒体上传</span>
                                    <span className="font-mono text-amber-300">
                                        {syncProgress.completed}/{syncProgress.total}
                                    </span>
                                </div>
                                <div className="h-1 w-full overflow-hidden rounded-full bg-white/20">
                                    <div
                                        className="h-full bg-gradient-to-r from-amber-400 to-orange-400 transition-all duration-200"
                                        style={{
                                            width: `${Math.max(8, Math.round((syncProgress.completed / syncProgress.total) * 100))}%`,
                                        }}
                                    />
                                </div>
                            </>
                        ) : (
                            <div className="text-[var(--fs-label)] text-white/80">正在写入云端结构...</div>
                        )}
                        <div className="text-[var(--fs-label)] text-white/60">请勿关闭或刷新浏览器</div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}

export function projectPreviewMedia(nodes: MtdadaNodeData[], preferLatestImage = false) {
    let cached = projectPreviewMediaCache.get(nodes);
    if (!cached) {
        let firstMedia: ProjectPreviewMedia | undefined;
        let firstImage: ProjectPreviewMedia | undefined;
        let latestMedia: ProjectPreviewMedia | undefined;
        let latestImage: ProjectPreviewMedia | undefined;
        for (const node of nodes) {
            if (node.type !== MtdadaNodeType.Image && node.type !== MtdadaNodeType.Video) continue;
            const url = getNodeMediaUrl(node);
            if (!isPreviewUrl(url)) continue;
            const media = { node, url, storageKey: node.metadata?.storageKey };
            firstMedia ||= media;
            latestMedia = media;
            if (node.type === MtdadaNodeType.Image) {
                firstImage ||= media;
                latestImage = media;
            }
        }
        cached = { first: firstImage || firstMedia, latest: latestImage || latestMedia };
        projectPreviewMediaCache.set(nodes, cached);
    }
    return preferLatestImage ? cached.latest : cached.first;
}

/** 封面拼图用：图片优先（视频首帧依赖浏览器解码，不稳定），同类型内按 preferLatest 决定先新后旧。 */
export function projectPreviewMediaList(nodes: MtdadaNodeData[], limit: number, preferLatest = false) {
    const items: ProjectPreviewMedia[] = [];
    for (const node of nodes) {
        if (node.type !== MtdadaNodeType.Image && node.type !== MtdadaNodeType.Video) continue;
        const url = getNodeMediaUrl(node);
        if (isPreviewUrl(url)) items.push({ node, url, storageKey: node.metadata?.storageKey });
    }
    if (preferLatest) items.reverse();
    const images = items.filter((item) => item.node.type === MtdadaNodeType.Image);
    const videos = items.filter((item) => item.node.type === MtdadaNodeType.Video);
    return [...images, ...videos].slice(0, limit);
}

function ProjectPreviewTile({ media }: { media: ProjectPreviewMedia }) {
    if (media.node.type !== MtdadaNodeType.Video) {
        return <CachedResourceImage storageKey={media.storageKey} src={media.url} variant="thumbnail" alt="" loading="lazy" decoding="async" fallback={<MediaPlaceholder failed />} loadingFallback={<span className="mtdada-project-mosaic-loading" />} />;
    }
    return <ProjectPreviewVideoFrame media={media} />;
}

/** 视频封面：远程资源先换取授权播放地址，再只加载 metadata 并解码首帧。 */
function ProjectPreviewVideoFrame({ media }: { media: ProjectPreviewMedia }) {
    const identity = media.storageKey || media.url;
    const [resolved, setResolved] = useState<{ identity: string; url: string; failed: boolean }>({ identity: "", url: "", failed: false });
    const [failedIdentity, setFailedIdentity] = useState("");
    useEffect(() => {
        let cancelled = false;
        void resolveMediaUrl(media.storageKey, media.url, "playback")
            .catch(() => resolveMediaUrl(media.storageKey, media.url, "original"))
            .then((url) => {
                if (!cancelled) setResolved({ identity, url: url || "", failed: !url });
            })
            .catch(() => {
                if (!cancelled) setResolved({ identity, url: "", failed: true });
            });
        return () => {
            cancelled = true;
        };
    }, [identity, media.storageKey, media.url]);
    const current = resolved.identity === identity ? resolved : null;
    if (current?.failed || failedIdentity === identity) {
        return (
            <span className="mtdada-project-placeholder size-full" data-kind="video">
                <span className="mtdada-project-placeholder-tile">
                    <Video aria-hidden="true" />
                </span>
            </span>
        );
    }
    if (!current?.url) return <span className="mtdada-project-mosaic-loading" />;
    return (
        <>
            <video
                src={current.url}
                muted
                playsInline
                preload="metadata"
                tabIndex={-1}
                aria-hidden="true"
                onLoadedMetadata={(event) => {
                    // 仅加载 metadata 时部分浏览器不绘制首帧；轻微 seek 强制解码一帧作为封面。
                    const video = event.currentTarget;
                    if (video.currentTime === 0 && Number.isFinite(video.duration) && video.duration > 0) video.currentTime = Math.min(0.001, video.duration);
                }}
                onError={() => setFailedIdentity(identity)}
            />
            <span className="mtdada-project-mosaic-play" aria-hidden="true">
                <Play />
            </span>
        </>
    );
}

function getNodeMediaUrl(node: MtdadaNodeData) {
    const resourceId = resourceIdFromStorageKey(node.metadata?.storageKey);
    if (resourceId) return resourceFileUrl(resourceId);
    return resolveBackendApiUrl(node.metadata?.previewContent || node.metadata?.content || "");
}

function buildNodePreviewLayout(nodes: MtdadaNodeData[]) {
    const minX = Math.min(...nodes.map((node) => node.position.x));
    const minY = Math.min(...nodes.map((node) => node.position.y));
    const maxX = Math.max(...nodes.map((node) => node.position.x + node.width));
    const maxY = Math.max(...nodes.map((node) => node.position.y + node.height));
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    return nodes.map((node) => {
        const left = 6 + ((node.position.x - minX) / spanX) * 70;
        const top = 8 + ((node.position.y - minY) / spanY) * 66;
        const width = Math.min(92 - left, Math.max(16, Math.min(38, (node.width / spanX) * 78)));
        const height = Math.min(94 - top, Math.max(13, Math.min(24, (node.height / spanY) * 72)));
        return { node, style: { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` } };
    });
}

function getNodePresentation(node: MtdadaNodeData) {
    switch (node.type) {
        case MtdadaNodeType.Text:
            return { label: "文本", icon: <FileText className="size-3.5" /> };
        case MtdadaNodeType.Script:
            return { label: "分镜脚本", icon: <Clapperboard className="size-3.5" /> };
        case MtdadaNodeType.Image:
            return { label: "图片", icon: <ImageIcon className="size-3.5" /> };
        case MtdadaNodeType.Video:
            return { label: "视频", icon: <Video className="size-3.5" /> };
        case MtdadaNodeType.Audio:
            return { label: "音频", icon: <Music2 className="size-3.5" /> };
        case MtdadaNodeType.Drawing:
            return { label: "绘图", icon: <Pencil className="size-3.5" /> };
        case MtdadaNodeType.Frame:
            return { label: "背板", icon: <Frame className="size-3.5" /> };
        case MtdadaNodeType.Config:
            return { label: "生成配置", icon: <Settings2 className="size-3.5" /> };
        default:
            return { label: "技能", icon: <Blocks className="size-3.5" /> };
    }
}

function isPreviewUrl(value?: string) {
    return Boolean(value && /^(https?:|blob:|data:image\/|data:video\/|\/api\/)/.test(value));
}

export function formatProjectTime(value: string) {
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) return "刚刚修改";
    const elapsed = Math.max(0, Date.now() - timestamp);
    const minutes = Math.floor(elapsed / 60000);
    if (minutes < 1) return "刚刚修改";
    if (minutes < 60) return `${minutes} 分钟前修改`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} 小时前修改`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前修改`;
    return new Date(value).toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" }) + " 修改";
}
