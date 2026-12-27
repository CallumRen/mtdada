import { expect, test } from "bun:test";

import { hasMtdadaTextSelection } from "../src/pages/mtdada/use-mtdada-keyboard";

test("Mtdada copy shortcut yields to a real browser text selection", () => {
    expect(hasMtdadaTextSelection(null)).toBe(false);
    expect(hasMtdadaTextSelection({ isCollapsed: true, rangeCount: 1, toString: () => "Agent 文本" })).toBe(false);
    expect(hasMtdadaTextSelection({ isCollapsed: false, rangeCount: 0, toString: () => "Agent 文本" })).toBe(false);
    expect(hasMtdadaTextSelection({ isCollapsed: false, rangeCount: 1, toString: () => "" })).toBe(false);
    expect(hasMtdadaTextSelection({ isCollapsed: false, rangeCount: 1, toString: () => "Agent 文本" })).toBe(true);
});

test("Mtdada keyboard keeps node copy as the fallback when no text is selected", async () => {
    const source = await Bun.file(new URL("../src/pages/mtdada/use-mtdada-keyboard.ts", import.meta.url)).text();
    expect(source).toContain("if (hasMtdadaTextSelection(window.getSelection())) return;");
    expect(source).toContain("event.preventDefault();\n                copySelectedNodes();");
});
