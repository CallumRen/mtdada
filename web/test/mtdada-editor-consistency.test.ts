import { describe, expect, test } from "bun:test";
import { createMtdadaStateWriter } from "@/lib/mtdada/mtdada-editor-state";
import { commitMtdadaGenerationResult } from "@/lib/mtdada/mtdada-generation-result";
import { selectMtdadaVisibleNodes } from "@/lib/mtdada/mtdada-node-visibility";
import { buildMtdadaSpatialIndex, mtdadaNodeBounds } from "@/lib/mtdada/mtdada-spatial-index";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";
import { isInterruptedMtdadaPreparation, markMtdadaTaskRecoveryUnconfirmed, resetGenerationTaskMetadata } from "@/lib/mtdada/mtdada-task-state";

const image = (id: string, x = 0): MtdadaNodeData => ({ id, type: MtdadaNodeType.Image, title: id, position: { x, y: 0 }, width: 20, height: 20, metadata: { taskId: `task-${id}`, status: "loading" } });

describe("mtdada synchronous editor state", () => {
    test("commands see previous commands without waiting for React, and execute once", () => {
        const ref = { current: [] as string[] };
        const snapshots: string[][] = [];
        const write = createMtdadaStateWriter(ref, (value) => snapshots.push(value));
        let calls = 0;
        write((current) => { calls++; return [...current, "first"]; });
        write((current) => { calls++; return [...current, "second"]; });
        expect(calls).toBe(2);
        expect(ref.current).toEqual(["first", "second"]);
        expect(snapshots).toEqual([["first"], ["first", "second"]]);
    });

    test("explicit ref writes must still publish to React", () => {
        const ref = { current: [] as string[] };
        const snapshots: string[][] = [];
        const write = createMtdadaStateWriter(ref, (value) => snapshots.push(value));
        ref.current = ["restored"];
        write(ref.current);
        expect(snapshots).toEqual([["restored"]]);
    });
});

describe("mtdada generation node commits", () => {
    test("only an unbound preparation is safe to unlock after task discovery", () => {
        const base = image("pending");
        const interrupted: MtdadaNodeData = { ...base, type: MtdadaNodeType.Video, metadata: { status: "loading", taskStage: "正在准备参考素材" } };
        expect(isInterruptedMtdadaPreparation(interrupted)).toBe(true);
        expect(isInterruptedMtdadaPreparation({ ...interrupted, metadata: { ...interrupted.metadata, taskId: "running-task" } })).toBe(false);
        expect(isInterruptedMtdadaPreparation({ ...interrupted, metadata: { status: "loading", taskStage: "submission_unknown" } })).toBe(false);
    });
    test("task lookup errors preserve unknown state and cannot undo success or a new binding", () => {
        const pending = image("a");
        expect(markMtdadaTaskRecoveryUnconfirmed(pending, "task-a", "network unavailable").metadata).toMatchObject({ status: "loading", taskId: "task-a", errorDetails: "network unavailable" });
        const unsubmitted: MtdadaNodeData = { ...pending, id: "unsubmitted", metadata: { status: "loading", taskStage: "正在准备参考素材", taskCreatedAt: "2026-01-01T00:00:00Z" } };
        const recovered = markMtdadaTaskRecoveryUnconfirmed(unsubmitted, undefined, "任务未提交");
        expect(recovered.metadata).toMatchObject({ status: "error", errorDetails: "任务未提交" });
        expect(recovered.metadata?.taskStage).toBeUndefined();
        expect(recovered.metadata?.taskCreatedAt).toBeUndefined();
        expect(markMtdadaTaskRecoveryUnconfirmed(pending, "old-task", "missing")).toBe(pending);
        const success: MtdadaNodeData = { ...pending, metadata: { ...pending.metadata, status: "success", storageKey: "resource:a" } };
        expect(markMtdadaTaskRecoveryUnconfirmed(success, "task-a", "missing")).toBe(success);
        expect(resetGenerationTaskMetadata({ ...success.metadata, taskStatus: "failed" }, "loading")).toMatchObject({ storageKey: "resource:a", status: "loading" });
        expect(resetGenerationTaskMetadata(success.metadata).taskId).toBeUndefined();
    });
    test("five concurrent results preserve two successes, three failures, and unrelated edits", async () => {
        const before = Array.from({ length: 5 }, (_, i) => image(String(i)));
        const ref = { current: [...before, image("new")] };
        const write = createMtdadaStateWriter(ref, () => {});
        await Promise.all(before.map(async (node, i) => {
            await Promise.resolve();
            const result: MtdadaNodeData = { ...node, metadata: { ...node.metadata, status: i < 2 ? "success" : "error", storageKey: i < 2 ? `resource:${i}` : undefined } };
            write((current) => commitMtdadaGenerationResult(current, node, result, `task-${i}`));
        }));
        expect(ref.current.filter((node) => node.metadata?.status === "success")).toHaveLength(2);
        expect(ref.current.filter((node) => node.metadata?.status === "error")).toHaveLength(3);
        expect(ref.current.at(-1)?.id).toBe("new");
    });

    test("keeps movement, manual resize, rename and other node deletion during materialization", () => {
        const before = image("a");
        const live = { ...before, title: "renamed", position: { x: 300, y: 400 }, width: 600 };
        const result: MtdadaNodeData = { ...before, width: 100, title: "generated", metadata: { ...before.metadata, status: "success", storageKey: "resource:a" } };
        const committed = commitMtdadaGenerationResult([live], before, result, "task-a");
        expect(committed).toHaveLength(1);
        expect(committed[0]).toMatchObject({ title: "renamed", position: live.position, width: 600, metadata: { storageKey: "resource:a" } });
    });

    test("does not resurrect deleted nodes or overwrite a reset/new task", () => {
        const before = image("a");
        expect(() => commitMtdadaGenerationResult([], before, before, "task-a")).toThrow();
        expect(() => commitMtdadaGenerationResult([{ ...before, metadata: { taskId: "new" } }], before, before, "task-a")).toThrow();
        expect(() => commitMtdadaGenerationResult([{ ...before, metadata: {} }], before, before, "task-a")).toThrow();
    });
});

describe("mtdada viewport selection", () => {
    test("hidden and overscan nodes cannot consume the viewport budget", () => {
        const nodes = [...Array.from({ length: 400 }, (_, i) => image(`hidden-${i}`)), ...Array.from({ length: 400 }, (_, i) => image(`buffer-${i}`, -100)), ...Array.from({ length: 1000 }, (_, i) => image(`visible-${i}`)), image("forced", 2000)];
        const index = buildMtdadaSpatialIndex(nodes.map((node) => ({ id: node.id, value: node.id, bounds: mtdadaNodeBounds(node) })));
        const nodeById = new Map(nodes.map((node) => [node.id, node]));
        const view = { left: 0, top: 0, right: 100, bottom: 100 };
        const retain = { ...view, left: -200, right: 200 };
        const selected = selectMtdadaVisibleNodes({ index, nodeById, view, enter: retain, retain, hiddenIds: new Set(nodes.filter((node) => node.id.startsWith("hidden")).map((node) => node.id)), retainedIds: new Set(), forcedIds: new Set(["forced"]), budget: 280 });
        expect(selected).toHaveLength(1001);
        expect(selected.filter((node) => node.id.startsWith("visible"))).toHaveLength(1000);
        expect(selected.at(-1)?.id).toBe("forced");
        expect(nodes).toHaveLength(1801);
    });
});
