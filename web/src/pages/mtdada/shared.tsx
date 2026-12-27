import { useEffect, useState } from "react";
import { Button } from "antd";
import { Eye, LogIn, Share2 } from "lucide-react";
import { Link, useParams } from "react-router";

import { AuthLoginLink } from "@/components/auth/auth-login-link";
import { ReadOnlyMtdadaStage } from "@/components/mtdada/read-only-mtdada-stage";
import { FullScreenLoader } from "@/components/ui/aceternity/full-screen-loader";
import { WorkspaceState } from "@/components/layout/workspace-state";
import { mtdadaAppearanceBaseTheme, mtdadaAppearanceForTheme, normalizeMtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { getPublicMtdadaShare, type PublicMtdadaShareProject } from "@/services/api/mtdada-share";
import { useMtdadaThemeStore, useMtdadaThemeScope } from "@/stores/mtdada/use-mtdada-theme-store";
import { useThemePack } from "@/themes/use-theme-pack";
import { useAppearanceStore } from "@/stores/use-appearance-store";

export default function SharedMtdadaPage() {
    useMtdadaThemeScope();
    const { token = "" } = useParams();
    const colorTheme = useMtdadaThemeStore((state) => state.theme);
    const theme = mtdadaThemes[colorTheme];
    const [project, setProject] = useState<PublicMtdadaShareProject | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const pack = useThemePack();
    const brandName = useAppearanceStore((state) => state.appearance.brandName);

    useEffect(() => {
        let active = true;
        const themeBeforeShare = useMtdadaThemeStore.getState().theme;
        let appliedShareTheme: typeof themeBeforeShare | null = null;
        let themeChangedAfterApply = false;
        const unsubscribeTheme = useMtdadaThemeStore.subscribe((state, previous) => {
            if (appliedShareTheme && state.theme !== previous.theme && state.theme !== appliedShareTheme) themeChangedAfterApply = true;
        });
        setLoading(true);
        setLoadError("");
        getPublicMtdadaShare(token)
            .then(({ project: nextProject }) => {
                if (!active) return;
                setProject(nextProject);
                const nextAppearance = nextProject.appearance ? normalizeMtdadaAppearance(nextProject.appearance, themeBeforeShare) : mtdadaAppearanceForTheme(themeBeforeShare);
                appliedShareTheme = mtdadaAppearanceBaseTheme(nextAppearance, themeBeforeShare);
                useMtdadaThemeStore.getState().setTheme(appliedShareTheme);
            })
            .catch((error) => {
                if (active) setLoadError(error instanceof Error ? error.message : "分享链接无效或已失效");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
            unsubscribeTheme();
            if (appliedShareTheme && !themeChangedAfterApply && useMtdadaThemeStore.getState().theme === appliedShareTheme) {
                useMtdadaThemeStore.getState().setTheme(themeBeforeShare);
            }
        };
    }, [token]);

    if (loading) return <FullScreenLoader label="正在打开共享画布" detail="读取节点、连线和视图状态" />;
    if (loadError || !project)
        return (
            <div className="grid h-dvh place-items-center px-5" style={{ background: theme.mtdada.background }}>
                <WorkspaceState
                    icon="error"
                    title="分享链接不可用"
                    description={loadError || "分享链接无效或已失效"}
                    action={
                        <Link to="/">
                            <Button>返回首页</Button>
                        </Link>
                    }
                />
            </div>
        );

    return (
        <main className="relative h-dvh overflow-hidden">
            <header className="pointer-events-none absolute inset-x-0 top-0 z-[var(--z-panel-floating)] flex h-16 items-center justify-between px-5" style={{ color: theme.node.text }}>
                <div className="pointer-events-auto flex min-w-0 items-center gap-3">
                    <Share2 className="size-4" style={{ color: theme.node.muted }} />
                    <span className="max-w-[45vw] truncate text-base font-semibold">{project.title || "共享画布"}</span>
                    <span className="inline-flex items-center gap-1 text-xs" style={{ color: theme.node.muted }}>
                        <Eye className="size-3.5" />
                        只读分享
                    </span>
                </div>
                <AuthLoginLink className="pointer-events-auto">
                    <Button type="text" icon={<LogIn className="size-4" />}>
                        登录
                    </Button>
                </AuthLoginLink>
            </header>

            <ReadOnlyMtdadaStage
                project={project}
                allowTempNodes
                readOnlyMessage="未授权：分享画布仅供查看，该操作不会执行。"
                className="relative h-dvh overflow-hidden"
                footerHint={
                    <>
                        访客操作仅在当前页面临时生效
                        {pack?.copy?.sealGlyph ? (
                            <span className="shared-mtdada-signature">
                                <i aria-hidden="true">{pack.copy.sealGlyph}</i>
                                {brandName}
                            </span>
                        ) : null}
                    </>
                }
            />
        </main>
    );
}
