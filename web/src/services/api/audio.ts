import { audioMimeType } from "@/lib/audio-generation";
import { uploadMediaFile, type UploadedFile } from "@/services/file-storage";

export async function storeGeneratedAudio(blob: Blob, format = "mp3"): Promise<UploadedFile> {
    await assertAudioBlob(blob);
    const audio = blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: audioMimeType(format) });
    return uploadMediaFile(audio, "audio");
}

async function assertAudioBlob(blob: Blob) {
    const mimeType = blob.type.toLowerCase();
    if (blob.size === 0) throw new Error("音频响应为空");
    if (mimeType.startsWith("image/") || mimeType.startsWith("video/") || mimeType.startsWith("text/")) throw new Error(`上游返回了非音频内容：${mimeType}`);
    const prefix = new TextDecoder()
        .decode(await blob.slice(0, 128).arrayBuffer())
        .trimStart()
        .toLowerCase();
    if (prefix.startsWith("<!doctype html") || prefix.startsWith("<html")) throw new Error("上游返回了网页，而不是音频文件");
    if (mimeType.includes("xml") || prefix.startsWith("<?xml") || prefix.startsWith("<error")) throw new Error("上游返回了 XML 错误响应，而不是音频文件");
    if (!mimeType.includes("json") && !prefix.startsWith("{") && !prefix.startsWith("[")) return;
    let payload: { code?: number; msg?: string; error?: { message?: string } } | null;
    try {
        payload = JSON.parse(await blob.text()) as { code?: number; msg?: string; error?: { message?: string } };
    } catch (cause) {
        throw new Error("音频错误响应格式无效", { cause });
    }
    if (!payload || typeof payload !== "object") throw new Error("音频响应只返回了 JSON，缺少音频文件");
    if (typeof payload.code === "number" && payload.code !== 0) throw new Error(payload.msg || "音频生成失败");
    if (payload.error?.message) throw new Error(payload.error.message);
    throw new Error(payload.msg || "音频响应只返回了 JSON，缺少音频文件");
}
