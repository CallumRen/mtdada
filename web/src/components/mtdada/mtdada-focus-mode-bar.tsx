import { Tooltip } from "@/components/ui/base/tooltip";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { PanelBottom, X, ZoomIn, ZoomOut } from "lucide-react";
import { MtdadaZoomReadout, useMtdadaZoomPercent } from "./mtdada-zoom-readout";
import { useTranslation } from "react-i18next";

import { aceternityMotion } from "@/lib/aceternity-motion";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";

type MtdadaFocusModeBarProps = {
    syncIcon?: ReactNode;
    dockRevealed: boolean;
    zoomPercent: number;
    onToggleDock: () => void;
    onExit: () => void;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onFit: () => void;
};

export function MtdadaFocusModeBar({ syncIcon, dockRevealed, zoomPercent, onToggleDock, onExit, onZoomIn, onZoomOut, onFit }: MtdadaFocusModeBarProps) {
    const { t } = useTranslation();
    const theme = mtdadaThemes[useActiveTheme()];
    const reducedMotion = useReducedMotion();
    const targetPercent = useMtdadaZoomPercent(zoomPercent);

    return (
        <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reducedMotion ? { duration: 0 } : aceternityMotion.spring.panel}
            className="pointer-events-auto absolute left-1/2 top-2 z-[var(--z-toolbar)] -translate-x-1/2"
            role="toolbar"
            aria-label={t("mtdadaA.focusBar.label")}
        >
            <div className="flex items-center gap-0.5 rounded-full p-1 backdrop-blur-2xl" style={{ background: theme.spatial.elevated, color: theme.node.text, boxShadow: "var(--workspace-overlay-shadow)" }}>
                <Tooltip title={t("mtdadaA.focusBar.exitTooltip")}>
                    <button type="button" onClick={onExit} className="grid size-8 place-items-center rounded-full transition hover:bg-black/5 dark:hover:bg-white/10" style={{ color: theme.node.text }} aria-label={t("mtdadaA.focusBar.exit")}>
                        <X className="size-4" />
                    </button>
                </Tooltip>
                {syncIcon}
                <span className="mx-0.5 h-4 w-px" style={{ background: theme.toolbar.border }} />
                <Tooltip title={dockRevealed ? t("mtdadaA.focusBar.hideTools") : t("mtdadaA.focusBar.tools")}>
                    <button
                        type="button"
                        onClick={onToggleDock}
                        className="grid size-8 place-items-center rounded-full transition hover:bg-black/5 dark:hover:bg-white/10"
                        style={{ color: theme.node.text, background: dockRevealed ? theme.toolbar.itemHover : undefined }}
                        aria-label={t("mtdadaA.focusBar.tools")}
                        aria-pressed={dockRevealed}
                    >
                        <PanelBottom className="size-4" />
                    </button>
                </Tooltip>
                <Tooltip title={t("mtdadaA.focusBar.zoomOut")}>
                    <button type="button" onClick={onZoomOut} className="grid size-8 place-items-center rounded-full transition hover:bg-black/5 dark:hover:bg-white/10" style={{ color: theme.node.text }} aria-label={t("mtdadaA.focusBar.zoomOut")}>
                        <ZoomOut className="size-4" />
                    </button>
                </Tooltip>
                <button
                    type="button"
                    onClick={onFit}
                    className="grid h-8 min-w-14 place-items-center rounded-full px-2 text-xs font-medium tabular-nums transition hover:bg-black/5 dark:hover:bg-white/10"
                    style={{ color: theme.node.text }}
                    title={t("mtdadaA.focusBar.fit")}
                >
                    <span className="sr-only">{Math.round(zoomPercent * 100)}%</span>
                    <MtdadaZoomReadout target={targetPercent} />
                </button>
                <Tooltip title={t("mtdadaA.focusBar.zoomIn")}>
                    <button type="button" onClick={onZoomIn} className="grid size-8 place-items-center rounded-full transition hover:bg-black/5 dark:hover:bg-white/10" style={{ color: theme.node.text }} aria-label={t("mtdadaA.focusBar.zoomIn")}>
                        <ZoomIn className="size-4" />
                    </button>
                </Tooltip>
            </div>
        </motion.div>
    );
}
