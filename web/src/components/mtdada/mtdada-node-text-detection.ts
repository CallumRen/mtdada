import { modelSupportsImageInspection } from "@/lib/mtdada/image-to-previs-agent";
import type { AiConfig } from "@/stores/use-config-store";
import { translate } from "@/i18n";

export const MTDADA_TEXT_DETECTION_UNSUPPORTED = translate("mtdadaB.textDetection.unsupported");

export function mtdadaTextDetectionModel(config: Pick<AiConfig, "textModel" | "model">) {
    return config.textModel || config.model;
}

/** 文字模型未声明图片输入能力（text.references.maxImages > 0，由管理员在模型能力中开启）时返回提示文案。 */
export function mtdadaTextDetectionSupportError(config: AiConfig, model: string) {
    return model && !modelSupportsImageInspection(config, model) ? MTDADA_TEXT_DETECTION_UNSUPPORTED : "";
}
