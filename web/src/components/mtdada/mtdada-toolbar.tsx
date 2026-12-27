import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { Switch } from "@/components/ui/base/switch";
import { Ellipsis, Palette, Info, Settings2 } from "lucide-react";

import { FloatingDock } from "@/components/ui/aceternity/floating-dock";
import { SpotlightSurface } from "@/components/ui/aceternity/spotlight-surface";
import { MtdadaAppearanceControls } from "@/components/mtdada/mtdada-appearance-controls";
import { useMtdadaOverlayLayer } from "@/components/mtdada/mtdada-overlay-layer";
import { MtdadaCreateMenu, type MtdadaCreateCommand } from "@/components/mtdada/mtdada-create-menu";
import { useMtdadaCreateCommands } from "@/components/mtdada/use-mtdada-create-commands";
import { ToolbarSettingsModal } from "@/components/mtdada/toolbars/toolbar-settings-modal";
import { MtdadaToolbarMoreMenu } from "./toolbars/mtdada-toolbar-more-menu";
import { aceternityMotion } from "@/lib/aceternity-motion";
import { mtdadaDockStyle } from "@/lib/mtdada/mtdada-aceternity-style";
import type { MtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import { mtdadaThemes, type MtdadaBackgroundMode, type MtdadaTheme } from "@/lib/mtdada-theme";
import { readToolbarPrefs, resolveMainToolbarLayout, type ToolContext, type ToolbarHandlers, type ToolbarPrefs } from "@/lib/mtdada/tool-registry";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import { useTranslation } from "react-i18next";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { MtdadaNodeTypeId, MtdadaToolMode, MtdadaWorkspaceMode } from "@/types/mtdada";
import "./mtdada-bottom-toolbar.css";

export function MtdadaToolbar({
    selectedCount,
    workspaceMode,
    mtdadaTool,
    onToolChange,
    isProjectLinked,
    canUndo,
    canRedo,
    appearance,
    backgroundMode,
    showImageInfo,
    onAddImage,
    onAddVideo,
    onAddAudio,
    onAddText,
    onChooseStyle,
    onAddScript,
    onAddFrame,
    onAddFolder,
    onAddDrawing,
    onAddExtensionNode,
    onAddWorkflow,
    onOpenPrevis,
    onUndo,
    onRedo,
    onUpload,
    onDelete,
    onClear,
    onDeselect,
    onAppearanceChange,
    onSaveAppearanceDefault,
    onBackgroundModeChange,
    onShowImageInfoChange,
    onOpenWorkspace,
    onOpenMyAssets,
    onOpenProjectCharacters,
    onOpenPoseLibrary,
    compact = false,
}: {
    selectedCount: number;
    workspaceMode: MtdadaWorkspaceMode;
    mtdadaTool: MtdadaToolMode;
    onToolChange: (tool: MtdadaToolMode) => void;
    isProjectLinked: boolean;
    canUndo: boolean;
    canRedo: boolean;
    appearance: MtdadaAppearance;
    backgroundMode: MtdadaBackgroundMode;
    showImageInfo: boolean;
    onAddImage: () => void;
    onAddVideo: () => void;
    onAddAudio: () => void;
    onAddText: () => void;
    onChooseStyle: () => void;
    onAddScript: () => void;
    onAddFrame: () => void;
    onAddFolder: () => void;
    onAddDrawing: () => void;
    onAddExtensionNode: (type: MtdadaNodeTypeId) => void;
    onAddWorkflow: () => void;
    onOpenPrevis: () => void;
    onUndo: () => void;
    onRedo: () => void;
    onUpload: () => void;
    onDelete: () => void;
    onClear: () => void;
    onDeselect: () => void;
    onAppearanceChange: (appearance: MtdadaAppearance) => void;
    onSaveAppearanceDefault: (appearance: MtdadaAppearance) => void;
    onBackgroundModeChange: (mode: MtdadaBackgroundMode) => void;
    onShowImageInfoChange: (show: boolean) => void;
    onOpenWorkspace?: () => void;
    onOpenMyAssets: () => void;
    onOpenProjectCharacters: () => void;
    onOpenPoseLibrary?: () => void;
    /** 紧凑尺寸：短剧精修画布把视野留给节点。 */
    compact?: boolean;
}) {
    const { t } = useTranslation();
    const rootRef = useRef<HTMLDivElement>(null);
    const { bringToFront, zIndex } = useMtdadaOverlayLayer("main-toolbar", "var(--z-toolbar)");
    const dockRef = useRef<HTMLDivElement>(null);
    const colorTheme = useActiveTheme();
    const theme = mtdadaThemes[colorTheme];
    const [panel, setPanel] = useState<"add" | "appearance" | "more" | null>(null);
    const panelAnchor = useRef<HTMLElement | null>(null);
    const moreId = useId();
    const moreLabel = t("mtdadaC.toolbar.moreTools", "更多工具");
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [panelX, setPanelX] = useState("50%");
    const [prefs, setPrefs] = useState<ToolbarPrefs | null>(() => readToolbarPrefs("main"));

    useEffect(() => {
        if (panel) bringToFront();
    }, [panel, bringToFront]);

    // 设置面板关闭后重新读取偏好（用户可能调整了排序/显隐）
    useEffect(() => {
        if (!settingsOpen) setPrefs(readToolbarPrefs("main"));
    }, [settingsOpen]);

    const togglePanel = (next: NonNullable<typeof panel>, event: ReactMouseEvent<HTMLElement>, width: number) => {
        if (dockRef.current?.contains(event.currentTarget)) panelAnchor.current = event.currentTarget;
        if (panelAnchor.current) setPanelX(getPanelX(dockRef.current, panelAnchor.current, width));
        setPanel((current) => (current === next ? null : next));
    };
    const runAddAction = (action: () => void) => {
        action();
        setPanel(null);
    };

    // 点击外部关闭浮层面板
    useEffect(() => {
        if (!panel) return;
        const closeFloatingPanels = (event: PointerEvent) => {
            const element = event.target instanceof Element ? event.target : null;
            if (panelAnchor.current?.contains(element)) return;
            if (rootRef.current?.contains(element) && !dockRef.current?.contains(element)) return;
            if (element?.closest(".ant-color-picker,.ant-popover")) return;
            setPanel(null);
        };
        document.addEventListener("pointerdown", closeFloatingPanels, true);
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            setPanel(null);
            panelAnchor.current?.focus({ preventScroll: true });
        };
        document.addEventListener("keydown", closeOnEscape, true);
        return () => {
            document.removeEventListener("pointerdown", closeFloatingPanels, true);
            document.removeEventListener("keydown", closeOnEscape, true);
        };
    }, [panel]);

    // 构建 handlers（主工具栏只需要部分回调，其余用 no-op 占位满足类型）
    const handlers: ToolbarHandlers = {
        onToolChange,
        onDeselect,
        onUndo,
        onRedo,
        onClear,
        onAddText,
        onAddImage,
        onAddVideo,
        onAddAudio,
        onAddScript,
        onAddFrame,
        onAddFolder,
        onAddDrawing,
        onAddExtensionNode,
        onAddWorkflow,
        onChooseStyle,
        onOpenPrevis,
        onUpload,
        onOpenWorkspace,
        onOpenMyAssets,
        onOpenProjectCharacters,
        onOpenPoseLibrary,
        onBackgroundModeChange,
        onShowImageInfoChange,
        onToggleAddPanel: (event) => togglePanel("add", event, 420),
        onToggleAppearancePanel: (event) => togglePanel("appearance", event, 296),
        onToggleSettingsPanel: () => {
            setPanel(null);
            setSettingsOpen(true);
        },
        onDeleteSelected: onDelete,
        // 以下为多选/节点悬停工具栏回调，主工具栏不使用，用 no-op 占位
        onAlign: () => {},
        onArrange: () => {},
        onCreateStoryboard: () => {},
        onCreateFrame: () => {},
        onCreateReferenceGroup: () => {},
        onBatchConnect: () => {},
        onSendSelectionToAgent: () => {},
        onNodeInfo: () => {},
        onNodeDelete: () => {},
        onNodeRetry: () => {},
        onNodeEditText: () => {},
        onNodeDecreaseFont: () => {},
        onNodeIncreaseFont: () => {},
        onNodeToggleDialog: () => {},
        onNodeAnnotate: () => {},
        onNodeGenerateImage: () => {},
        onNodeUpload: () => {},
        onNodeDownload: () => {},
        onNodeSaveAsset: () => {},
        onNodeRegionEdit: () => {},
        onNodeImageEdit: () => {},
        onNodeRemoveBackground: () => {},
        onNodeEmotion: () => {},
        onNodePortraitTexture: () => {},
        onNodeCrop: () => {},
        onNodeSplit: () => {},
        onNodeUpscale: () => {},
        onNodeSuperResolve: () => {},
        onNodeAngle: () => {},
        onNodeViewImage: () => {},
        onNodeExtractVideoFrames: () => {},
        onNodeExtractAudioFromVideo: () => {},
        onNodeTrimVideoSegments: () => {},
        onNodeSubtitles: () => {},
        onNodeTimeline: () => {},
        onNodeReversePrompt: () => {},
        onNodeToggleFreeResize: () => {},
        onNodeToggleLocked: () => {},
        onNodeCopyPrompt: () => {},
    } as ToolbarHandlers;

    const ctx: ToolContext = {
        selectedCount,
        selectedNodeTypes: new Set(),
        selectedVideoCount: 0,
        mtdadaTool,
        workspaceMode,
        isProjectLinked,
        canUndo,
        canRedo,
        extractingVideoFrames: false,
        extractingAudio: false,
        trimmingVideo: false,
        mergingVideos: false,
        addPanelOpen: panel === "add",
        appearancePanelOpen: panel === "appearance",
        settingsPanelOpen: settingsOpen,
        handlers,
    };

    const mobile = useMediaQuery("(max-width: 767px)");
    const { dock, more, destructive } = resolveMainToolbarLayout(ctx, prefs, mobile ? 1 : 4);
    const settingsCommand = { id: "tool-settings", label: t("mtdadaC.toolbar.settings", "工具栏设置"), icon: <Settings2 />, onClick: handlers.onToggleSettingsPanel };

    // 中央空白起点与主工具栏共用同一份命令解析，避免素材类型和插件节点逐渐分叉。
    const createCommands = useMtdadaCreateCommands(ctx, runAddAction);

    return (
        <div
            ref={rootRef}
            data-mtdada-no-zoom
            className="mtdada-main-toolbar pointer-events-none absolute inset-x-[var(--mtdada-inset-x)] bottom-[var(--mtdada-inset-y)] flex justify-center"
            style={{ zIndex }}
            onPointerDownCapture={bringToFront}
            onFocusCapture={bringToFront}
        >
            <AnimatePresence>{panel === "add" ? <AddNodeMenu x={panelX} theme={theme} commands={createCommands} /> : null}</AnimatePresence>

            {/* mtdada-zoom-controls 按底部同排规则（mtdadaBottomRowLayout）写入 --mtdada-main-toolbar-shift。 */}
            <FloatingDock
                ref={dockRef}
                items={[...dock, { id: "tool-more", label: moreLabel, icon: <Ellipsis />, expands: true, menuId: moreId, active: panel === "more", onClick: (event) => togglePanel("more", event, 192) }]}
                variant="toolbar"
                size={compact ? "compact" : "default"}
                className="mtdada-floating-dock mtdada-bottom-dock pointer-events-auto relative left-[var(--mtdada-main-toolbar-shift,0px)]"
                style={mtdadaDockStyle(theme, "var(--cn-muted)")}
            />

            {panel === "more" && (
                <MtdadaToolbarMoreMenu
                    id={moreId}
                    label={moreLabel}
                    x={panelX}
                    commands={[...more, settingsCommand]}
                    destructive={destructive}
                    onDismiss={() => setPanel(null)}
                    onChoose={(command, event) => {
                        setPanel(null);
                        panelAnchor.current?.focus({ preventScroll: true });
                        command.onClick?.(event);
                    }}
                />
            )}

            <AnimatePresence>
                {panel === "appearance" ? (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: aceternityMotion.duration.panel, ease: aceternityMotion.easing.enter }}
                        className="pointer-events-auto absolute bottom-[var(--mtdada-dock-popover-offset)] z-[var(--dock-z-popover)] w-[296px] max-w-full"
                        style={{ left: panelX || "50%", transformOrigin: "bottom center", x: "-50%" }}
                    >
                        <SpotlightSurface
                            role="region"
                            aria-label={t("mtdadaC.toolbar.appearance")}
                            spotlightColor={theme.toolbar.itemHover}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0, transition: { duration: 0 } }}
                            transition={{ duration: aceternityMotion.duration.instant, ease: aceternityMotion.easing.enter }}
                            className="aceternity-floating-panel flex flex-col overflow-hidden rounded-[var(--panel-radius)] border p-2 backdrop-blur-2xl"
                            contentClassName="relative z-[1] min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain thin-scrollbar"
                            data-mtdada-wheel-scroll
                            style={{ maxHeight: "calc(100dvh - var(--mtdada-inset-y) - var(--mtdada-dock-popover-offset) - 12px)", background: theme.spatial.elevated, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
                            onWheel={(event) => event.stopPropagation()}
                        >
                            <PanelHeading icon={<Palette className="size-4" />} title={t("mtdadaC.toolbar.appearance")} subtitle={t("mtdadaC.toolbar.appearanceSubtitle")} theme={theme} />
                            <MtdadaAppearanceControls
                                appearance={appearance}
                                backgroundMode={backgroundMode}
                                colorTheme={colorTheme}
                                theme={theme}
                                onAppearanceChange={onAppearanceChange}
                                onSaveAppearanceDefault={onSaveAppearanceDefault}
                                onBackgroundModeChange={onBackgroundModeChange}
                            />
                            <div className="mt-2 flex items-center justify-between gap-2 rounded-[var(--dock-item-radius-labeled)] border px-2 py-2" style={{ background: theme.spatial.surface, borderColor: theme.toolbar.border }}>
                                <span className="inline-flex min-w-0 items-center gap-2 text-[var(--fs-caption)] font-semibold">
                                    <Info className="size-3" />
                                    {t("mtdadaC.toolbar.mediaInfo")}
                                </span>
                                <Switch size="sm" checked={showImageInfo} onChange={onShowImageInfoChange} />
                            </div>
                        </SpotlightSurface>
                    </motion.div>
                ) : null}
            </AnimatePresence>

            <ToolbarSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} toolbar="main" />
        </div>
    );
}

