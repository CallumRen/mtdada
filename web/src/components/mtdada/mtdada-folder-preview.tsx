import React, { useEffect, useMemo, useState } from "react";
import { MtdadaAnchoredDropdown as Dropdown } from "./mtdada-anchored-dropdown";
import { useTranslation } from "react-i18next";
import { FileAudio, FileText, MoreHorizontal, Pencil, Plus, SlidersHorizontal, Video, Blocks } from "lucide-react";

import { MtdadaVideoPreviewImage } from "@/components/mtdada/mtdada-video-preview-image";
import { MTDADA_FOLDER_THEME_OPTIONS, resolveMtdadaFolderTheme, resolveMtdadaFolderThemeCover } from "@/lib/mtdada/mtdada-folder-theme";
import type { MtdadaFolderStyle, MtdadaFolderTheme, MtdadaNodeData } from "@/types/mtdada";
import { MtdadaNodeType } from "@/types/mtdada";
import { currentLocale, translate } from "@/i18n";

const FOLDER_STYLE_OPTIONS: Array<{ key: MtdadaFolderStyle; labelKey: string }> = [
    { key: "glass", labelKey: "mtdadaB.folderPreview.styleGlass" },
    { key: "stacked", labelKey: "mtdadaB.folderPreview.styleStacked" },
    { key: "midnight", labelKey: "mtdadaB.folderPreview.styleMidnight" },
    { key: "paper", labelKey: "mtdadaB.folderPreview.stylePaper" },
    { key: "cinema", labelKey: "mtdadaB.folderPreview.styleCinema" },
    { key: "compact", labelKey: "mtdadaB.folderPreview.styleCompact" },
];

export const MtdadaFolderPreview = React.memo(function MtdadaFolderPreview({
    data,
    childNodes,
    active,
    isDropTarget,
    readOnly,
    onToggleCollapsed,
    onTitleChange,
    onStyleChange,
    onThemeChange,
}: {
    data: MtdadaNodeData;
    childNodes: MtdadaNodeData[];
    active: boolean;
    isDropTarget: boolean;
    readOnly: boolean;
    onToggleCollapsed: (nodeId: string) => void;
    onTitleChange: (nodeId: string, title: string) => void;
    onStyleChange: (nodeId: string, style: MtdadaFolderStyle) => void;
    onThemeChange: (nodeId: string, theme: MtdadaFolderTheme) => void;
}) {
    const { t } = useTranslation();
    const style = data.metadata?.folder?.style || "glass";
    const theme = resolveMtdadaFolderTheme(data.metadata?.folder?.theme);
    const [editing, setEditing] = useState(false);
    const [title, setTitle] = useState(data.title);
    const previewNodes = useMemo(() => childNodes.filter(canPreviewFolderNode).slice(0, 3), [childNodes]);
    const themeCover = resolveMtdadaFolderThemeCover(theme, data.metadata?.folder?.themeCover);
    const showAdd = style === "glass" || childNodes.length === 0;
    const folderMenu = {
        selectedKeys: [`style:${style}`, `theme:${theme}`],
        items: [
            {
                key: "styles",
                label: t("mtdadaB.folderPreview.folderStyle"),
                children: FOLDER_STYLE_OPTIONS.map((item) => ({ key: `style:${item.key}`, label: t(item.labelKey) })),
            },
            {
                key: "themes",
                label: t("mtdadaB.folderPreview.theme"),
                children: MTDADA_FOLDER_THEME_OPTIONS.map((item) => ({ key: `theme:${item.key}`, label: item.label })),
            },
        ],
        onClick: ({ key }: { key: string }) => {
            if (key.startsWith("style:")) onStyleChange(data.id, key.slice(6) as MtdadaFolderStyle);
            if (key.startsWith("theme:")) onThemeChange(data.id, key.slice(6) as MtdadaFolderTheme);
        },
    };

    useEffect(() => setTitle(data.title), [data.title]);

    const commitTitle = () => {
        const next = title.trim() || t("mtdadaB.common.untitledFolder");
        setTitle(next);
        setEditing(false);
        onTitleChange(data.id, next);
    };

    return (
        <div className={`mtdada-folder-preview mtdada-folder-preview-${style}${active ? " is-active" : ""}${isDropTarget ? " is-drop-target" : ""}`}>
            <div className="mtdada-folder-back" aria-hidden>
                <FolderThemeMedia source={themeCover} />
            </div>

            <div className="mtdada-folder-paper-sheet" aria-hidden />

            <div className="mtdada-folder-preview-stack" aria-hidden>
                {(previewNodes.length ? previewNodes : [undefined, undefined]).map((node, index) => (
                    <div key={node?.id || `folder-placeholder-${index}`} className={`mtdada-folder-preview-card mtdada-folder-preview-card-${index + 1}`}>
                        <FolderNodeMedia node={node} />
                    </div>
                ))}
            </div>

            <div className="mtdada-folder-front">
                <div className="mtdada-folder-front-media" aria-hidden>
                    <FolderThemeMedia source={themeCover} />
                </div>
                <div className="mtdada-folder-front-tint" aria-hidden />

                <div className="mtdada-folder-copy">
                    {editing ? (
                        <input
                            autoFocus
                            className="mtdada-folder-title-input"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            onBlur={commitTitle}
                            onMouseDown={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") commitTitle();
                                if (event.key === "Escape") {
                                    setTitle(data.title);
                                    setEditing(false);
                                }
                            }}
                        />
                    ) : (
                        <button
                            type="button"
                            className="mtdada-folder-title"
                            title={readOnly ? data.title : t("mtdadaB.folderPreview.clickToRename", { title: data.title })}
                            onClick={(event) => {
                                event.stopPropagation();
                                if (!readOnly) setEditing(true);
                            }}
                            onDoubleClick={(event) => {
                                event.stopPropagation();
                                if (!readOnly) setEditing(true);
                            }}
                        >
                            <span>{data.title}</span>
                            {!readOnly ? <Pencil aria-hidden /> : null}
                        </button>
                    )}
                    <span className="mtdada-folder-meta">{style === "midnight" ? formatFolderDate(data.metadata?.folder?.createdAt) : t("mtdadaB.folderPreview.itemCount", { count: childNodes.length })}</span>
                </div>

                {!readOnly ? (
                    showAdd ? (
                        <button
                            type="button"
                            className="mtdada-folder-action mtdada-folder-add"
                            aria-label={t("mtdadaB.folderPreview.expandAndAdd")}
                            title={t("mtdadaB.folderPreview.expandAndAdd")}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                                event.stopPropagation();
                                onToggleCollapsed(data.id);
                            }}
                        >
                            <Plus />
                        </button>
                    ) : (
                        <Dropdown trigger={["click"]} menu={folderMenu}>
                            <button
                                type="button"
                                className="mtdada-folder-action mtdada-folder-options"
                                aria-label={t("mtdadaB.folderPreview.optionsLabel", { count: childNodes.length })}
                                title={t("mtdadaB.folderPreview.switchStyle")}
                                onMouseDown={(event) => event.stopPropagation()}
                                onClick={(event) => event.stopPropagation()}
                            >
                                <MoreHorizontal />
                            </button>
                        </Dropdown>
                    )
                ) : null}

                {!readOnly && showAdd ? (
                    <Dropdown trigger={["click"]} menu={folderMenu}>
                        <button
                            type="button"
                            className="mtdada-folder-style-trigger"
                            aria-label={t("mtdadaB.folderPreview.switchStyle")}
                            title={t("mtdadaB.folderPreview.switchStyle")}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => event.stopPropagation()}
                        >
                            <MoreHorizontal />
                        </button>
                    </Dropdown>
                ) : null}

                {readOnly && childNodes.length > 0 ? <span className="mtdada-folder-count">{childNodes.length}</span> : null}
            </div>
        </div>
    );
});

