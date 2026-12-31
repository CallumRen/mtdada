export const protocolCapabilities = [
    { value: "video", label: "视频" },
    { value: "image", label: "图片" },
    { value: "text", label: "文本" },
    { value: "audio", label: "音频" },
];

export function shortReleaseDigest(sha256?: string): string {
    const trimmed = sha256?.trim() || "";
    return trimmed ? trimmed.slice(0, 12) : "";
}