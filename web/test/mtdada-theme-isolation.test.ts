import { afterEach, describe, expect, test } from "bun:test";
import { useThemeStore } from "../src/stores/use-theme-store";
import { useMtdadaThemeStore } from "../src/stores/mtdada/use-mtdada-theme-store";

const workspaceBefore = useThemeStore.getState().theme;
const mtdadaBefore = useMtdadaThemeStore.getState().theme;
afterEach(() => {
    useThemeStore.setState({ theme: workspaceBefore });
    useMtdadaThemeStore.setState({ theme: mtdadaBefore, active: false });
});

describe("mtdada theme ownership", () => {
    test("default workspace aliases share the white semantic background", async () => {
        const css = await Bun.file(new URL("../src/styles/globals.css", import.meta.url)).text();
        expect(css.match(/--background:\s*(#[a-f0-9]+);/i)?.[1].toUpperCase()).toBe("#FFFFFF");
        expect(css).toContain("--user-page-bg: var(--background)");
        expect(css).not.toContain("--workspace-mtdada: #f4f4f5");
        expect(css).toContain("--background: #0f0f11");
        expect(css).toContain("--user-page-bg: #151517");
    });

    test("defaults to black while allowing an explicit light theme", () => {
        expect(useMtdadaThemeStore.getInitialState().theme).toBe("dark");
        useMtdadaThemeStore.getState().setTheme("light");
        expect(useMtdadaThemeStore.getState().theme).toBe("light");
    });
    test("editing the mtdada theme never mutates the workspace preference", () => {
        useThemeStore.setState({ theme: "light" });
        useMtdadaThemeStore.setState({ active: true });
        useMtdadaThemeStore.getState().setTheme("dark");
        expect(useThemeStore.getState().theme).toBe("light");
        expect(useMtdadaThemeStore.getState().theme).toBe("dark");
        useMtdadaThemeStore.setState({ active: false });
        expect(useThemeStore.getState().theme).toBe("light");
    });
    test("workspace switches cannot change mtdada preference", () => {
        useMtdadaThemeStore.setState({ theme: "light" });
        useThemeStore.getState().setTheme("dark");
        expect(useMtdadaThemeStore.getState().theme).toBe("light");
    });
    test("rejects malformed mtdada themes", () => {
        useMtdadaThemeStore.setState({ theme: "light", active: true });
        useMtdadaThemeStore.getState().setTheme("invalid" as "light");
        expect(useMtdadaThemeStore.getState().theme).toBe("light");
    });
    test("persistence source contract excludes transient route state", async () => {
        const source = await Bun.file(new URL("../src/stores/mtdada/use-mtdada-theme-store.ts", import.meta.url)).text();
        expect(source).toContain("partialize: ({ theme }) => ({ theme })");
    });
});
