import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { setActiveUserScope } from "../src/lib/user-scope";
import {
    MTDADA_APPEARANCE_PRESETS,
    mtdadaAppearanceForPreset,
    mtdadaAppearanceForTheme,
    mtdadaAppearanceValues,
    customMtdadaAppearanceFromTheme,
    enterCustomMtdadaAppearance,
    normalizeMtdadaAppearance,
    normalizeHexColor,
    readMtdadaAppearanceDefault,
    resolveMtdadaAppearance,
    resolveMtdadaGridColor,
    switchMtdadaAppearanceTheme,
    updateCustomMtdadaAppearance,
    writeMtdadaAppearanceDefault,
} from "../src/lib/mtdada/mtdada-appearance";

const storage = new Map<string, string>();
let originalWindow: PropertyDescriptor | undefined;
beforeEach(() => {
    originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    storage.clear();
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: {
            localStorage: {
                getItem: (key: string) => storage.get(key) ?? null,
                setItem: (key: string, value: string) => storage.set(key, value),
                removeItem: (key: string) => storage.delete(key),
            },
        },
    });
});
afterEach(() => {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
});

describe("mtdada appearance persistence and presets", () => {
    const custom = {
        mode: "custom" as const,
        custom: { baseTheme: "light" as const, backgroundColor: "#DFE9E6", backgroundBrightness: -3, gridColor: "#345678", gridOpacity: 27 },
    };

    test("defaults to white when first switching to light while preserving saved gray snapshots", () => {
        expect(resolveMtdadaAppearance(undefined, "light").background).toBe("#FFFFFF");
        expect(resolveMtdadaAppearance(switchMtdadaAppearanceTheme({ mode: "dark" }, "light"), "dark").background).toBe("#FFFFFF");
        const saved = mtdadaAppearanceForPreset("light");
        saved.preset!.values.backgroundColor = "#F0F0F0";
        const reopened = normalizeMtdadaAppearance(JSON.parse(JSON.stringify(saved)), "light");
        expect(resolveMtdadaAppearance(reopened, "light").background).toBe("#F0F0F0");
        expect(resolveMtdadaAppearance({ mode: "dark" }, "light").background).toBe("#000000");
    });

    test("retains every custom value across both fixed themes and a JSON save/reopen", () => {
        const switched = mtdadaAppearanceForTheme("light", mtdadaAppearanceForTheme("dark", custom));
        const reopened = normalizeMtdadaAppearance(JSON.parse(JSON.stringify(switched)), "dark");
        expect(enterCustomMtdadaAppearance(reopened, "dark").custom).toEqual(custom.custom);
        expect(custom.custom.backgroundBrightness).toBe(-3);
    });

    test("visiting presets retains fine tuning in its own tone and restores that tone's selection", () => {
        let appearance = custom as ReturnType<typeof normalizeMtdadaAppearance>;
        for (const preset of MTDADA_APPEARANCE_PRESETS) {
            appearance = mtdadaAppearanceForPreset(preset.id, appearance);
            expect(resolveMtdadaAppearance(appearance, "light").baseTheme).toBe(preset.values.baseTheme);
        }
        const reopened = normalizeMtdadaAppearance(JSON.parse(JSON.stringify(appearance)), "light");
        expect(reopened.mode).toBe("preset");
        expect(reopened.preset?.id).toBe("slate");
        expect(reopened.themeMemory?.light?.custom).toEqual(custom.custom);
        expect(reopened.custom).toBeUndefined();
        const light = switchMtdadaAppearanceTheme(reopened, "light");
        expect(light.preset?.id).toBe("mint");
        expect(light.custom).toEqual(custom.custom);
    });

    test("fine tuning starts from the visible preset, not the remembered custom colors", () => {
        const preset = mtdadaAppearanceForPreset("dark", custom);
        const edited = updateCustomMtdadaAppearance(preset, { gridOpacity: 19 }, "light");
        expect(edited.mode).toBe("custom");
        expect(edited.custom).toEqual({ ...preset.preset!.values, gridOpacity: 19 });
        expect(preset.themeMemory?.light?.custom).toEqual(custom.custom);
        expect(preset.preset!.values.gridOpacity).not.toBe(19);
    });

    test("preset colors are stored as a snapshot and survive normalization unchanged", () => {
        const appearance = mtdadaAppearanceForPreset("mint");
        appearance.preset!.values.backgroundColor = "#DDEEDD";
        const saved = normalizeMtdadaAppearance(JSON.parse(JSON.stringify(appearance)), "dark");
        expect(resolveMtdadaAppearance(saved, "dark").background).toBe("#DDEEDD");
        expect(mtdadaAppearanceForPreset("mint").preset!.values.backgroundColor).toBe("#DFE9E6");
    });

    test("preserves existing custom colors including explicitly black grids", () => {
        const legacy = { mode: "custom", custom: { baseTheme: "dark", backgroundColor: "#111111", backgroundBrightness: -4, gridColor: "#000000", gridOpacity: 100 } };
        expect(normalizeMtdadaAppearance(legacy, "light")).toEqual(legacy);
        expect(resolveMtdadaGridColor(normalizeMtdadaAppearance(legacy, "light"), "light", "lines")).toBe("rgba(0,0,0,1)");
    });

    test("new preset line colors remain distinguishable after the viewport opacity is applied", () => {
        for (const preset of MTDADA_APPEARANCE_PRESETS) {
            const appearance = mtdadaAppearanceForPreset(preset.id);
            const background = resolveMtdadaAppearance(appearance, "light").background;
            const rgba = resolveMtdadaGridColor(appearance, "light", "lines").match(/^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/)!;
            expect(rgba).not.toBeNull();
            const difference = [1, 3, 5].map((offset, i) => Math.abs(Number(rgba[i + 1]) - parseInt(background.slice(offset, offset + 2), 16)) * Number(rgba[4]) * 0.46);
            expect(Math.max(...difference)).toBeGreaterThan(15);
        }
        expect(resolveMtdadaGridColor(mtdadaAppearanceForTheme("dark"), "light", "lines")).not.toBe("#000000");
    });

    test("rejects malformed presets and retains a valid custom fallback", () => {
        const broken = normalizeMtdadaAppearance({ mode: "preset", preset: { id: "missing", values: custom.custom }, custom: custom.custom }, "dark");
        expect(broken.mode).toBe("custom");
        expect(broken.preset).toBeUndefined();
        expect(broken.custom).toEqual(custom.custom);
        expect(normalizeMtdadaAppearance({ mode: "preset", preset: { id: "light", values: { ...custom.custom, backgroundColor: "bad-color" } } }, "dark")).toEqual({ mode: "dark" });
    });

    test("normalizes supported hex formats and rejects non-colors", () => {
        expect(normalizeHexColor(" F3DCE5 ")).toBe("#F3DCE5");
        expect(normalizeHexColor("#f3d")).toBe("#FF33DD");
        for (const value of ["#", "#12345", "#GGGGGG", "url(example)", "#12345678"]) expect(normalizeHexColor(value)).toBeNull();
    });

    test("bounds numeric inputs and handles non-finite values without corrupting colors", () => {
        const bounded = normalizeMtdadaAppearance({ ...custom, custom: { ...custom.custom, backgroundBrightness: 80, gridOpacity: -5 } }, "dark");
        expect(bounded.custom).toMatchObject({ backgroundBrightness: 30, gridOpacity: 0 });
        const invalid = normalizeMtdadaAppearance({ ...custom, custom: { ...custom.custom, backgroundBrightness: NaN, gridOpacity: Infinity } }, "dark");
        expect(Number.isFinite(invalid.custom!.gridOpacity)).toBe(true);
        expect(invalid.custom!.backgroundBrightness).toBe(0);
    });

    test("changing tone switches background, grid and interface together and preserves the other tone", () => {
        const switched = updateCustomMtdadaAppearance(custom, { baseTheme: "dark" }, "light");
        expect(switched.custom).toEqual({ baseTheme: "dark", backgroundColor: "#000000", backgroundBrightness: 0, gridColor: "#FFFFFF", gridOpacity: 32 });
        expect(switchMtdadaAppearanceTheme(switched, "light").custom).toEqual(custom.custom);
    });

    test("brightness changes lightness while preserving chroma and hue", () => {
        const appearance = customMtdadaAppearanceFromTheme("light");
        appearance.custom!.backgroundColor = "#F3DCE5";
        const brighter = resolveMtdadaAppearance(updateCustomMtdadaAppearance(appearance, { backgroundBrightness: 10 }, "light"), "light").background;
        const darker = resolveMtdadaAppearance(updateCustomMtdadaAppearance(appearance, { backgroundBrightness: -10 }, "light"), "light").background;
        const parts = (color: string) => color.match(/^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/)!;
        expect(Number(parts(brighter)[1])).toBeGreaterThan(Number(parts(darker)[1]));
        expect(parts(brighter).slice(2)).toEqual(parts(darker).slice(2));
    });

    test("account defaults retain preset snapshots, custom memory and the chosen grid style", () => {
        setActiveUserScope("account-A");
        const value = { appearance: mtdadaAppearanceForPreset("slate", custom), backgroundMode: "blank" as const };
        writeMtdadaAppearanceDefault(value);
        expect(readMtdadaAppearanceDefault()).toEqual(value);
        setActiveUserScope("account-B");
        expect(readMtdadaAppearanceDefault()).toBeNull();
        setActiveUserScope("account-A");
        expect(enterCustomMtdadaAppearance(mtdadaAppearanceForTheme("light", readMtdadaAppearanceDefault()!.appearance), "dark").custom).toEqual(custom.custom);
    });

    test("editing a fixed legacy appearance starts from what is visible", () => {
        const legacy = mtdadaAppearanceForTheme("light", custom);
        const values = mtdadaAppearanceValues(legacy, "dark");
        expect(values.backgroundColor).toBe("#FFFFFF");
        expect(values.gridOpacity).toBe(80);
        expect(updateCustomMtdadaAppearance(legacy, { gridOpacity: 22 }, "dark").custom).toEqual({ ...values, gridOpacity: 22 });
    });

    test("uses white for the classic light preset while retaining other swatches", () => {
        const light = MTDADA_APPEARANCE_PRESETS.filter((preset) => preset.values.baseTheme === "light");
        expect(light.map((preset) => preset.values.backgroundColor)).toEqual(["#FFFFFF", "#F3DCE5", "#EEE5D8", "#DFE9E6"]);
        expect(light.every((preset) => preset.values.gridColor === "#000000" && preset.values.gridOpacity === 23)).toBe(true);
        expect(MTDADA_APPEARANCE_PRESETS.filter((preset) => preset.values.baseTheme === "dark").map((preset) => preset.id)).toEqual(["dark", "slate"]);
    });

    test("separate light and dark fine tuning survive fixed modes, JSON reopen and repeated tone switches", () => {
        const pink = updateCustomMtdadaAppearance(mtdadaAppearanceForPreset("pink"), { backgroundBrightness: -2, gridOpacity: 21 }, "dark");
        const slate = updateCustomMtdadaAppearance(mtdadaAppearanceForPreset("slate", pink), { backgroundBrightness: 3, gridOpacity: 35 }, "light");
        const fixed = mtdadaAppearanceForTheme("light", slate);
        const reopened = normalizeMtdadaAppearance(JSON.parse(JSON.stringify(fixed)), "dark");
        const light = enterCustomMtdadaAppearance(reopened, "dark");
        expect(light.custom).toEqual(pink.custom);
        const dark = switchMtdadaAppearanceTheme(light, "dark");
        expect(dark.custom).toEqual(slate.custom);
        expect(switchMtdadaAppearanceTheme(dark, "light").custom).toEqual(pink.custom);
        expect(enterCustomMtdadaAppearance(dark, "light")).toBe(dark);
    });

    test("a chosen preset survives fixed mode and reopen without silently restoring older fine tuning", () => {
        const selected = mtdadaAppearanceForPreset("pink", custom);
        const fixed = mtdadaAppearanceForTheme("dark", selected);
        const reopened = normalizeMtdadaAppearance(JSON.parse(JSON.stringify(fixed)), "dark");
        const light = enterCustomMtdadaAppearance(mtdadaAppearanceForTheme("light", reopened), "dark");
        expect(light.mode).toBe("preset");
        expect(light.preset).toEqual(selected.preset);
        expect(light.custom).toEqual(custom.custom);
        expect(resolveMtdadaAppearance(light, "dark").background).toBe("#F3DCE5");
    });

    test("legacy opposite-tone custom memory is retained but never applied to the current tone", () => {
        const legacy = { mode: "preset" as const, preset: mtdadaAppearanceForPreset("dark").preset, custom: custom.custom };
        const normalized = normalizeMtdadaAppearance(legacy, "dark");
        expect(normalized).toEqual(legacy);
        const dark = enterCustomMtdadaAppearance(mtdadaAppearanceForTheme("dark", normalized), "light");
        expect(resolveMtdadaAppearance(dark, "light").baseTheme).toBe("dark");
        expect(switchMtdadaAppearanceTheme(dark, "light").custom).toEqual(custom.custom);
    });

    test("selecting the current tone is a no-op for fixed, preset and custom appearances", () => {
        const fixed = mtdadaAppearanceForTheme("light", custom);
        const preset = mtdadaAppearanceForPreset("pink", custom);
        for (const appearance of [fixed, preset, custom]) {
            expect(switchMtdadaAppearanceTheme(appearance, "light")).toBe(appearance);
        }
        const dark = mtdadaAppearanceForTheme("dark", custom);
        expect(switchMtdadaAppearanceTheme(dark, "dark")).toBe(dark);
    });

    test("a legacy fixed tone keeps its visible values and older tuning after a round trip and reopen", () => {
        for (const theme of ["light", "dark"] as const) {
            const savedCustom = updateCustomMtdadaAppearance(mtdadaAppearanceForPreset(theme), { gridOpacity: 17 }, theme);
            const fixed = mtdadaAppearanceForTheme(theme, savedCustom);
            const visible = mtdadaAppearanceValues(fixed, theme);
            const opposite = theme === "light" ? "dark" : "light";
            const away = switchMtdadaAppearanceTheme(fixed, opposite);
            const reopened = normalizeMtdadaAppearance(JSON.parse(JSON.stringify(away)), opposite);
            const restored = switchMtdadaAppearanceTheme(reopened, theme);
            expect(mtdadaAppearanceValues(restored, opposite)).toEqual(visible);
            expect(restored.custom).toEqual(savedCustom.custom);
            expect(restored.preset?.values.gridOpacity).toBe(theme === "light" ? 80 : 32);
            expect(mtdadaAppearanceValues(switchMtdadaAppearanceTheme(restored, opposite), theme)).toEqual(mtdadaAppearanceValues(away, theme));
        }
    });

    test("rejects invalid and opposite-tone saved entries while retaining valid saved snapshots", () => {
        const value = { ...custom, themeMemory: { light: { mode: "preset", preset: { id: "pink", values: { ...custom.custom, backgroundColor: "#F3DCE5" } } }, dark: custom } };
        const normalized = normalizeMtdadaAppearance(value, "light");
        expect(normalized.themeMemory?.dark).toBeUndefined();
        expect(normalized.themeMemory?.light?.preset?.values.backgroundColor).toBe("#F3DCE5");
        const invalid = normalizeMtdadaAppearance({ ...value, themeMemory: { dark: { mode: "preset", preset: { id: "missing", values: custom.custom } } } }, "light");
        expect(invalid.themeMemory).toBeUndefined();
        expect(invalid.custom).toEqual(custom.custom);
    });
});
