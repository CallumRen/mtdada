import { afterEach, describe, expect, test } from "bun:test";

import { mtdadaThemes } from "@/lib/mtdada-theme";
import { MTDADA_APPEARANCE_PRESETS, mtdadaAppearanceForPreset, resolveMtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import { applyThemeBrandVariables, applyThemePackMtdada } from "@/themes/apply";
import { themePackFor } from "@/themes/registry";
import "@/themes/longying-ink";
import { LONGYING_INK_SKIN_ID } from "@/themes/longying-ink/skin";

const preset = (id: string) => MTDADA_APPEARANCE_PRESETS.find((item) => item.id === id)!;

describe("龙影水墨主题包", () => {
    afterEach(() => applyThemePackMtdada("classic"));

    test("主题包已登记，皮肤数据 id 与主题包一致", () => {
        const pack = themePackFor(LONGYING_INK_SKIN_ID);
        expect(pack?.name).toBe("龙影水墨");
        expect(pack?.skin.id).toBe(LONGYING_INK_SKIN_ID);
        expect(pack?.launcher?.defaultForm).toBe("capsule");
        expect(themePackFor("classic")).toBeUndefined();
    });

    test("启用水墨皮肤后画布与新建画布预设换成宣纸/夜墨", () => {
        applyThemePackMtdada(LONGYING_INK_SKIN_ID);
        expect(mtdadaThemes.light.mtdada.background).toBe("#ece6da");
        expect(mtdadaThemes.dark.node.fill).toBe("#1b1915");
        expect(preset("light").label).toBe("宣纸");
        expect(preset("dark").label).toBe("夜墨");
        expect(resolveMtdadaAppearance(mtdadaAppearanceForPreset("light"), "light").background.toUpperCase()).toBe("#ECE6DA");
        expect(preset("pink").label).toBe("粉色");
    });

    test("切回其他皮肤时还原上游原值，重复启用不叠加", () => {
        applyThemePackMtdada(LONGYING_INK_SKIN_ID);
        applyThemePackMtdada(LONGYING_INK_SKIN_ID);
        applyThemePackMtdada("classic");
        expect(mtdadaThemes.light.mtdada.background).toBe("#FFFFFF");
        expect(mtdadaThemes.dark.accent.primary).toBe("#f5f5f5");
        expect(preset("light").label).toBe("经典浅色");
        expect(preset("light").values.backgroundColor).toBe("#FFFFFF");
    });

    test("品牌名写进样式变量，印章取前两个字", () => {
        const values = new Map<string, string>();
        const fakeDocument = { documentElement: { style: { setProperty: (key: string, value: string) => values.set(key, value) } } } as unknown as Document;
        applyThemeBrandVariables(" 龙影 ", fakeDocument);
        expect(values.get("--theme-brand-name")).toBe('"龙影"');
        expect(values.get("--theme-brand-seal")).toBe('"龙影"');
        applyThemeBrandVariables("云鹤仙观", fakeDocument);
        expect(values.get("--theme-brand-seal")).toBe('"云鹤"');
    });
});

describe("云鹤仙观主题包", () => {
    afterEach(() => applyThemePackMtdada("classic"));

    test("与龙影水墨同时登记，互不覆盖；切换时先还原再套用", async () => {
        await import("@/themes/yunhe-xianguan");
        const yunhe = themePackFor("yunhe-xianguan");
        expect(yunhe?.name).toBe("云鹤仙观");
        expect(yunhe?.copy?.loginTitle).toBe("欢迎回观");
        expect(themePackFor(LONGYING_INK_SKIN_ID)?.name).toBe("龙影水墨");
        applyThemePackMtdada(LONGYING_INK_SKIN_ID);
        applyThemePackMtdada("yunhe-xianguan");
        expect(mtdadaThemes.light.mtdada.background).toBe("#eaf0ee");
        expect(preset("light").label).toBe("月白");
        expect(preset("dark").label).toBe("夜观");
        applyThemePackMtdada("classic");
        expect(mtdadaThemes.light.mtdada.background).toBe("#FFFFFF");
        expect(preset("light").label).toBe("经典浅色");
    });
});
