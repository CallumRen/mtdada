import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { bringMtdadaNodeToFront, sortMtdadaNodesByStackOrder } from "../src/lib/mtdada/mtdada-node-stack-order";
import { moduleGroupSource } from "./helpers/module-group-source";

const projectSource = moduleGroupSource("pages/mtdada/project.tsx");
const worldLayersSource = readFileSync(resolve(import.meta.dir, "../src/pages/mtdada/mtdada-project-world-layers.tsx"), "utf8");
const selectionControllerSource = readFileSync(resolve(import.meta.dir, "../src/pages/mtdada/use-mtdada-selection-controller.ts"), "utf8");

describe("mtdada node stack order", () => {
    test("moves the interacted node to the paint-order end", () => {
        expect(bringMtdadaNodeToFront(["a", "b"], "a")).toEqual(["b", "a"]);
        expect(bringMtdadaNodeToFront(["a", "b"], "c")).toEqual(["a", "b", "c"]);
        const alreadyFront = ["a", "b"];
        expect(bringMtdadaNodeToFront(alreadyFront, "b")).toBe(alreadyFront);
    });

    test("keeps untouched nodes stable while the latest node remains on top after deselection", () => {
        const nodes = [{ id: "a" }, { id: "b" }, { id: "c" }];
        expect(sortMtdadaNodesByStackOrder(nodes, ["b", "a"])).toEqual([{ id: "c" }, { id: "b" }, { id: "a" }]);
    });

    test("keeps stack state separate from transient mtdada selection", () => {
        expect(projectSource).toContain("const [nodeStackOrder, setNodeStackOrder]");
        expect(projectSource).toContain("bringNodeToFront(node.id)");
        expect(projectSource).toContain("onNodeBringToFront: handleNodeBringToFront");
        expect(projectSource).toContain("const handleNodeBringToFront = useCallback");
        expect(selectionControllerSource).toContain("onNodeBringToFront?.(nodeId)");
        expect(selectionControllerSource).toContain("so dragging also survives deselection");
        expect(projectSource).toContain("onDeselect: handleMtdadaDeselect");
        expect(worldLayersSource).toContain("sortMtdadaNodesByStackOrder");
        expect(worldLayersSource).toContain("props.nodeStackOrder");
    });
});
