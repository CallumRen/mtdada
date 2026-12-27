import { describe, expect, test } from "bun:test";

import { resolveMtdadaEmptyStateKind } from "../src/lib/mtdada/mtdada-starter";

describe("mtdada starter", () => {
    test("offers the guided entry for a new short-drama mtdada", () => {
        expect(resolveMtdadaEmptyStateKind({ nodeCount: 0, shortDramaEnabled: true, isProjectLinked: false })).toBe("guided");
    });

    test("persists the freeform choice while the mtdada remains empty", () => {
        expect(resolveMtdadaEmptyStateKind({ nodeCount: 0, shortDramaEnabled: true, isProjectLinked: false, starterMode: "freeform" })).toBe("freeform");
    });

    test("keeps linked projects on their project-specific empty state", () => {
        expect(resolveMtdadaEmptyStateKind({ nodeCount: 0, shortDramaEnabled: true, isProjectLinked: true, starterMode: "freeform" })).toBe("linked");
    });

    test("hides every starter after the first node is created", () => {
        expect(resolveMtdadaEmptyStateKind({ nodeCount: 1, shortDramaEnabled: true, isProjectLinked: false, starterMode: "freeform" })).toBe("none");
    });
});
