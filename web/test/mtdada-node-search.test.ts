import { describe, expect, test } from "bun:test";

import { mtdadaNodeMaterialSummary, mtdadaNodeSearchContext, mtdadaNodeSearchTimes, mtdadaNodeSearchType, searchMtdadaNodes } from "@/lib/mtdada/mtdada-node-search";
import { normalizeMtdadaNodeTimestamps, stampMtdadaNodeChanges, updateMtdadaNodes } from "@/lib/mtdada/mtdada-node-timestamps";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

function node(id: string, patch: Partial<MtdadaNodeData> = {}): MtdadaNodeData {
    return {
        id,
        type: MtdadaNodeType.Image,
        title: id,
        position: { x: 0, y: 0 },
        width: 320,
        height: 180,
        metadata: {},
        ...patch,
    };
}

describe("mtdada node timestamps", () => {
    test("legacy nodes receive the project timestamp baseline", () => {
        const normalized = normalizeMtdadaNodeTimestamps([node("legacy")], {
            createdAt: "2026-08-01T01:00:00.000Z",
            updatedAt: "2026-08-20T02:00:00.000Z",
        });
        expect(normalized[0]?.createdAt).toBe("2026-08-01T01:00:00.000Z");
        expect(normalized[0]?.updatedAt).toBe("2026-08-20T02:00:00.000Z");
    });

    test("new nodes and meaningful edits receive timestamps without touching unchanged nodes", () => {
        const created = stampMtdadaNodeChanges([], [node("new")], "2026-08-28T01:00:00.000Z");
        expect(created[0]).toMatchObject({ createdAt: "2026-08-28T01:00:00.000Z", updatedAt: "2026-08-28T01:00:00.000Z" });

        const unchanged = created[0]!;
        const edited = { ...unchanged, title: "新标题" };
        const updated = stampMtdadaNodeChanges(created, [edited], "2026-08-28T02:00:00.000Z");
        expect(updated[0]?.createdAt).toBe("2026-08-28T01:00:00.000Z");
        expect(updated[0]?.updatedAt).toBe("2026-08-28T02:00:00.000Z");
    });

    test("media hydration does not pretend to be a user edit", () => {
        const previous = node("image", {
            createdAt: "2026-08-28T01:00:00.000Z",
            updatedAt: "2026-08-28T01:00:00.000Z",
            metadata: { storageKey: "resource:1", content: "resource:1" },
        });
        const hydrated = { ...previous, metadata: { ...previous.metadata, content: "blob:preview", naturalWidth: 1920, naturalHeight: 1080 } };
        const updated = stampMtdadaNodeChanges([previous], [hydrated], "2026-08-28T02:00:00.000Z");
        expect(updated[0]?.updatedAt).toBe("2026-08-28T01:00:00.000Z");
    });

    test("batches media metadata updates while preserving untouched node references", () => {
        const first = node("first");
        const second = node("second");
        const nodes = [first, second];
        const next = updateMtdadaNodes(
            nodes,
            new Map([
                ["first", (current) => ({ ...current, metadata: { ...current.metadata, naturalWidth: 1920 } })],
                ["second", (current) => ({ ...current, metadata: { ...current.metadata, naturalHeight: 1080 } })],
            ]),
            "2026-08-28T03:00:00.000Z",
        );
        expect(next).not.toBe(nodes);
        expect(next[0]).not.toBe(first);
        expect(next[1]).not.toBe(second);
        expect(next[0].metadata?.naturalWidth).toBe(1920);
        expect(next[1].metadata?.naturalHeight).toBe(1080);
    });
});

describe("mtdada node search", () => {
    test("defaults to recently edited order and searches model or tags", () => {
        const older = node("older", { updatedAt: "2026-08-20T01:00:00.000Z", metadata: { model: "wan-video", assetTags: ["夜景"] } });
        const newer = node("newer", { updatedAt: "2026-08-28T01:00:00.000Z", metadata: { model: "seedance" } });
        expect(searchMtdadaNodes([older, newer], "").map((item) => item.id)).toEqual(["newer", "older"]);
        expect(searchMtdadaNodes([older, newer], "夜景").map((item) => item.id)).toEqual(["older"]);
        expect(searchMtdadaNodes([older, newer], "seedance").map((item) => item.id)).toEqual(["newer"]);
    });

    test("summaries expose useful media metadata without leaking data URLs into context", () => {
        const image = node("image", {
            createdAt: "2026-08-28T01:00:00.000Z",
            updatedAt: "2026-08-28T02:00:00.000Z",
            metadata: { content: "data:image/png;base64,AAAA", naturalWidth: 1920, naturalHeight: 1080, bytes: 2 * 1024 * 1024, model: "image-model" },
        });
        expect(mtdadaNodeMaterialSummary(image)).toContain("1920×1080");
        expect(mtdadaNodeSearchContext(image)).toBe("图片节点");
        expect(mtdadaNodeSearchTimes(image)).toMatchObject({ createdAt: image.createdAt, updatedAt: image.updatedAt });
    });

    test("search results expose distinct media types", () => {
        expect(mtdadaNodeSearchType(node("image", { type: MtdadaNodeType.Image }))).toEqual({ kind: "image", label: "图片" });
        expect(mtdadaNodeSearchType(node("video", { type: MtdadaNodeType.Video }))).toEqual({ kind: "video", label: "视频" });
        expect(mtdadaNodeSearchType(node("audio", { type: MtdadaNodeType.Audio }))).toEqual({ kind: "audio", label: "音频" });
        expect(mtdadaNodeSearchType(node("text", { type: MtdadaNodeType.Text }))).toEqual({ kind: "text", label: "文本" });
    });
});
