import { useTranslation } from "react-i18next";
import { AudioSettingsPanel } from "@/components/audio-settings-panel";
import { audioFormatLabelForConfig, audioSpeedLabel, mtdadaAudioSource } from "@/lib/audio-generation";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import type { AiConfig } from "@/stores/use-config-store";
import { MtdadaSettingsPopover, type MtdadaSettingsPlacement } from "./mtdada-settings-popover";
import type { MtdadaResourceReference } from "@/lib/mtdada/mtdada-resource-references";
import type { MtdadaAudioVoiceBinding } from "@/lib/mtdada/mtdada-audio-voice-bindings";

export type MtdadaAudioSettingKey =
    | "audioMode"
    | "audioVoice"
    | "audioFormat"
    | "audioSpeed"
    | "audioLanguage"
    | "audioDialect"
    | "audioInstructions"
    | "audioEmotionControlMethod"
    | "audioEmotionRandom"
    | "audioEmotionHappy"
    | "audioEmotionAngry"
    | "audioEmotionSad"
    | "audioEmotionAfraid"
    | "audioEmotionDisgusted"
    | "audioEmotionMelancholic"
    | "audioEmotionSurprised"
    | "audioEmotionCalm";
type AudioPopoverProps = {
    config: AiConfig & { audioVoiceBindings?: MtdadaAudioVoiceBinding[] };
    referenceAudioLabels?: string[];
    references?: MtdadaResourceReference[];
    onBindingsChange?: (bindings: MtdadaAudioVoiceBinding[]) => void;
    onConfigChange: (key: MtdadaAudioSettingKey, value: string) => void;
    buttonClassName?: string;
    placement?: MtdadaSettingsPlacement;
    autoAdjustOverflow?: boolean;
    getPopupContainer?: (triggerNode: HTMLElement) => HTMLElement;
};

export function MtdadaAudioSettingsPopover({ config, referenceAudioLabels = [], references, onBindingsChange, onConfigChange, ...popover }: AudioPopoverProps) {
    const { t } = useTranslation();
    const theme = mtdadaThemes[useActiveTheme()];
    const source = mtdadaAudioSource(config, referenceAudioLabels);
    const referenceVoice = source.mode === "unified_edit" && referenceAudioLabels.length > 0;
    const parts = [source.label, audioFormatLabelForConfig(config, config.audioFormat), ...(referenceVoice ? [] : [audioSpeedLabel(config.audioSpeed)])];
    return (
        <MtdadaSettingsPopover {...popover} label={t("mtdadaA.audioSettings.label")} summary={parts.join(" · ")}>
            <AudioSettingsPanel config={{ ...config, audioMode: source.mode }} referenceAudioLabels={referenceAudioLabels} references={references} onBindingsChange={onBindingsChange} onConfigChange={onConfigChange} theme={theme} className="space-y-4" />
        </MtdadaSettingsPopover>
    );
}
