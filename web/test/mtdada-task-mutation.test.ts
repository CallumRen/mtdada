import { describe, expect, test } from "bun:test";

import { fenceRejectedTaskTimestampMutation, repairLegacyTaskIdFence } from "@/lib/mtdada/mtdada-task-mutation";
import type { MtdadaOperationsRequest } from "@/services/api/user-data";
import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";

const oldTime = "2026-04-01T00:00:00.123456789Z";
const newTime = "2026-04-01T08:00:01.123456789+08:00";

function mtdada(taskUpdatedAt: unknown = oldTime, taskId: unknown = "task-1"): MtdadaProject {
    return {
        id: "mtdada",
        title: "Mtdada",
        createdAt: "",
        updatedAt: "",
        nodes: [{ id: "video", type: "video", metadata: { taskId, taskUpdatedAt } }],
        connections: [],
        chatSessions: [],
        activeChatId: null,
        backgroundMode: "dots",
        showImageInfo: false,
        viewport: { x: 0, y: 0, k: 1 },
        previsScenes: [],
    } as unknown as MtdadaProject;
}

function request(patch: Record<string, unknown> = { "metadata.taskUpdatedAt": newTime }, before: Record<string, unknown> = { "metadata.taskUpdatedAt": oldTime }): MtdadaOperationsRequest {
    return { mutationId: "original-id", baseRevision: 4, operations: [{ type: "patch_node", id: "video", patch, before }] };
}

