import type { MtdadaFolderTheme } from "@/types/mtdada";

export const MTDADA_FOLDER_THEME_OPTIONS: ReadonlyArray<{
    key: MtdadaFolderTheme;
    label: string;
    cover: string;
}> = [
    { key: "aurora", label: "赤蓝流光", cover: "/images/mtdada/folder-default-cover.png" },
    { key: "obsidian", label: "曜石银蓝", cover: "/images/mtdada/folder-theme-obsidian.png" },
    { key: "ember", label: "熔金赤焰", cover: "/images/mtdada/folder-theme-ember.png" },
    { key: "pearl", label: "珍珠薄雾", cover: "/images/mtdada/folder-theme-pearl.png" },
];

export function resolveMtdadaFolderTheme(value?: string): MtdadaFolderTheme {
    return MTDADA_FOLDER_THEME_OPTIONS.some((theme) => theme.key === value) ? (value as MtdadaFolderTheme) : "aurora";
}

export function resolveMtdadaFolderThemeCover(theme?: string, customCover?: string) {
    const custom = customCover?.trim();
    if (custom) return custom;
    const resolved = resolveMtdadaFolderTheme(theme);
    return MTDADA_FOLDER_THEME_OPTIONS.find((item) => item.key === resolved)!.cover;
}
