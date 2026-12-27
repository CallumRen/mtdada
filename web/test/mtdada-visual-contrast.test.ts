import { describe, expect, test } from "bun:test";

import { mtdadaThemes } from "../src/lib/mtdada-theme";

describe("mtdada visual contrast", () => {
    test("uses white light surfaces and contrasting dark mtdada surfaces", () => {
        expect(mtdadaThemes.light.mtdada.background.toLowerCase()).toBe(mtdadaThemes.light.node.fill.toLowerCase());
        expect(mtdadaThemes.dark.mtdada.background.toLowerCase()).not.toBe(mtdadaThemes.dark.node.fill.toLowerCase());
        expect(mtdadaThemes.light.node.panel.toLowerCase()).toBe(mtdadaThemes.light.mtdada.background.toLowerCase());
        expect(mtdadaThemes.dark.node.panel.toLowerCase()).not.toBe(mtdadaThemes.dark.mtdada.background.toLowerCase());
    });

    test("changes only the mtdada substrate while retaining original surfaces", () => {
        expect(mtdadaThemes.light.mtdada.background).toBe("#FFFFFF");
        expect(mtdadaThemes.light.node.fill).toBe("#ffffff");
        expect(mtdadaThemes.light.node.edge).toBe("rgba(15,23,42,.16)");
        expect(mtdadaThemes.light.node.shadow).toBe("0 6px 18px rgba(15,23,42,.08)");
        expect(mtdadaThemes.light.node.hoverShadow).toBe("0 10px 24px rgba(15,23,42,.12)");
        expect(mtdadaThemes.light.toolbar.panel).toBe("rgba(255,255,255,.94)");
        expect(mtdadaThemes.light.spatial.elevated).toBe("rgba(255,255,255,.94)");

        expect(mtdadaThemes.dark.mtdada.background).toBe("#000000");
        expect(mtdadaThemes.dark.node.fill).toBe("#181818");
        expect(mtdadaThemes.dark.node.edge).toBe("rgba(255,255,255,.18)");
        expect(mtdadaThemes.dark.node.shadow).toBe("0 8px 24px rgba(0,0,0,.34)");
        expect(mtdadaThemes.dark.node.hoverShadow).toBe("0 12px 30px rgba(0,0,0,.46)");
        expect(mtdadaThemes.dark.toolbar.panel).toBe("rgba(20,20,20,.97)");
        expect(mtdadaThemes.dark.toolbar.border).toBe("rgba(255,255,255,.1)");
        expect(mtdadaThemes.dark.spatial.elevated).toBe("rgba(15,15,15,.97)");
    });

    test("pins intentional grid tokens while retaining mtdada grid opacity", async () => {
        expect(mtdadaThemes.light.mtdada.dot).toBe("rgba(0,0,0,.80)");
        expect(mtdadaThemes.light.mtdada.line).toBe("rgba(0,0,0,.80)");
        expect(mtdadaThemes.dark.mtdada.dot).toBe("rgba(255,255,255,.32)");
        expect(mtdadaThemes.dark.mtdada.line).toBe("rgba(255,255,255,.32)");

        const source = await Bun.file(new URL("../src/components/mtdada/mtdada-viewport.tsx", import.meta.url)).text();
        expect(source).toContain('opacity: mode === "dots" ? 0.62 : 0.4');
    });

    test("keeps the original transparent edge for standard mtdada nodes", async () => {
        const source = await Bun.file(new URL("../src/components/mtdada/mtdada-node.tsx", import.meta.url)).text();

        expect(source).toContain('border: isComposerNode ? "0" : "1px solid transparent"');
        expect(source).not.toContain('border: isComposerNode ? "0" : `1px solid ${theme.node.edge}`');
    });
});
