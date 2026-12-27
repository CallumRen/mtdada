import { SquareMousePointer, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export type MtdadaReferencePickState = "available" | "selected" | "linked" | "blocked" | "target";

export function MtdadaReferencePickerBar({ onReturn, onClose }: { onReturn: () => void; onClose: () => void }) {
    const { t } = useTranslation();
    return (
        <div data-mtdada-no-zoom className="mtdada-reference-picker-bar" role="group" aria-label={t("mtdadaB.referencePick.label")}>
            <SquareMousePointer className="size-4 shrink-0" aria-hidden />
            <span role="status">{t("mtdadaB.referencePick.instruction")}</span>
            <button type="button" onClick={onReturn}>
                {t("mtdadaB.referencePick.returnToNode")}
            </button>
            <button type="button" onClick={onClose} aria-label={t("mtdadaB.referencePick.exit")}>
                <X className="size-4" aria-hidden />
            </button>
        </div>
    );
}

export function MtdadaReferenceNodeAction({ title, selected, onClick }: { title: string; selected: boolean; onClick: () => void }) {
    const { t } = useTranslation();
    const actionLabel = t(selected ? "mtdadaB.referencePick.deselectNode" : "mtdadaB.referencePick.selectNode", { title });
    return (
        <button
            type="button"
            data-mtdada-reference-action
            className="mtdada-reference-node-action"
            aria-label={actionLabel}
            onClick={(event) => {
                event.stopPropagation();
                if (event.detail < 2) onClick();
            }}
        >
            <span aria-hidden>{selected ? t("mtdadaB.referencePick.deselect") : actionLabel}</span>
        </button>
    );
}
