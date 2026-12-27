import { describe, expect, test } from "bun:test";

import { MTDADA_SHORTCUTS, filterMtdadaShortcuts } from "../src/lib/mtdada/mtdada-shortcuts";

describe("mtdada shortcuts", () => {
    test("uses Ctrl/Cmd + F for search and Shift + Ctrl/Cmd + F for focus mode", () => {
        expect(MTDADA_SHORTCUTS.find((shortcut) => shortcut.id === "search")?.keys).toEqual([["Ctrl / Cmd", "F"]]);
        expect(MTDADA_SHORTCUTS.find((shortcut) => shortcut.id === "focus")?.keys).toEqual([["Shift", "Ctrl / Cmd", "F"]]);
    });

    test("documents default region selection and trackpad-friendly panning", () => {
        expect(MTDADA_SHORTCUTS.find((shortcut) => shortcut.id === "box-select")?.keys[0]).toEqual(["空白处左键拖动"]);
        expect(MTDADA_SHORTCUTS.find((shortcut) => shortcut.id === "pan")?.keys).toEqual([
            ["滚轮"],
            ["Shift", "滚轮"],
            ["触控板双指"],
            ["Space", "左键拖动"],
            ["中键拖动"],
        ]);
    });

    test("searches titles, descriptions, keys and keywords", () => {
        expect(filterMtdadaShortcuts("粘贴").map((shortcut) => shortcut.id)).toContain("paste");
        expect(filterMtdadaShortcuts("缩放").map((shortcut) => shortcut.id)).toEqual(expect.arrayContaining(["zoom-wheel", "zoom-controls", "zoom-presets"]));
        expect(filterMtdadaShortcuts("Alt L").map((shortcut) => shortcut.id)).toContain("batch-connect");
    });

    test("filters by category without losing the full catalog", () => {
        expect(filterMtdadaShortcuts("", "common").every((shortcut) => shortcut.category === "common")).toBe(true);
        expect(filterMtdadaShortcuts("", "all")).toHaveLength(MTDADA_SHORTCUTS.length);
    });
});
