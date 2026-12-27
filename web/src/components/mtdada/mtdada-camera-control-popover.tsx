import { useState } from "react";
import { Camera } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AppModal } from "@/components/ui/product/app-modal/app-modal";
import type { MtdadaTheme } from "@/lib/mtdada-theme";
import type { CameraControlOptions } from "@/lib/mtdada/camera-prompt-library";
import { MtdadaNodeCameraPanel } from "./mtdada-node-camera-dialog";

type MtdadaCameraControlPopoverProps = {
    cameraControl?: CameraControlOptions;
    onCameraControlChange: (options: CameraControlOptions) => void;
    theme: MtdadaTheme;
    compact?: boolean;
};

export function MtdadaCameraControlPopover({ cameraControl, onCameraControlChange, theme, compact = false }: MtdadaCameraControlPopoverProps) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const cameraEnabled = cameraControl?.enabled === true;
    return (
        <>
            <button
                type="button"
                className={`mtdada-node-composer-camera-tools-trigger inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-[var(--fs-tiny)] transition-colors ${compact ? "is-compact size-8 justify-center" : "h-8"}`}
                style={{
                    background: cameraEnabled ? `${theme.node.activeStroke}66` : theme.node.fill,
                    color: cameraEnabled ? theme.node.panel : theme.node.text,
                }}
                aria-pressed={cameraEnabled}
                aria-label={t("mtdadaA.camera.label")}
                title={cameraEnabled ? t("mtdadaA.camera.labelEnabled") : t("mtdadaA.camera.label")}
                onClick={() => setOpen(true)}
            >
                <Camera className="size-3.5" />
                {!compact ? <span>{t("mtdadaA.camera.short")}</span> : null}
            </button>
            {open ? (
                <AppModal title={null} closable={false} open centered footer={null} width={780} flush onCancel={() => setOpen(false)}>
                    <MtdadaNodeCameraPanel
                        cameraControl={cameraControl}
                        onClose={() => setOpen(false)}
                        onConfirm={(options) => {
                            onCameraControlChange(options);
                            setOpen(false);
                        }}
                    />
                </AppModal>
            ) : null}
        </>
    );
}
