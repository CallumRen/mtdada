import { useTranslation } from "react-i18next";
import type { RefObject } from "react";

import { MtdadaSelectionToolbar } from "@/components/mtdada/mtdada-workspace-overlays";
import { FloatingDock } from "@/components/ui/aceternity/floating-dock";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { mtdadaDockStyle } from "@/lib/mtdada/mtdada-aceternity-style";
import { defaultToolbarPrefs, readToolbarPrefs, resolveToolbarEntries, type ToolContext, type ToolbarHandlers } from "@/lib/mtdada/tool-registry";
import type { MtdadaAlignmentMode } from "@/lib/mtdada/mtdada-layout";
import type { MtdadaArrangeMode } from "@/lib/mtdada/mtdada-node-arrangement";
import { useMtdadaThemeStore } from "@/stores/mtdada/use-mtdada-theme-store";

type MtdadaProjectSelectionToolbarProps = {
    anchorRef: RefObject<HTMLDivElement | null>;
    containerRef: RefObject<HTMLDivElement | null>;
    count: number;
    selectedVideoCount: number;
    mergingVideos: boolean;
    onAlign: (mode: MtdadaAlignmentMode) => void;
    onArrange: (mode: MtdadaArrangeMode) => void;
    onCreateStoryboard: () => void;
    onCreateFrame: () => void;
    onCreateReferenceGroup: () => void;
    onBatchConnect: () => void;
    onCompareImages?: () => void;
    onCreateImageCollage?: () => void;
    onSendSelectionToAgent: () => void;
};

export function MtdadaProjectSelectionToolbar({
    anchorRef,
    containerRef,
    count,
    selectedVideoCount,
    mergingVideos,
    onAlign,
    onArrange,
    onCreateStoryboard,
    onCreateFrame,
    onCreateReferenceGroup,
    onBatchConnect,
    onCompareImages,
    onCreateImageCollage,
    onSendSelectionToAgent,
}: MtdadaProjectSelectionToolbarProps) {
    const { t } = useTranslation();
    const theme = mtdadaThemes[useMtdadaThemeStore((state) => state.theme)];

    const handlers = {
        onAlign,
        onArrange,
        onCreateStoryboard,
        onCreateFrame,
        onCreateReferenceGroup,
        onBatchConnect,
        onCompareImages,
        onCreateImageCollage,
        onSendSelectionToAgent,
    } as Partial<ToolbarHandlers> as ToolbarHandlers;

    const ctx: ToolContext = {
        selectedCount: count,
        selectedNodeTypes: new Set(),
        selectedVideoCount,
        mtdadaTool: "move",
        workspaceMode: "professional",
        isProjectLinked: false,
        canUndo: false,
        canRedo: false,
        extractingVideoFrames: false,
        extractingAudio: false,
        trimmingVideo: false,
        mergingVideos,
        addPanelOpen: false,
        appearancePanelOpen: false,
        settingsPanelOpen: false,
        handlers,
    };

    const prefs = readToolbarPrefs("selection") ?? defaultToolbarPrefs("selection");
    const items = resolveToolbarEntries("selection", ctx, prefs);

    return (
        <MtdadaSelectionToolbar anchorRef={anchorRef} containerRef={containerRef} count={count}>
            <FloatingDock items={items} size="compact" className="mtdada-floating-dock" style={mtdadaDockStyle(theme)} ariaLabel={t("mtdadaPage.selectionToolbar.ariaLabel")} />
        </MtdadaSelectionToolbar>
    );
}
