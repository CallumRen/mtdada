import { describe, expect, test } from "bun:test";

import { mtdadaTextFontSize } from "@/lib/mtdada/mtdada-text-scale";

describe("mtdada text font scaling", () => {
    test("keeps the configured base size at the default node size", () => {
        expect(mtdadaTextFontSize(340, 240, 14)).toBe(14);
    });

    test("scales proportionally when the node grows in both directions", () => {
        expect(mtdadaTextFontSize(680, 480, 14)).toBeCloseTo(28);
    });

    test("responds when only one dimension changes", () => {
        expect(mtdadaTextFontSize(680, 240, 14)).toBeCloseTo(14 * Math.sqrt(2));
    });

    test("uses metadata font size as the base and clamps extremes", () => {
        expect(mtdadaTextFontSize(340, 240, 20)).toBe(20);
        expect(mtdadaTextFontSize(1, 1, 2)).toBe(8);
        expect(mtdadaTextFontSize(10_000, 10_000, 20)).toBe(72);
    });
});
