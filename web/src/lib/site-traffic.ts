export const siteTrafficPageLabels = {
    create: "创作",
    mtdada_list: "画布列表",
    mtdada: "画布编辑器",
    assets: "素材",
    history: "历史记录",
    tools_image: "图片生成",
    tools_video: "视频生成",
} satisfies Record<string, string>;

export const siteTrafficActionLabels = {
    open_create: "进入创作",
    new_mtdada: "新建画布",
    creation_submit_text: "提交文本创作",
    creation_submit_image: "提交图片创作",
    creation_submit_video: "提交视频创作",
} satisfies Record<string, string>;

export type SiteTrafficPage = keyof typeof siteTrafficPageLabels;
export type SiteTrafficAction = keyof typeof siteTrafficActionLabels;

/** 只返回固定页面键；原始路径、动态 ID 和分享 token 绝不作为统计维度。 */
export function resolveSiteTrafficPage(pathname: string): SiteTrafficPage | null {
    const path = pathname.split(/[?#]/, 1)[0].replace(/\/+$/, "").toLowerCase() || "/";
    if (/^\/(admin|dev|__[^/]*)(\/|$)/.test(path) || path === "/test-voice-recording" || path === "/ark-portrait/result") return null;
    if (path === "/" || path === "/create") return "create";
    if (path === "/mtdada") return "mtdada_list";
    if (/^\/mtdada\/[^/]+$/.test(path)) return "mtdada";
    if (path === "/assets") return "assets";
    if (path === "/tasks") return "history";
    if (path === "/toolbox/image") return "tools_image";
    if (path === "/toolbox/video") return "tools_video";
    return null;
}
