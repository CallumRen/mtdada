import { describe, expect, test } from "bun:test";
import { MTDADA_PROMPT_FONT_SIZES, DEFAULT_MTDADA_PROMPT_FONT_SIZE, normalizeMtdadaPromptFontSize } from "@/stores/mtdada/use-mtdada-prompt-preferences-store";
import { clampPromptHeight, estimatePromptContentHeight, promptEditorBounds } from "@/components/mtdada/mtdada-node-prompt-resize";

describe("mtdada prompt reading preferences", () => {
    test("accepts supported font sizes and discards malformed persisted values", () => {
        for (const size of MTDADA_PROMPT_FONT_SIZES) expect(normalizeMtdadaPromptFontSize(size)).toBe(size);
        for (const value of [null, undefined, "24", Number.NaN, Number.POSITIVE_INFINITY, {}]) {
            expect(normalizeMtdadaPromptFontSize(value)).toBe(DEFAULT_MTDADA_PROMPT_FONT_SIZE);
        }
        expect(normalizeMtdadaPromptFontSize(24)).toBe(20);
        expect(normalizeMtdadaPromptFontSize(0)).toBe(10);
    });

    test("reserves a useful writing area and counts references separately", () => {
        expect(promptEditorBounds(false, false).min).toBe(104);
        expect(promptEditorBounds(true, false).min).toBe(280);
        expect(promptEditorBounds(false, true).min).toBe(168);
        expect(promptEditorBounds(true, true).min).toBe(344);
        expect(estimatePromptContentHeight("", false)).toBe(104);
    });

    test("larger fonts get larger scroll and resize bounds without invalid ranges", () => {
        const text = "long prompt ".repeat(100);
        const small = promptEditorBounds(false, true, 12);
        const large = promptEditorBounds(false, true, 24);
        expect(large.max).toBeGreaterThan(small.max);
        expect(estimatePromptContentHeight(text, false, 24)).toBeGreaterThan(estimatePromptContentHeight(text, false, 12));
        for (const size of MTDADA_PROMPT_FONT_SIZES) {
            for (const expanded of [false, true]) {
                const bounds = promptEditorBounds(expanded, false, size);
                expect(bounds.max).toBeGreaterThanOrEqual(bounds.min);
                expect(clampPromptHeight(10000, bounds)).toBe(bounds.max);
                expect(clampPromptHeight(0, bounds)).toBe(bounds.min);
            }
        }
    });
});
