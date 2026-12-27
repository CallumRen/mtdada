import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, test } from "bun:test";

const mtdadaStylesSource = readFileSync(resolve(import.meta.dir, "../src/styles/globals.css"), "utf8");
const nodeSource = readFileSync(resolve(import.meta.dir, "../src/components/mtdada/mtdada-node.tsx"), "utf8");
const liveViewportSource = readFileSync(resolve(import.meta.dir, "../src/lib/mtdada/mtdada-live-viewport.ts"), "utf8");

describe("mtdada node title interaction", () => {
    test("disables iframe hit testing only during node dragging", () => {
        expect(mtdadaStylesSource).toMatch(/\[data-mtdada-node-dragging="true"\] \.node-element iframe\s*\{\s*pointer-events: none;/);
        expect(liveViewportSource).toContain('setMtdadaGestureActive(container, "mtdadaNodeDragging", Boolean(preview))');
        expect(liveViewportSource).toContain('if (active) container.dataset[attribute] = "true"');
        expect(liveViewportSource).toContain("else delete container.dataset[attribute]");
    });
    test("keeps title editing separate from node-body dragging and protects locked titles", () => {
        expect(nodeSource).toContain("editable={!onPickReference && !readOnly && !data.metadata?.locked && Boolean(onTitleChange)}");
        expect(nodeSource).toContain("onMouseDown={(event) => onMouseDown(event, data.id)}");
        const selection = readFileSync(resolve(import.meta.dir, "../src/pages/mtdada/use-mtdada-selection-controller.ts"), "utf8");
        expect(selection).toContain("if (clickedNode?.metadata?.locked)");
        expect(selection).toContain("!node.metadata?.locked");
        expect(nodeSource).toContain("onClick={onEdit}");
    });
    test("keeps the toolbar hover bridge from intercepting the external title", () => {
        const hoverBridge = mtdadaStylesSource.match(/\.mtdada-node-toolbar::after\s*\{([\s\S]*?)\}/)?.[1] || "";

        expect(hoverBridge).toContain("pointer-events: none;");
    });
});
