import { describe, expect, it } from "bun:test";

import { drawingEngineForNode } from "../src/lib/mtdada/mtdada-drawing-engine";
import { summarizeMtdadaDrawing } from "../src/lib/mtdada/mtdada-drawing-storage";

describe("mtdada drawing engines", () => {
    it("treats drawings without an engine as legacy tldraw documents", () => {
        expect(drawingEngineForNode({ metadata: {} } as never)).toBe("tldraw");
        expect(drawingEngineForNode({ metadata: { drawingEngine: "excalidraw" } } as never)).toBe("excalidraw");
    });

    it("summarizes Excalidraw elements without deleted records", () => {
        expect(summarizeMtdadaDrawing("excalidraw", {
            elements: [{ id: "visible", isDeleted: false }, { id: "deleted", isDeleted: true }],
        })).toEqual({ shapeCount: 1, pageCount: 1 });
    });

    it("keeps the legacy tldraw snapshot summary", () => {
        expect(summarizeMtdadaDrawing("tldraw", {
            store: { "page:1": { typeName: "page" }, "shape:1": { typeName: "shape" } },
        })).toEqual({ shapeCount: 1, pageCount: 1 });
    });
});
