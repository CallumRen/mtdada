import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { MTDADA_GRID_SPLIT_MAX, MTDADA_GRID_SPLIT_PRESETS, clampGridSplitSize, isValidGridSplit } from "@/lib/mtdada/mtdada-grid-split";
import type { ImageSplitParams } from "@/lib/mtdada/mtdada-image-data";

import "./mtdada-grid-split-picker.css";

function MiniGridIcon({ n }: { n: number }) {
    return (
        <span className="mtdada-grid-split-mini" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden>
            {Array.from({ length: n * n }, (_, index) => <span key={index} />)}
        </span>
    );
}

export function MtdadaGridSplitPicker({ onPick }: { onPick: (params: ImageSplitParams) => void }) {
    const { t } = useTranslation();
    const [customOpen, setCustomOpen] = useState(false);
    const [hoverRows, setHoverRows] = useState(2);
    const [hoverCols, setHoverCols] = useState(2);

    const pick = (rows: number, columns: number) => {
        const params = { rows: clampGridSplitSize(rows), columns: clampGridSplitSize(columns) };
        if (!isValidGridSplit(params)) return;
        onPick(params);
    };

    return (
        <div
            className="mtdada-grid-split-picker"
            data-mtdada-no-zoom
            role="dialog"
            aria-label={t("mtdadaB.gridSplit.label")}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
        >
            <div className="mtdada-grid-split-presets">
                {MTDADA_GRID_SPLIT_PRESETS.map((preset) => (
                    <button key={preset.label} type="button" className="mtdada-grid-split-item" onMouseDown={(event) => event.preventDefault()} onClick={() => pick(preset.rows, preset.columns)}>
                        <span className="mtdada-grid-split-icon"><MiniGridIcon n={preset.rows} /></span>
                        <span className="mtdada-grid-split-item-label">{preset.label}</span>
                    </button>
                ))}
                <button
                    type="button"
                    className={`mtdada-grid-split-item${customOpen ? " is-active" : ""}`}
                    aria-expanded={customOpen}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setCustomOpen((current) => !current);
                    }}
                >
                    <span className="mtdada-grid-split-icon"><MiniGridIcon n={3} /></span>
                    <span className="mtdada-grid-split-item-label">{t("mtdadaB.common.custom")}</span>
                    <ChevronRight className="mtdada-grid-split-chevron" strokeWidth={2} />
                </button>
            </div>
            {customOpen ? (
                <div className="mtdada-grid-split-custom">
                    <div className="mtdada-grid-split-custom-head">
                        <span>{t("mtdadaB.gridSplit.customGrid")}</span>
                        <span className="mtdada-grid-split-custom-size">{hoverCols} × {hoverRows}</span>
                    </div>
                    <div
                        className="mtdada-grid-split-board"
                        style={{ gridTemplateColumns: `repeat(${MTDADA_GRID_SPLIT_MAX}, minmax(0, 1fr))` }}
                        onPointerLeave={() => {
                            setHoverRows(2);
                            setHoverCols(2);
                        }}
                    >
                        {Array.from({ length: MTDADA_GRID_SPLIT_MAX * MTDADA_GRID_SPLIT_MAX }, (_, index) => {
                            const row = Math.floor(index / MTDADA_GRID_SPLIT_MAX) + 1;
                            const col = (index % MTDADA_GRID_SPLIT_MAX) + 1;
                            const active = row <= hoverRows && col <= hoverCols;
                            return (
                                <button
                                    key={`${row}-${col}`}
                                    type="button"
                                    className={`mtdada-grid-split-cell${active ? " is-active" : ""}`}
                                    aria-label={`${col} × ${row}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onPointerEnter={() => {
                                        setHoverRows(row);
                                        setHoverCols(col);
                                    }}
                                    onClick={() => pick(row, col)}
                                />
                            );
                        })}
                    </div>
                </div>
            ) : null}
        </div>
    );
}
