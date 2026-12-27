import { describe, expect, test } from "bun:test";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MtdadaViewport } from "../src/components/mtdada/mtdada-viewport";
import { mtdadaAppearanceForTheme } from "../src/lib/mtdada/mtdada-appearance";
import { applyMtdadaLiveViewport, MTDADA_GRAPHICS_VIEWPORT_PREVIEW_EVENT, MTDADA_GRID_BLEED, MTDADA_VIEWPORT_PREVIEW_EVENT, mtdadaGridMetrics, registerMtdadaScreenControl } from "../src/lib/mtdada/mtdada-live-viewport";
import type { MtdadaBackgroundMode } from "../src/lib/mtdada-theme";
import type { ViewportTransform } from "../src/types/mtdada";

const viewports: ViewportTransform[] = [
    { x: 0, y: 0, k: 1 },
    { x: 389.5, y: -207.25, k: 0.05 },
    { x: -17.125, y: 20.875, k: 0.119 },
    { x: -17.125, y: 20.875, k: 0.12 },
    { x: 150.2, y: -40.1, k: 0.666 },
    { x: 150.2, y: -40.1, k: 0.667 },
    { x: -1800.5, y: 3100.75, k: 2 },
];

function renderGrid(mode: MtdadaBackgroundMode, viewport: ViewportTransform, theme: "light" | "dark" = "dark") {
    const markup = renderToStaticMarkup(
        <MtdadaViewport containerRef={createRef<HTMLDivElement>()} viewport={viewport} onViewportChange={() => {}} backgroundMode={mode} appearance={mtdadaAppearanceForTheme(theme)}>
            <div data-test-node />
        </MtdadaViewport>,
    );
    return markup.match(/<div data-mtdada-grid-layer[^>]*>/)?.[0] ?? null;
}

describe("mtdada screen-space background", () => {
    const baseByMode = { lines: 32, dots: 24 } as const;

    for (const mode of ["lines", "dots"] as const) {
        test(`${mode} keeps stable screen-space geometry across zoom and pan`, () => {
            for (const theme of ["light", "dark"] as const) {
                for (const viewport of viewports) {
                    const markup = renderGrid(mode, viewport, theme);
                    const base = baseByMode[mode];
                    const { spacing, offsetX, offsetY } = mtdadaGridMetrics(viewport, base);
                    expect(markup).not.toBeNull();
                    expect(markup).toContain(`data-mtdada-grid-base="${base}"`);
                    expect(markup).toContain(`top:-${MTDADA_GRID_BLEED}px`);
                    expect(markup).toContain(`left:-${MTDADA_GRID_BLEED}px`);
                    expect(markup).toContain(`background-size:${spacing}px ${spacing}px`);
                    expect(markup).toContain(`transform:translate3d(${offsetX}px, ${offsetY}px, 0)`);
                    expect(markup).not.toContain("var(--mtdada-");
                    if (mode === "dots") expect(markup).toContain("1px, transparent 1.4px");
                }
            }
        });
    }

    test("blank mode renders no grid at any viewport", () => {
        for (const viewport of viewports) expect(renderGrid("blank", viewport)).toBeNull();
    });

    test("live updates transform the world and grid without mutating inherited mtdada variables", () => {
        const properties = new Map<string, string>([["--mtdada-committed-scale", "0.5"]]);
        const world = { isConnected: true, style: { transform: "", transformOrigin: "", willChange: "" } };
        const grid = { isConnected: true, dataset: { mtdadaGridBase: "32" }, style: { backgroundSize: "", transform: "" } };
        const container = Object.assign(new EventTarget(), {
            style: {
                getPropertyValue: (name: string) => properties.get(name) ?? "",
                setProperty: (name: string, value: string) => properties.set(name, value),
            },
            dataset: { mtdadaViewportInteracting: "true" },
            querySelector: (selector: string) => (selector === "[data-mtdada-world-layer]" ? world : grid),
        });
        const graphics: ViewportTransform[] = [];
        const previews: ViewportTransform[] = [];
        let scrolls = 0;
        container.addEventListener(MTDADA_GRAPHICS_VIEWPORT_PREVIEW_EVENT, (event) => graphics.push((event as CustomEvent<ViewportTransform>).detail));
        container.addEventListener(MTDADA_VIEWPORT_PREVIEW_EVENT, (event) => previews.push((event as CustomEvent<ViewportTransform>).detail));
        container.addEventListener("scroll", () => scrolls++);

        for (const viewport of viewports) {
            const { spacing, offsetX, offsetY } = mtdadaGridMetrics(viewport, 32);
            applyMtdadaLiveViewport(container as unknown as HTMLDivElement, viewport, false);
            expect(world.style.transform).toBe(`translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.k / 0.5})`);
            expect(grid.style.backgroundSize).toBe(`${spacing}px ${spacing}px`);
            expect(grid.style.transform).toBe(`translate3d(${offsetX}px, ${offsetY}px, 0)`);
            // 交互期不改根容器继承变量，避免整棵节点子树每帧强制重算样式。
            expect(properties.has("--mtdada-live-scale")).toBe(false);
            expect(properties.has("--mtdada-live-inverse-scale")).toBe(false);
        }
        expect(graphics).toEqual(viewports);
        expect(previews).toEqual([]);
        expect(scrolls).toBe(0);
        expect(world.style.willChange).toBe("transform");

        container.dataset.mtdadaViewportInteracting = "false";
        applyMtdadaLiveViewport(container as unknown as HTMLDivElement, viewports[0]);
        expect(properties.get("--mtdada-live-scale")).toBe("1");
        expect(properties.get("--mtdada-live-inverse-scale")).toBe("1");
        expect(world.style.willChange).toBe("");
        expect(previews).toEqual([viewports[0]]);
        expect(scrolls).toBe(1);
    });

    test("screen controls compensate live zoom, initialize on mount and stop updating on unmount", () => {
        const viewport = Object.assign(new EventTarget(), {
            dataset: { mtdadaViewportInteracting: "true" },
            style: { getPropertyValue: () => "1" },
            querySelector: () => null,
        }) as unknown as HTMLDivElement;
        const inverseScale = "--mtdada-control-inverse-scale";
        const mountControl = () => {
            const properties = new Map<string, string>();
            const writes: string[] = [];
            const element = {
                closest: () => viewport,
                style: {
                    setProperty(name: string, value: string) {
                        properties.set(name, value);
                        writes.push(value);
                    },
                    removeProperty: (name: string) => properties.delete(name),
                },
            } as unknown as HTMLElement;
            return { properties, writes, unmount: registerMtdadaScreenControl(element)! };
        };

        const first = mountControl();
        for (const transform of viewports) {
            applyMtdadaLiveViewport(viewport, transform, false);
            expect(Number(first.properties.get(inverseScale)) * transform.k).toBeCloseTo(1);
        }

        const second = mountControl();
        expect(second.properties.get(inverseScale)).toBe("0.5");
        applyMtdadaLiveViewport(viewport, { x: 110, y: 0, k: 2 }, false);
        expect(second.writes).toEqual(["0.5"]);
        second.unmount();
        applyMtdadaLiveViewport(viewport, { x: 0, y: 0, k: 1 }, false);
        expect(first.properties.get(inverseScale)).toBe("1");
        expect(second.properties.has(inverseScale)).toBe(false);
        expect(second.writes).toEqual(["0.5"]);
        first.unmount();
    });
});