function canPreviewFolderNode(node: MtdadaNodeData) {
    return node.type !== MtdadaNodeType.Frame;
}

function FolderThemeMedia({ source }: { source: string }) {
    return <img src={source} alt="" loading="eager" decoding="async" draggable={false} />;
}

function FolderNodeMedia({ node }: { node?: MtdadaNodeData }) {
    if (node?.type === MtdadaNodeType.Image && node.metadata?.content) {
        return <img src={node.metadata.content} alt="" loading="lazy" decoding="async" draggable={false} />;
    }
    if (node?.type === MtdadaNodeType.Video) return <MtdadaVideoPreviewImage node={node} alt="" loading="lazy" decoding="async" draggable={false} fallback={<Video className="mtdada-folder-file-icon" />} />;
    if (node?.type === MtdadaNodeType.Drawing && (node.metadata?.drawingPreviewUrl || node.metadata?.content)) {
        return <img src={node.metadata.drawingPreviewUrl || node.metadata.content} alt="" loading="lazy" decoding="async" draggable={false} />;
    }
    if (node?.type === MtdadaNodeType.Audio) return <FileAudio className="mtdada-folder-file-icon" />;
    if (node?.type === MtdadaNodeType.Skill) return <Blocks className="mtdada-folder-file-icon" />;
    if (node?.type === MtdadaNodeType.Config) return <SlidersHorizontal className="mtdada-folder-file-icon" />;
    if (node?.type === MtdadaNodeType.Text || node?.type === MtdadaNodeType.Script) {
        return <span className="mtdada-folder-text-preview">{node.metadata?.content || node.title}</span>;
    }
    if (node) return <FileText className="mtdada-folder-file-icon" />;
    return <span className="mtdada-folder-file-sheet" />;
}

function formatFolderDate(value?: string) {
    const date = value ? new Date(value) : new Date();
    if (Number.isNaN(date.getTime())) return translate("mtdadaB.folderPreview.justCreated");
    return new Intl.DateTimeFormat(currentLocale(), { month: "short", day: "numeric" }).format(date);
}
