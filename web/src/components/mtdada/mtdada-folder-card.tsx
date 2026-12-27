import { App, Input } from "antd";
import { MtdadaAnchoredDropdown as Dropdown } from "./mtdada-anchored-dropdown";
import { Clock3, Download, FolderKanban, Layers3, LoaderCircle, MoreHorizontal, Pencil, Shapes, Trash2 } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { ProjectPreview } from "@/components/mtdada/mtdada-project-card";
import { useMtdadaExport } from "./use-mtdada-export";
import { formatAbsoluteDateTime, formatRelativeTime } from "@/lib/relative-time";
import { useMtdadaStore } from "@/stores/mtdada/use-mtdada-store";
import type { MtdadaLibrarySummary } from "@/services/api/user-data";
import { loadMtdadaProjectForEditing, saveRemoteUserDataNow } from "@/services/user-data-sync";
import { useMtdadaUiStore } from "@/stores/mtdada/use-mtdada-ui-store";
import { cn } from "@/lib/utils";

type MtdadaFolderCardProps = {
    project: MtdadaLibrarySummary;
    projectName?: string;
    onClick: () => void;
    onPrefetch?: () => void;
    opening?: boolean;
};

/**
 * 画布库卡片：内嵌圆角封面（最多三张媒体拼图）+ 标题 + 归属/更新时间页脚。
 * 节点数作为封面角标；重命名铅笔紧跟标题行尾，多选框与更多菜单浮在封面顶部，仅 hover/focus 显示，触屏常显。
 */
export function MtdadaFolderCard({ project, projectName, onClick, onPrefetch, opening = false }: MtdadaFolderCardProps) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const { exporting, exportProjects, canTransfer, transferHint } = useMtdadaExport();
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
    const updatedTitle = t("mtdadaB.folderCard.updatedTitle", { updated: formatAbsoluteDateTime(project.updatedAt), created: formatAbsoluteDateTime(project.createdAt) });

    const saveTitle = async () => {
        if (!editing) return;
        stopEditing();
        try {
            await loadMtdadaProjectForEditing(project.id);
            renameProject(project.id, editingTitle);
            await saveRemoteUserDataNow(project.id);
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("mtdadaB.common.renameFailed"));
        }
    };
    const exportProject = async () => {
        await exportProjects(
            async () => {
                const fullProject = await loadMtdadaProjectForEditing(project.id);
                if (!fullProject) throw new Error(t("mtdadaB.folderCard.notFound"));
                return [fullProject];
            },
            project.title || t("mtdadaB.common.mtdada"),
        );
    };

    const handleOpenKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!editing && !opening) onClick();
        }
    };

    return (
        <article className={cn("product-collection-card mtdada-collection-card", selected && "is-selected", editing && "is-editing", opening && "is-opening")} onPointerEnter={onPrefetch} onPointerDown={onPrefetch} onFocusCapture={onPrefetch}>
            <div className="mtdada-collection-open" role="button" tabIndex={0} aria-label={t("mtdadaB.folderCard.openMtdada", { title: project.title })} aria-busy={opening} onClick={() => !editing && !opening && onClick()} onKeyDown={handleOpenKeyDown}>
                <div className="mtdada-collection-preview">
                    <div className="mtdada-collection-preview-media" aria-hidden="true">
                        <ProjectPreview project={{ id: project.id, nodes: project.previewNodes }} preferLatestImage quiet mosaic />
                    </div>
                    <span className="mtdada-collection-badge" title={t("mtdadaB.folderCard.nodeCount", { count: project.nodeCount })}>
                        <Layers3 aria-hidden="true" />
                        <span>{project.nodeCount}</span>
                        <span className="sr-only">{t("mtdadaB.folderCard.nodesSuffix")}</span>
                    </span>
                    {opening ? (
                        <div className="mtdada-collection-opening">
                            <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
                            <span>正在打开</span>
                        </div>
                    ) : null}
                </div>
                <div className="mtdada-collection-body">
                    <div className="mtdada-collection-heading-row">
                        {editing ? (
                            <Input
                                className="mtdada-collection-title-input"
                                size="small"
                                value={editingTitle}
                                aria-label={t("mtdadaB.folderCard.mtdadaName")}
                                onChange={(event) => setEditingTitle(event.target.value)}
                                onClick={(event) => event.stopPropagation()}
                                onBlur={saveTitle}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") saveTitle();
                                    if (event.key === "Escape") stopEditing();
                                }}
                                autoFocus
                            />
                        ) : (
                            <span className="mtdada-collection-title" title={project.title}>
                                {project.title}
                            </span>
                        )}
                    </div>
                    <div className="mtdada-collection-footer">
                        <span className={cn("mtdada-collection-project", !projectName && "is-free")} title={projectName ? t("mtdadaB.folderCard.belongsToProject", { name: projectName }) : t("mtdadaB.folderCard.freeMtdadaHint")}>
                            {projectName ? <FolderKanban aria-hidden="true" /> : <Shapes aria-hidden="true" />}
                            <span>{projectName || t("mtdadaB.folderCard.freeMtdada")}</span>
                        </span>
                        <time className="mtdada-collection-updated" dateTime={project.updatedAt} title={updatedTitle}>
                            <Clock3 aria-hidden="true" />
                            {formatRelativeTime(project.updatedAt)}
                        </time>
                    </div>
                </div>
            </div>

            {!editing ? (
                <button
                    type="button"
                    className="product-icon-button mtdada-collection-rename"
                    aria-label={t("mtdadaB.folderCard.renameTitle", { title: project.title })}
                    title={t("mtdadaB.common.rename")}
                    onClick={(event) => {
                        event.stopPropagation();
                        startEditing(project.id, project.title);
                    }}
                >
                    <Pencil />
                </button>
            ) : null}

            <span className={cn("mtdada-collection-select", selected && "is-visible")} onClick={(event) => event.stopPropagation()}>
                <input type="checkbox" checked={selected} onChange={(event) => toggleSelected(project.id, event.target.checked)} aria-label={t("mtdadaB.folderCard.selectTitle", { title: project.title })} />
            </span>

            <div className="mtdada-collection-actions" onClick={(event) => event.stopPropagation()}>
                <Dropdown
                    trigger={["click"]}
                    placement="bottomRight"
                    menu={{
                        onClick: ({ domEvent }) => domEvent.stopPropagation(),
                        items: [
                            { key: "rename", icon: <Pencil className="size-3.5" />, label: t("mtdadaB.common.rename"), onClick: () => startEditing(project.id, project.title) },
                            { key: "export", icon: <Download className="size-3.5" />, label: <span title={transferHint}>{t("mtdadaB.folderCard.exportMtdada")}</span>, disabled: exporting || !canTransfer, onClick: () => void exportProject() },
                            { type: "divider" },
                            { key: "delete", danger: true, icon: <Trash2 className="size-3.5" />, label: t("common.delete"), onClick: () => setDeleteIds([project.id]) },
                        ],
                    }}
                >
                    <button
                        type="button"
                        className="product-icon-button mtdada-collection-more"
                        aria-label={t("mtdadaB.folderCard.mtdadaActions", { title: project.title })}
                        title={t("mtdadaB.common.moreActions")}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <MoreHorizontal />
                    </button>
                </Dropdown>
            </div>
        </article>
    );
}
