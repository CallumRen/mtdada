import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ThemeName } from "@/stores/use-theme-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { useLayoutEffect } from "react";
import { DEFAULT_MTDADA_COLOR_THEME } from "@/lib/mtdada-theme";

type MtdadaThemeStore = { theme: ThemeName; active: boolean; setTheme: (theme: ThemeName) => void };

/** 画布外观是编辑器状态，不能写入用户工作台的全局主题。 */
export const useMtdadaThemeStore = create<MtdadaThemeStore>()(
    persist(
        (set) => ({ theme: DEFAULT_MTDADA_COLOR_THEME, active: false, setTheme: (theme) => { if (theme === "light" || theme === "dark") set({ theme }); } }),
        {
            name: "mtdada:board-theme",
            partialize: ({ theme }) => ({ theme }),
            merge: (persisted, current) => {
                const theme = (persisted as Partial<MtdadaThemeStore> | null)?.theme;
                return { ...current, theme: theme === "light" || theme === "dark" ? theme : DEFAULT_MTDADA_COLOR_THEME };
            },
        },
    ),
);

/** 编辑器卸载后自动恢复工作台的主题偏好；包括 body 上的 AntD 浮层。 */
export function useMtdadaThemeScope() {
    useLayoutEffect(() => {
        useMtdadaThemeStore.setState({ active: true });
        return () => { useMtdadaThemeStore.setState({ active: false }); };
    }, []);
}

export function useActiveTheme() {
    const workspaceTheme = useThemeStore((state) => state.theme);
    const mtdadaTheme = useMtdadaThemeStore((state) => state.theme);
    const active = useMtdadaThemeStore((state) => state.active);
    return active ? mtdadaTheme : workspaceTheme;
}
