import { describe, expect, test } from "bun:test";

import { calculateMtdadaPreviewTransform, sameMtdadaViewport, shouldRebaseMtdadaRaster } from "../src/lib/mtdada/mtdada-leafer-viewport";

describe("calculateMtdadaPreviewTransform", () => {
    test("把已栅格视口映射到实时缩放视口", () => {
        expect(calculateMtdadaPreviewTransform(
            { x: 80, y: 25, k: 1.5 },
            { x: 100, y: 50, k: 1 },
        )).toEqual({ ratio: 1.5, x: -70, y: -50 });
    });

    test("仅平移时保持单位缩放", () => {
        expect(calculateMtdadaPreviewTransform(
            { x: 135, y: 70, k: 1.25 },
            { x: 100, y: 50, k: 1.25 },
        )).toEqual({ ratio: 1, x: 35, y: 20 });
    });
});

describe("shouldRebaseMtdadaRaster", () => {
    const rasterViewport = { x: 100, y: 50, k: 1 };

    test("常规缩放复用当前栅格", () => {
        expect(shouldRebaseMtdadaRaster({ x: 90, y: 45, k: 0.85 }, rasterViewport)).toBe(false);
        expect(shouldRebaseMtdadaRaster({ x: 80, y: 40, k: 1.25 }, rasterViewport)).toBe(false);
    });

    test("超出缓存阈值时重建栅格基线", () => {
        expect(shouldRebaseMtdadaRaster({ x: 90, y: 45, k: 0.849 }, rasterViewport)).toBe(true);
        expect(shouldRebaseMtdadaRaster({ x: 80, y: 40, k: 1.251 }, rasterViewport)).toBe(true);
    });
});

test("sameMtdadaViewport 比较完整视口", () => {
    expect(sameMtdadaViewport({ x: 1, y: 2, k: 1.5 }, { x: 1, y: 2, k: 1.5 })).toBe(true);
    expect(sameMtdadaViewport({ x: 1, y: 2, k: 1.5 }, { x: 1, y: 3, k: 1.5 })).toBe(false);
});