describe("fenceRejectedTaskTimestampMutation", () => {
    test("adds only a same-task fence to original JSON wire without mutating inputs", () => {
        const original = JSON.parse(JSON.stringify(request())) as MtdadaOperationsRequest;
        const baseline = mtdada();
        const prepared = mtdada(newTime);
        const saved = structuredClone({ original, baseline, prepared });
        const result = fenceRejectedTaskTimestampMutation(original, baseline, prepared);
        expect(result).toEqual({ ...original, operations: [{ ...original.operations[0], before: { "metadata.taskUpdatedAt": oldTime, "metadata.taskId": "task-1" } }] });
        expect({ original, baseline, prepared }).toEqual(saved);
        expect(result?.mutationId).toBe("original-id");
        expect(result?.operations[0]?.type === "patch_node" && result.operations[0].patch).toBe(original.operations[0]?.type === "patch_node" && original.operations[0].patch);
    });

    test("preserves mixed business patches and their original conflict baselines", () => {
        const original = request({ "metadata.taskUpdatedAt": newTime, "metadata.prompt": "new" }, { "metadata.taskUpdatedAt": oldTime, "metadata.prompt": "wire-old" });
        original.operations.unshift({ type: "set_field", field: "title", value: "new title", beforeValue: "wire title" });
        original.operations.push({ type: "patch_node", id: "other", patch: { x: 7 }, before: { x: 3 } });
        const result = fenceRejectedTaskTimestampMutation(original, mtdada(), mtdada(newTime));
        expect(result?.operations).toHaveLength(3);
        expect(result?.operations[0]).toBe(original.operations[0]);
        expect(result?.operations[2]).toBe(original.operations[2]);
        expect(result?.operations[1]).toEqual({ ...original.operations[1], before: { "metadata.taskUpdatedAt": oldTime, "metadata.prompt": "wire-old", "metadata.taskId": "task-1" } });
    });

    test("rejects any explicit taskId patch even when its value is unchanged", () => {
        expect(fenceRejectedTaskTimestampMutation(request({ "metadata.taskUpdatedAt": newTime, "metadata.taskId": "task-1" }), mtdada(), mtdada(newTime))).toBeUndefined();
        const original = request();
        original.operations.push({ type: "patch_node", id: "video", patch: { "metadata.taskId": "task-1" }, before: { "metadata.taskId": "task-1" } });
        expect(fenceRejectedTaskTimestampMutation(original, mtdada(), mtdada(newTime))).toBeUndefined();
    });

    test("does not repeat an existing fence or replace a wrong existing fence", () => {
        for (const taskId of ["task-1", "task-2", null, ""]) {
            expect(fenceRejectedTaskTimestampMutation(request(undefined, { "metadata.taskUpdatedAt": oldTime, "metadata.taskId": taskId }), mtdada(), mtdada(newTime))).toBeUndefined();
        }
        const fenced = fenceRejectedTaskTimestampMutation(request(), mtdada(), mtdada(newTime))!;
        expect(fenceRejectedTaskTimestampMutation(fenced, mtdada(), mtdada(newTime))).toBeUndefined();
    });

    test.each(["", null, undefined, 123, "not-a-date", "2026-04-01", "2026-04-01T00:00:00", "2026-02-30T00:00:00Z", "2026-04-01T24:00:00Z", "2026-04-01T00:60:00Z", "2026-04-01T00:00:00+24:00", "2026-04-01T00:00:00Z "])(
        "rejects invalid patch or baseline timestamp %p",
        (value) => {
            expect(fenceRejectedTaskTimestampMutation(request({ "metadata.taskUpdatedAt": value }), mtdada(), mtdada(value))).toBeUndefined();
            if (value !== null) expect(fenceRejectedTaskTimestampMutation(request(undefined, { "metadata.taskUpdatedAt": value }), mtdada(value), mtdada(newTime))).toBeUndefined();
        },
    );

    test("fences first observed timestamp only when null wire baseline matches an absent or null original", () => {
        const original = request(undefined, { "metadata.taskUpdatedAt": null });
        const absent = mtdada();
        delete absent.nodes[0]!.metadata!.taskUpdatedAt;
        const explicitUndefined = mtdada();
        explicitUndefined.nodes[0]!.metadata!.taskUpdatedAt = undefined;
        for (const baseline of [absent, explicitUndefined, mtdada(null)]) {
            const saved = structuredClone({ original, baseline });
            expect(fenceRejectedTaskTimestampMutation(original, baseline, mtdada(newTime))).toEqual({
                ...original,
                operations: [{ ...original.operations[0], before: { "metadata.taskUpdatedAt": null, "metadata.taskId": "task-1" } }],
            });
            expect({ original, baseline }).toEqual(saved);
        }
        for (const baseline of [mtdada(), mtdada(""), mtdada("not-a-date"), mtdada(123)]) {
            expect(fenceRejectedTaskTimestampMutation(original, baseline, mtdada(newTime))).toBeUndefined();
        }
        expect(fenceRejectedTaskTimestampMutation(request(), absent, mtdada(newTime))).toBeUndefined();
        expect(fenceRejectedTaskTimestampMutation(request({ "metadata.taskUpdatedAt": null }, { "metadata.taskUpdatedAt": null }), absent, mtdada(null))).toBeUndefined();
        expect(fenceRejectedTaskTimestampMutation(original, absent, mtdada(newTime, "task-2"))).toBeUndefined();
    });

    test("rejects missing snapshots/nodes, different mtdadaBoards and task identity changes", () => {
        expect(fenceRejectedTaskTimestampMutation(request())).toBeUndefined();
        expect(fenceRejectedTaskTimestampMutation(request(), mtdada())).toBeUndefined();
        expect(fenceRejectedTaskTimestampMutation(request(), undefined, mtdada(newTime))).toBeUndefined();
        for (const baseline of [mtdada(oldTime, ""), mtdada(oldTime, null), { ...mtdada(), nodes: [] }]) {
            expect(fenceRejectedTaskTimestampMutation(request(), baseline, mtdada(newTime))).toBeUndefined();
        }
        for (const prepared of [mtdada(newTime, "task-2"), mtdada(newTime, null), { ...mtdada(newTime), nodes: [] }, { ...mtdada(newTime), id: "other" }]) {
            expect(fenceRejectedTaskTimestampMutation(request(), mtdada(), prepared)).toBeUndefined();
        }
    });

    test("rejects missing before and raw wire/snapshot mismatches even for equal instants", () => {
        const missing = request();
        if (missing.operations[0]?.type === "patch_node") delete missing.operations[0].before;
        for (const original of [missing, request(undefined, {}), request(undefined, { "metadata.taskUpdatedAt": "2026-04-01T08:00:00.123456789+08:00" }), request({ "metadata.taskUpdatedAt": "2026-04-01T00:00:01.123456789Z" })]) {
            expect(fenceRejectedTaskTimestampMutation(original, mtdada(), mtdada(newTime))).toBeUndefined();
        }
    });

    test("rejects task switching, null/reset and metadata parent replacements", () => {
        for (const patch of [{ metadata: null }, { metadata: { taskId: "task-1", taskUpdatedAt: newTime } }, { "metadata.taskId": "task-2" }, { "metadata.taskId": null }, { "metadata.taskId": "" }]) {
            expect(fenceRejectedTaskTimestampMutation(request({ "metadata.taskUpdatedAt": newTime, ...patch }), mtdada(), mtdada(newTime))).toBeUndefined();
        }
        expect(fenceRejectedTaskTimestampMutation(request(undefined, { metadata: {}, "metadata.taskUpdatedAt": oldTime }), mtdada(), mtdada(newTime))).toBeUndefined();
    });

    test("rejects the whole batch when any timestamp op is unsafe, regardless of order", () => {
        const safe = request().operations[0]!;
        const unsafe = request({ "metadata.taskUpdatedAt": null }).operations[0]!;
        for (const operations of [
            [safe, unsafe],
            [unsafe, safe],
        ]) {
            expect(fenceRejectedTaskTimestampMutation({ ...request(), operations }, mtdada(), mtdada(newTime))).toBeUndefined();
        }
        expect(fenceRejectedTaskTimestampMutation({ ...request(), operations: [safe, { type: "patch_node", id: "video", patch: { "metadata.taskId": null }, before: { "metadata.taskId": "task-1" } }] }, mtdada(), mtdada(newTime))).toBeUndefined();
    });

    test("returns undefined if no timestamp operation changes", () => {
        expect(fenceRejectedTaskTimestampMutation({ ...request(), operations: [] }, mtdada(), mtdada(newTime))).toBeUndefined();
        expect(fenceRejectedTaskTimestampMutation(request({ "metadata.prompt": "new" }, { "metadata.prompt": "old" }), mtdada(), mtdada(newTime))).toBeUndefined();
    });
});

