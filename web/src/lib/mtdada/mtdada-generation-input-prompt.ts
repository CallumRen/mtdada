import { buildCameraPrompt } from "@/lib/mtdada/camera-prompt-library";
import { buildPortraitTexturePrompt } from "@/lib/mtdada/mtdada-portrait-texture";
import type { MtdadaGenerationMode, MtdadaNodeData } from "@/types/mtdada";

/** Keep queued input snapshots and immediate generation on the same prompt preparation path. */
export function mtdadaGenerationInputPrompt(node: MtdadaNodeData | undefined, mode: MtdadaGenerationMode, prompt: string) {
    let result = mode === "image" && node?.metadata?.portraitTexture ? buildPortraitTexturePrompt(prompt, node.metadata.portraitTexture) : prompt;
    if (mode === "image" && node?.metadata?.cameraControl?.enabled) {
        const camera = node.metadata.cameraControl;
        result += `\n${buildCameraPrompt({ cameraId: camera.camera, lensId: camera.lens, focalLengthMm: camera.focalLength, apertureF: camera.aperture })}`;
    }
    return result;
}
