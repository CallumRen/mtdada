import { describe, expect, test } from "bun:test";

import {
    applyMtdadaSelectionStrategy,
    mtdadaSelectionHitsBounds,
    createMtdadaSelectionBounds,
    createMtdadaSelectionSpatialIndexCache,
    offsetSelectedNodeBounds,
    resolveMtdadaPointerIntent,
    resolveMtdadaSelectionHitMode,
    resolveMtdadaSelectionPreviewDelta,
    resolveMtdadaSelectionStrategy,
    selectedNodesWorldBounds,
} from "@/lib/mtdada/mtdada-selection";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import { moduleGroupSource } from "./helpers/module-group-source";

describe("mtdada selection semantics", () => {
    test("maps modifiers to replace, add, toggle, and subtract strategies", () => {
        expect(resolveMtdadaSelectionStrategy({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false })).toBe("replace");
        expect(resolveMtdadaSelectionStrategy({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: true })).toBe("add");
        expect(resolveMtdadaSelectionStrategy({ altKey: false, ctrlKey: true, metaKey: false, shiftKey: false })).toBe("toggle");
        expect(resolveMtdadaSelectionStrategy({ altKey: false, ctrlKey: false, metaKey: true, shiftKey: false })).toBe("toggle");
        expect(resolveMtdadaSelectionStrategy({ altKey: true, ctrlKey: true, metaKey: true, shiftKey: true })).toBe("subtract");
    });

    test("uses intersection in both drag directions", () => {
        expect(resolveMtdadaSelectionHitMode(0, 100)).toBe("intersect");
        expect(resolveMtdadaSelectionHitMode(100, 0)).toBe("intersect");
        expect(createMtdadaSelectionBounds(100, 80, 0, 20)).toEqual({ left: 0, top: 20, right: 100, bottom: 80 });
    });

    test("distinguishes fully contained nodes from partially intersecting nodes", () => {
        const selection = { left: 0, top: 0, right: 100, bottom: 100 };
        const contained = { left: 10, top: 10, right: 90, bottom: 90 };
        const partial = { left: 80, top: 80, right: 120, bottom: 120 };

        expect(mtdadaSelectionHitsBounds(selection, contained, "contain")).toBe(true);
        expect(mtdadaSelectionHitsBounds(selection, partial, "contain")).toBe(false);
        expect(mtdadaSelectionHitsBounds(selection, partial, "intersect")).toBe(true);
    });

    test("applies all four selection strategies against the gesture-start snapshot", () => {
        const initial = ["a", "b"];
        const hits = ["b", "c"];

        expect([...applyMtdadaSelectionStrategy(initial, hits, "replace")]).toEqual(["b", "c"]);
        expect([...applyMtdadaSelectionStrategy(initial, hits, "add")]).toEqual(["a", "b", "c"]);
        expect([...applyMtdadaSelectionStrategy(initial, hits, "toggle")]).toEqual(["a", "c"]);
        expect([...applyMtdadaSelectionStrategy(initial, hits, "subtract")]).toEqual(["a"]);
    });

    test("derives transient include/remove markers without cloning the full selection", () => {
        const initial = new Set(["a", "b"]);
        const hits = new Set(["b", "c"]);

        expect(resolveMtdadaSelectionPreviewDelta(initial, hits, "replace")).toEqual({ includeNodeIds: new Set(["c"]), removeNodeIds: new Set(["a"]) });
        expect(resolveMtdadaSelectionPreviewDelta(initial, hits, "add")).toEqual({ includeNodeIds: new Set(["c"]), removeNodeIds: new Set() });
        expect(resolveMtdadaSelectionPreviewDelta(initial, hits, "toggle")).toEqual({ includeNodeIds: new Set(["c"]), removeNodeIds: new Set(["b"]) });
        expect(resolveMtdadaSelectionPreviewDelta(initial, hits, "subtract")).toEqual({ includeNodeIds: new Set(), removeNodeIds: new Set(["b"]) });
    });

    test("routes default mouse selection without stealing trackpad or temporary hand gestures", () => {
        const pointer = { altKey: false, background: true, boxSelectEnabled: true, button: 0, ctrlKey: false, metaKey: false, pointerType: "mouse", shiftKey: false, spacePressed: false };
        expect(resolveMtdadaPointerIntent(pointer)).toBe("select");
        expect(resolveMtdadaPointerIntent({ ...pointer, spacePressed: true })).toBe("pan");
        expect(resolveMtdadaPointerIntent({ ...pointer, button: 1 })).toBe("pan");
        expect(resolveMtdadaPointerIntent({ ...pointer, button: 2 })).toBe("pan");
        expect(resolveMtdadaPointerIntent({ ...pointer, pointerType: "touch" })).toBe("pan");
        expect(resolveMtdadaPointerIntent({ ...pointer, background: false })).toBe("ignore");
        expect(resolveMtdadaPointerIntent({ ...pointer, background: false, button: 2 })).toBe("ignore");
        expect(resolveMtdadaPointerIntent({ ...pointer, background: false, spacePressed: true })).toBe("pan");
        expect(resolveMtdadaPointerIntent({ ...pointer, background: false, button: 1 })).toBe("pan");
        expect(resolveMtdadaPointerIntent({ ...pointer, boxSelectEnabled: false })).toBe("pan");
        expect(resolveMtdadaPointerIntent({ ...pointer, boxSelectEnabled: false, shiftKey: true })).toBe("select");
    });

    test("reuses the selectable-node spatial index until the node array changes", () => {
        const nodes: MtdadaNodeData[] = [
            node("batch-root", 0, 0, { isBatchRoot: true, imageBatchExpanded: false }),
            node("batch-child", 20, 20, { batchRootId: "batch-root" }),
            { ...node("frame", 300, 0), type: MtdadaNodeType.Frame, metadata: { frame: { collapsed: true, expandedWidth: 160, expandedHeight: 90 } } },
            { ...node("frame-child", 320, 20), parentId: "frame" },
            node("visible", 600, 0),
        ];
        const cache = createMtdadaSelectionSpatialIndexCache();
        const first = cache.get(nodes);

        expect(cache.get(nodes)).toBe(first);
        expect(first.query({ left: -10, top: -10, right: 1000, bottom: 300 }).map((item) => item.id)).toEqual(["batch-root", "frame", "visible"]);
        expect(cache.get([...nodes])).not.toBe(first);
    });

    test("uses region selection as the page default and commits selection outside pointer-move", async () => {
        const projectSource = await Promise.resolve(moduleGroupSource("pages/mtdada/project.tsx"));
        const controllerSource = await Bun.file(new URL("../src/pages/mtdada/use-mtdada-selection-controller.ts", import.meta.url)).text();
        const mtdadaSource = await Bun.file(new URL("../src/components/mtdada/mtdada-viewport.tsx", import.meta.url)).text();
        const graphicsSource = await Bun.file(new URL("../src/components/mtdada/mtdada-leafer-graphics-layer.tsx", import.meta.url)).text();
        const globalStyles = await Bun.file(new URL("../src/styles/globals.css", import.meta.url)).text();

        expect(projectSource).toContain('useState<MtdadaToolMode>("box-select")');
        const pointerMoveBody = controllerSource.slice(controllerSource.indexOf("const handlePointerMove"), controllerSource.indexOf("const finishSelection"));
        expect(pointerMoveBody).not.toContain("setSelectedNodeIds(");
        expect(controllerSource).toContain("updateSelectionPreview(screenToMtdada(clientX, clientY), true)");
        expect(mtdadaSource).toContain('"mtdada-cursor-select"');
        expect(mtdadaSource).not.toContain('"cursor-crosshair"');
        expect(graphicsSource).toContain('fill: "transparent"');
        expect(graphicsSource).toContain("dashPattern: [4 / scale, 4 / scale]");
        expect(globalStyles).toContain(".mtdada-cursor-select");
        expect(globalStyles).not.toContain("filter='drop-shadow");
    });

    test("offsets multi-select bounds with the live drag preview", () => {
        const bounds = selectedNodesWorldBounds([node("a", 100, 40), node("b", 300, 80)]);
        expect(bounds).toEqual({ left: 100, top: 40, width: 360, height: 130, count: 2 });
        expect(offsetSelectedNodeBounds(bounds!, { x: 40, y: -20 })).toEqual({ left: 140, top: 20, width: 360, height: 130, count: 2 });
        expect(selectedNodesWorldBounds([node("a", 100, 40), node("b", 300, 80)], { x: 40, y: -20, nodeIds: new Set(["a", "b"]) })).toEqual({ left: 140, top: 20, width: 360, height: 130, count: 2 });
    });
});

function node(id: string, x: number, y: number, metadata: MtdadaNodeData["metadata"] = {}): MtdadaNodeData {
    return {
        id,
        type: MtdadaNodeType.Image,
        title: id,
        position: { x, y },
        width: 160,
        height: 90,
        metadata,
    };
}
