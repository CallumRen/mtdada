import { Type } from "lucide-react";
import { Popover } from "antd";
import { useTranslation } from "react-i18next";
import { useMtdadaPromptPreferencesStore } from "@/stores/mtdada/use-mtdada-prompt-preferences-store";

export function MtdadaPromptFontSizeControl({ compact = false }: { compact?: boolean }) {
    const { t } = useTranslation();
    const fontSize = useMtdadaPromptPreferencesStore((state) => state.fontSize);
    const setFontSize = useMtdadaPromptPreferencesStore((state) => state.setFontSize);
    const slider = (
        <label
            className="flex h-7 shrink-0 items-center gap-2 px-2 text-xs"
            data-mtdada-no-drag
            data-mtdada-no-zoom
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            title={t("mtdadaB.promptFontSize.title")}
        >
            <Type className="size-4" aria-hidden="true" />
            <input
                type="range"
                min={10}
                max={20}
                step={1}
                value={fontSize}
                onChange={(event) => setFontSize(Number(event.currentTarget.value))}
                aria-label={t("mtdadaB.promptFontSize.label")}
                aria-valuetext={t("mtdadaB.promptFontSize.valueText", { size: fontSize })}
                className="w-20 cursor-ew-resize"
            />
            <span className="w-8 tabular-nums">{fontSize}px</span>
        </label>
    );
    if (!compact) return slider;
    return (
        <Popover
            trigger="click"
            arrow={false}
            placement="bottomRight"
            autoAdjustOverflow={false}
            align={{ overflow: { adjustX: false, adjustY: false, shiftX: false, shiftY: false } }}
            content={slider}
            getPopupContainer={(trigger) => trigger.closest<HTMLElement>(".ant-modal") ?? document.body}
            styles={{ root: { zIndex: "var(--z-dialog-menu)" } }}
        >
            <button type="button" className="mtdada-node-composer-header-action is-icon" aria-label={t("mtdadaB.promptFontSize.label")} title={t("mtdadaB.promptFontSize.title")}>
                <Type aria-hidden />
            </button>
        </Popover>
    );
}
