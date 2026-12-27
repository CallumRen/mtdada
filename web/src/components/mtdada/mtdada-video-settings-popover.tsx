import { preserveVideoSettings } from "@/lib/media-settings";
import { VideoSettingsPanel, videoResolutionLabel, videoSecondsLabel, videoSizeLabel } from "@/components/video-settings-panel";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { modelCapabilityConfigFor, videoProfileForOperation } from "@/lib/model-capabilities";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import { resolveModelRequestConfig, type AiConfig } from "@/stores/use-config-store";
import { useTranslation } from "react-i18next";
import { MtdadaSettingsPopover, type MtdadaSettingsPlacement } from "./mtdada-settings-popover";

type VideoPopoverProps = {
    config: AiConfig;
    operation?: string;
    onConfigChange: (key: keyof AiConfig, value: string) => void;
    buttonClassName?: string;
    placement?: MtdadaSettingsPlacement;
    getPopupContainer?: (triggerNode: HTMLElement) => HTMLElement;
    autoAdjustOverflow?: boolean;
};

export function MtdadaVideoSettingsPopover({ config, operation, onConfigChange, ...popover }: VideoPopoverProps) {
    const { t } = useTranslation();
    const theme = mtdadaThemes[useActiveTheme()];
    const modelProfile = modelCapabilityConfigFor(config, config.model).video;
    const profile = modelProfile && operation ? videoProfileForOperation(modelProfile, operation) : modelProfile;
    const selected = profile ? preserveVideoSettings(profile, { seconds: config.videoSeconds, ratio: config.size, resolution: config.vquality }, resolveModelRequestConfig(config, config.model).interfaceType) : undefined;
    const parts: string[] = [];
    if (profile?.resolutions.length && selected) parts.push(videoResolutionLabel(selected.resolution));
    if (profile?.ratios.length && selected) parts.push(videoSizeLabel(selected.ratio));
    parts.push(videoSecondsLabel(selected?.seconds || config.videoSeconds));
    return (
        <MtdadaSettingsPopover {...popover} label={t("mtdadaC.videoSettings.label")} summary={parts.join(" · ")}>
            <VideoSettingsPanel config={config} operation={operation} onConfigChange={onConfigChange} theme={theme} className="space-y-3" />
        </MtdadaSettingsPopover>
    );
}
