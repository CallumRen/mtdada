import { preloadableLazy } from "@/lib/preloadable-lazy";

// 用户端页面统一在这里声明：路由渲染和导航意图预取用同一个组件实例，
// 预取完成后切换页面同步渲染，不再闪出加载提示。
export const workspaceRoutePages = {
    assets: preloadableLazy(() => import("@/pages/assets")),
    mtdada: preloadableLazy(() => import("@/pages/mtdada")),
    mtdadaProject: preloadableLazy(() => import("@/pages/mtdada/project")),
    create: preloadableLazy(() => import("@/pages/create")),
    imageWorkbench: preloadableLazy(() => import("@/pages/workbench/image-workbench-route")),
    mediaParse: preloadableLazy(() => import("@/pages/workbench/media-parse-page")),
    videoWorkbench: preloadableLazy(() => import("@/pages/workbench/video-workbench-page")),
    tasks: preloadableLazy(() => import("@/pages/tasks")),
    settings: preloadableLazy(() => import("@/pages/settings")),
};

export const loadMtdadaProjectPage = workspaceRoutePages.mtdadaProject.preload;

const workspaceRouteSlugs: Record<string, keyof typeof workspaceRoutePages> = {
    create: "create",
    mtdada: "mtdada",
    assets: "assets",
    tasks: "tasks",
    settings: "settings",
};

function warm(key: keyof typeof workspaceRoutePages) {
    // 预取失败不打断交互；真正打开页面时会重新拉取并交给路由错误页。
    void workspaceRoutePages[key].preload().catch(() => undefined);
}

export function preloadWorkspaceRoute(pathnameOrSlug: string) {
    // 根路径就是创作页，预加载时仍映射到其内部模块名。
    const segments = pathnameOrSlug.split(/[?#]/, 1)[0].split("/").filter(Boolean);
    const slug = segments[0] || "create";
    // 具体画布项目由 /mtdada/:id 自己加载；不要在认证恢复阶段额外预加载画布列表。
    if (slug === "mtdada" && segments.length > 1) return;
    if (slug === "toolbox") {
        if (segments[1] === "image") warm("imageWorkbench");
        if (segments[1] === "media-parse") warm("mediaParse");
        if (segments[1] === "video") warm("videoWorkbench");
        return;
    }
    const key = workspaceRouteSlugs[slug];
    if (key) warm(key);
}