describe("repairLegacyTaskIdFence", () => {
    const bind = (before: Record<string, unknown> = { "metadata.taskId": "task-new", "metadata.taskUpdatedAt": null, "metadata.status": "idle" }) =>
        request({ "metadata.taskId": "task-new", "metadata.taskUpdatedAt": newTime, "metadata.status": "loading" }, before);

    test("restores the original taskId baseline when v1.6.8.5 wrote the new id into before", () => {
        const original = bind();
        const saved = structuredClone(original);
        const result = repairLegacyTaskIdFence(original, mtdada(null, null), mtdada(newTime, "task-new"));
        expect(result?.operations[0]).toEqual({ ...original.operations[0], before: { "metadata.taskId": null, "metadata.taskUpdatedAt": null, "metadata.status": "idle" } });
        expect(original).toEqual(saved);
        expect(repairLegacyTaskIdFence(result!, mtdada(null, null), mtdada(newTime, "task-new"))).toBeUndefined();
        expect(repairLegacyTaskIdFence(original, mtdada(null, "task-old"), mtdada(newTime, "task-new"))?.operations[0]).toMatchObject({ before: { "metadata.taskId": "task-old" } });
        const absent = mtdada(null, null);
        delete absent.nodes[0]!.metadata!.taskId;
        expect(repairLegacyTaskIdFence(original, absent, mtdada(newTime, "task-new"))?.operations[0]).toMatchObject({ before: { "metadata.taskId": null } });
    });

    test("never guesses without matching snapshots and leaves valid requests alone", () => {
        expect(repairLegacyTaskIdFence(bind())).toBeUndefined();
        expect(repairLegacyTaskIdFence(bind(), { ...mtdada(null, null), nodes: [] }, mtdada(newTime, "task-new"))).toBeUndefined();
        expect(repairLegacyTaskIdFence(bind(), mtdada(null, null), mtdada(newTime, "task-other"))).toBeUndefined();
        expect(repairLegacyTaskIdFence(bind(), mtdada(null, "task-new"), mtdada(newTime, "task-new"))).toBeUndefined();
        expect(repairLegacyTaskIdFence(bind({ "metadata.taskId": null }), mtdada(null, null), mtdada(newTime, "task-new"))).toBeUndefined();
        expect(repairLegacyTaskIdFence(request(), mtdada(), mtdada(newTime))).toBeUndefined();
    });
});