function AddNodeMenu({ x, theme, commands }: { x: string; theme: MtdadaTheme; commands: MtdadaCreateCommand[] }) {
    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: aceternityMotion.duration.panel, ease: aceternityMotion.easing.enter }}
            className="pointer-events-auto absolute bottom-[var(--mtdada-dock-popover-offset)] z-[var(--dock-z-popover)] w-[420px] max-w-full"
            style={{ left: x || "50%", transformOrigin: "bottom center", x: "-50%" }}
        >
            <SpotlightSurface
                spotlightColor={theme.toolbar.itemHover}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0 } }}
                transition={{ duration: aceternityMotion.duration.instant, ease: aceternityMotion.easing.enter }}
                className="aceternity-floating-panel flex flex-col overflow-hidden rounded-[var(--panel-radius)] border p-2 backdrop-blur-2xl"
                contentClassName="relative z-[1] min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain thin-scrollbar"
                data-mtdada-wheel-scroll
                style={{ maxHeight: "calc(100dvh - var(--mtdada-inset-y) - var(--mtdada-dock-popover-offset) - 12px)", background: theme.spatial.elevated, borderColor: theme.toolbar.border, color: theme.node.text }}
                onWheel={(event) => event.stopPropagation()}
            >
                <MtdadaCreateMenu commands={commands} />
            </SpotlightSurface>
        </motion.div>
    );
}

function PanelHeading({ icon, title, subtitle, theme }: { icon: ReactNode; title: string; subtitle: string; theme: MtdadaTheme }) {
    return (
        <div className="flex items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-[var(--dock-item-radius)] border opacity-75 [&_svg]:size-3.5" style={{ background: theme.spatial.surface, borderColor: theme.toolbar.border }}>
                {icon}
            </span>
            <span className="min-w-0">
                <span className="block text-xs font-semibold">{title}</span>
                <span className="mt-0.5 block text-[var(--fs-micro)]" style={{ color: theme.node.muted }}>
                    {subtitle}
                </span>
            </span>
        </div>
    );
}

function getPanelX(dock: HTMLDivElement | null, target: HTMLElement, panelWidth: number) {
    if (!dock) return "50%";
    const rootBox = dock.parentElement?.getBoundingClientRect() || dock.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    const center = box.left - rootBox.left + box.width / 2;
    // CSS keeps the anchor in bounds when the Agent or viewport resizes an open panel.
    return `clamp(min(50%, ${panelWidth / 2}px), ${center}px, max(50%, calc(100% - ${panelWidth / 2}px)))`;
}
