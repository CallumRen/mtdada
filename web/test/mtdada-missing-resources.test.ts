import { describe, expect, test } from "bun:test";

import { mtdadaResourceIds, clearMissingMtdadaResources } from "@/services/mtdada-missing-resources";

describe("mtdada missing resource overwrite", () => {
    test("collects nested resource locators without treating prompt text as media", () => {
        const value = {
            nodes: [{ id: "node-1", metadata: { storageKey: "resource:gone", prompt: "resource:keep-as-text", videoPreview: { url: "/api/resources/poster/file" } } }],
        };
        expect(mtdadaResourceIds(value)).toEqual(new Set(["gone", "poster"]));
    });

    test("removes only invalid media fields and asset binding while keeping node content", () => {
        const value = {
            id: "mtdada",
            nodes: [{ id: "node-1", type: "image", metadata: { assetId: "asset-1", storageKey: "resource:gone", content: "/api/resources/gone/file", prompt: "keep this prompt", status: "success" } }],
            timeline: { clips: [{ id: "clip", directMedia: { kind: "image", assetId: "asset-1", storageKey: "resource:gone", url: "/api/resources/gone/file" } }] },
        };
        const repaired = clearMissingMtdadaResources(value, new Set(["gone"]));
        expect(repaired).toEqual({
            id: "mtdada",
            nodes: [{ id: "node-1", type: "image", metadata: { prompt: "keep this prompt", status: "idle" } }],
            timeline: { clips: [{ id: "clip", directMedia: { kind: "image" } }] },
        });
    });

    test("server reported locator fields are also cleared during the fallback", () => {
        const value = { nodes: [{ id: "node-1", metadata: { assetId: "asset-1", futureLocator: "resource:gone", prompt: "keep" } }] };
        expect(clearMissingMtdadaResources(value, new Set(["gone"]), "", true)).toEqual({
            nodes: [{ id: "node-1", metadata: { assetId: "asset-1", prompt: "keep" } }],
        });
    });
});
