/** 复制节点时写入系统剪贴板的格式约定。
 * text/plain 是给文本框看的提示句；节点标记走自定义格式与 text/html 注释，
 * 画布粘贴靠标记识别，不再把内部 ID 暴露到纯文本里。 */
export const MTDADA_NODES_CLIPBOARD_PREFIX = "mtdada-nodes:";
export const MTDADA_NODES_JSON_CLIPBOARD_PREFIX = "mtdada-nodes-json:";
export const MTDADA_NODES_CLIPBOARD_CUSTOM_TYPE = "web application/x-mtdada-nodes";

export function mtdadaNodesClipboardPlainText(brandName: string) {
    return `当前内容只能在${brandName.trim() || "马蹄哒哒"}画布中粘贴，如需复制图片，请使用右键菜单中“复制为图片”`;
}

export function mtdadaNodesClipboardMarker(count: number, now = Date.now()) {
    return `${MTDADA_NODES_CLIPBOARD_PREFIX}${now}:${count}`;
}

export function mtdadaNodesClipboardHtml(marker: string, plainText: string) {
    return `<!--${marker}-->${plainText}`;
}

/** 从自定义格式 / text/html / 旧版 text/plain 里提取节点标记。 */
export function extractMtdadaNodesMarker(values: { custom?: string | null; html?: string | null; plain?: string | null }) {
    const custom = values.custom?.trim();
    if (custom?.startsWith(MTDADA_NODES_CLIPBOARD_PREFIX) || custom?.startsWith(MTDADA_NODES_JSON_CLIPBOARD_PREFIX)) return custom;
    const htmlMatch = values.html?.match(/<!--(mtdada-nodes(?:-json)?:[^>]*?)-->/);
    if (htmlMatch) return htmlMatch[1];
    const plain = values.plain?.trim();
    if (plain?.startsWith(MTDADA_NODES_CLIPBOARD_PREFIX) || plain?.startsWith(MTDADA_NODES_JSON_CLIPBOARD_PREFIX)) return plain;
    return null;
}

/** 纯文本是否为节点复制的提示句或旧标记（画布粘贴时不要当普通文本建节点）。 */
export function isMtdadaNodesClipboardPlainText(value: string) {
    const trimmed = value.trim();
    return (
        trimmed.startsWith(MTDADA_NODES_CLIPBOARD_PREFIX) ||
        trimmed.startsWith(MTDADA_NODES_JSON_CLIPBOARD_PREFIX) ||
        /^当前复制的内容只能在.+画布中识别$/.test(trimmed) ||
        /^当前内容只能在.+画布中粘贴，如需复制图片，请使用右键菜单中“复制为图片”$/.test(trimmed)
    );
}
