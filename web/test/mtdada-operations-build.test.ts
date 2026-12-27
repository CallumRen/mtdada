import { describe, expect, test } from "bun:test";

import { mtdadaContentHash, sameMtdadaContent } from "@/lib/mtdada/mtdada-content";
import { resourceIdFromStorageKey } from "@/services/api/resources";
import { buildMtdadaOperations, prepareJournalRequestForReplay, repairPendingMtdadaMutationRequest } from "@/services/user-data-sync";
import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";

function mtdada(patch: Partial<MtdadaProject> = {}): MtdadaProject {
    return {
        id: "mtdada",
        title: "自由画布 1",
        createdAt: "",
        updatedAt: "",
        nodes: [],
        connections: [],
        chatSessions: [],
        activeChatId: null,
        backgroundMode: "dots" as MtdadaProject["backgroundMode"],
        showImageInfo: false,
        viewport: { x: 0, y: 0, k: 1 },
        previsScenes: [],
        ...patch,
    };
}

describe("画布 operations 生成", () => {
    test("生成任务时间戳更新携带taskId身份前置条件", () => {
        const before = mtdada({ nodes: [{ id: "video", type: "video", metadata: { taskId: "task-1", taskUpdatedAt: "2026-04-01T00:00:00Z" } }] as MtdadaProject["nodes"] });
        const after = mtdada({ nodes: [{ id: "video", type: "video", metadata: { taskId: "task-1", taskUpdatedAt: "2026-04-01T00:00:01Z" } }] as MtdadaProject["nodes"] });
        expect(buildMtdadaOperations(before, after)).toEqual([
            {
                type: "patch_node",
                id: "video",
                patch: { "metadata.taskUpdatedAt": "2026-04-01T00:00:01Z" },
                before: { "metadata.taskUpdatedAt": "2026-04-01T00:00:00Z", "metadata.taskId": "task-1" },
            },
        ]);
    });

    test("任务换绑和首次绑定保留真实旧任务基线", () => {
        const taskNode = (taskId: string | undefined, taskUpdatedAt: string | undefined) => ({ id: "video", type: "video", metadata: { taskId, taskUpdatedAt } }) as MtdadaProject["nodes"][number];
        for (const [previousId, nextId] of [
            ["task-a", "task-b"],
            [undefined, "task-b"],
            ["task-a", undefined],
        ] as const) {
            const before = mtdada({ nodes: [taskNode(previousId, "2026-04-01T00:00:00Z")] });
            const after = mtdada({ nodes: [taskNode(nextId, nextId ? "2026-04-01T00:00:01Z" : undefined)] });
            const [operation] = buildMtdadaOperations(before, after);
            expect(operation?.type).toBe("patch_node");
            if (operation?.type !== "patch_node") throw new Error("missing patch");
            expect(operation.before?.["metadata.taskId"]).toBe(previousId ?? null);
        }
    });

    test("同任务清空更新时间不新增人工任务fence", () => {
        const before = mtdada({ nodes: [{ id: "video", type: "video", metadata: { taskId: "task-a", taskUpdatedAt: "2026-04-01T00:00:00Z" } }] as MtdadaProject["nodes"] });
        const after = mtdada({ nodes: [{ ...before.nodes[0]!, metadata: { taskId: "task-a" } }] });
        expect(buildMtdadaOperations(before, after)).toEqual([{ type: "patch_node", id: "video", patch: { "metadata.taskUpdatedAt": null }, before: { "metadata.taskUpdatedAt": "2026-04-01T00:00:00Z" } }]);
    });

    test("没有taskId的普通metadata更新不增加任务前置条件", () => {
        const before = mtdada({ nodes: [{ id: "video", type: "video", metadata: { prompt: "old" } }] as MtdadaProject["nodes"] });
        const after = mtdada({ nodes: [{ id: "video", type: "video", metadata: { prompt: "new" } }] as MtdadaProject["nodes"] });
        expect(buildMtdadaOperations(before, after)).toEqual([{ type: "patch_node", id: "video", patch: { "metadata.prompt": "new" }, before: { "metadata.prompt": "old" } }]);
    });

    test("节点可选字段的 undefined 在 JSON 请求中保留为 null 基线和删除值", () => {
        const node = { id: "node", metadata: { title: undefined } } as unknown as MtdadaProject["nodes"][number];
        const changed = { ...node, metadata: { title: "新标题" } };
        const added = JSON.parse(JSON.stringify(buildMtdadaOperations(mtdada({ nodes: [node] }), mtdada({ nodes: [changed] }))));
        expect(added).toEqual([{ type: "patch_node", id: "node", patch: { "metadata.title": "新标题" }, before: { "metadata.title": null } }]);
        const removed = JSON.parse(JSON.stringify(buildMtdadaOperations(mtdada({ nodes: [changed] }), mtdada({ nodes: [node] }))));
        expect(removed).toEqual([{ type: "patch_node", id: "node", patch: { "metadata.title": null }, before: { "metadata.title": "新标题" } }]);
        expect(buildMtdadaOperations(mtdada({ nodes: [node] }), mtdada({ nodes: [{ ...node, metadata: {} }] }))).toEqual([]);
    });

    test("旧 journal 的空节点补丁从原快照恢复，保留 mutationId 和有效请求", () => {
        const before = mtdada({ nodes: [{ id: "node", metadata: {} }] as MtdadaProject["nodes"] });
        const after = mtdada({ nodes: [{ id: "node", metadata: { title: "新标题" } }] as MtdadaProject["nodes"] });
        const broken = { mutationId: "node-mutation", operations: [{ type: "patch_node", id: "node", patch: { "metadata.title": "新标题" }, before: {} }] } as Parameters<typeof repairPendingMtdadaMutationRequest>[0];
        const repaired = repairPendingMtdadaMutationRequest(broken, before, after);
        expect(repaired.mutationId).toBe("node-mutation");
        expect(repaired.operations).toEqual(buildMtdadaOperations(before, after));
        expect(repairPendingMtdadaMutationRequest(repaired, before, after)).toBe(repaired);
        expect(repairPendingMtdadaMutationRequest(broken)).toBe(broken);

        const deletion = { mutationId: "delete-field", operations: [{ type: "patch_node", id: "node", patch: {}, before: { "metadata.title": "新标题" } }] } as Parameters<typeof repairPendingMtdadaMutationRequest>[0];
        expect(repairPendingMtdadaMutationRequest(deletion, after, before).operations).toEqual(buildMtdadaOperations(after, before));
        const noop = { ...broken, mutationId: "noop", operations: [{ ...broken.operations[0], patch: {} }] } as Parameters<typeof repairPendingMtdadaMutationRequest>[0];
        expect(repairPendingMtdadaMutationRequest(noop, before, before).operations).toEqual([]);
    });
    test("新画布只发 create_mtdada，不追加会与创建字段冲突的 set_field", () => {
        const operations = buildMtdadaOperations(undefined, mtdada());
        expect(operations[0]?.type).toBe("create_mtdada");
        expect(operations.some((operation) => operation.type === "set_field")).toBe(false);
    });

    test("已有画布改标题时带上 beforeValue", () => {
        const operations = buildMtdadaOperations(mtdada({ title: "旧" }), mtdada({ title: "新" }));
        expect(operations).toEqual([{ type: "set_field", field: "title", value: "新", beforeValue: "旧" }]);
    });

    test("修复旧 journal：移除新画布中重复的 set_field，保留 mutationId", () => {
        const legacy = JSON.parse(
            JSON.stringify({
                mutationId: "m-1",
                operations: [
                    { type: "create_mtdada", id: "mtdada", patch: { title: "自由画布 1" } },
                    { type: "set_field", field: "title", value: "自由画布 1", beforeValue: undefined },
                ],
            }),
        );
        const repaired = repairPendingMtdadaMutationRequest(legacy, undefined, mtdada());
        expect(repaired.mutationId).toBe("m-1");
        expect(repaired.operations).toEqual([{ type: "create_mtdada", id: "mtdada", patch: { title: "自由画布 1" } }]);
    });

    test("修复旧 journal：移除空 projectId 到缺省值的语义 no-op", () => {
        const legacy = {
            mutationId: "m-3",
            operations: [
                { type: "create_node", node: { id: "node-1" } },
                { type: "set_field", field: "projectId", value: null, beforeValue: "" },
            ],
        } as never;
        const repaired = repairPendingMtdadaMutationRequest(legacy, mtdada({ projectId: "" }), mtdada({ projectId: undefined }));
        expect(repaired.mutationId).toBe("m-3");
        expect(repaired.operations).toEqual([{ type: "create_node", node: { id: "node-1" } }]);
    });
    test("修复旧 journal：缺失的可选字段基线编码为 null", () => {
        const legacy = JSON.parse(JSON.stringify({ mutationId: "m-2", operations: [{ type: "set_field", field: "timeline", value: { tracks: [] }, beforeValue: undefined }] }));
        const repaired = repairPendingMtdadaMutationRequest(legacy, mtdada(), mtdada());
        expect(repaired.operations).toEqual([{ type: "set_field", field: "timeline", value: { tracks: [] }, beforeValue: null }]);
    });

    test("服务端缺省可选字段 (undefined) 与本地归一化值 (null / 空数组) 不产生空转 set_field 或哈希不一致", async () => {
        const remote = mtdada({
            projectId: "",
            activeChatId: undefined,
            starterMode: undefined,
            chatSessions: undefined as unknown as MtdadaProject["chatSessions"],
            previsScenes: undefined,
            timeline: undefined,
        });
        const local = mtdada({
            projectId: undefined,
            activeChatId: null,
            starterMode: undefined,
            chatSessions: [],
            previsScenes: [],
            timeline: undefined,
        });
        expect(buildMtdadaOperations(remote, local)).toEqual([]);
        expect(sameMtdadaContent(remote, local)).toBe(true);
        expect(await mtdadaContentHash(remote)).toBe(await mtdadaContentHash(local));

        const nonEmptyChat = mtdada({
            ...local,
            chatSessions: [{ id: "chat-1", title: "对话 1", createdAt: "2026-04-01T00:00:00Z", updatedAt: "2026-04-01T00:00:00Z", messages: [] }],
        });
        expect(sameMtdadaContent(remote, nonEmptyChat)).toBe(false);
        expect(await mtdadaContentHash(remote)).not.toBe(await mtdadaContentHash(nonEmptyChat));
        expect(buildMtdadaOperations(remote, nonEmptyChat)).toEqual([
            {
                type: "set_field",
                field: "chatSessions",
                value: nonEmptyChat.chatSessions,
                beforeValue: null,
            },
        ]);

        // 已持久化在 journal 中且服务端可能已接受并写入 receipt 的请求，在未知网络结果下首次重放时不得改写原 operations 摘要或 mutationId
        const committedMixedJournal = {
            mutationId: "m-committed-replay",
            operations: [
                { type: "set_field", field: "title", value: "新标题", beforeValue: "自由画布 1" },
                { type: "set_field", field: "projectId", value: null, beforeValue: "" },
                { type: "set_field", field: "activeChatId", value: null, beforeValue: null },
            ],
        } as Parameters<typeof repairPendingMtdadaMutationRequest>[0];
        expect(prepareJournalRequestForReplay(committedMixedJournal, remote, local)).toBe(committedMixedJournal);
        expect(repairPendingMtdadaMutationRequest(committedMixedJournal, remote, local).operations).toEqual([
            { type: "set_field", field: "title", value: "新标题", beforeValue: "自由画布 1" },
            { type: "set_field", field: "activeChatId", value: null, beforeValue: null },
        ]);

        // R4-1 反例 1：create_mtdada.patch.title="自由画布 1" 后跟同值 set_field(title="自由画布 1")，服务端 operations.go:528 接受该请求，首次重放必须保留原请求
        const createWithSameTitleSetField = JSON.parse(
            JSON.stringify({
                mutationId: "m-create-same-title",
                operations: [
                    { type: "create_mtdada", id: "mtdada", patch: { title: "自由画布 1" } },
                    { type: "set_field", field: "title", value: "自由画布 1", beforeValue: null },
                ],
            }),
        );
        expect(prepareJournalRequestForReplay(createWithSameTitleSetField, undefined, mtdada())).toBe(createWithSameTitleSetField);

        // R4-1 反例 2：省略 beforeValue 的可选字段 set_field(timeline)，服务端 operations.go:508 按 null 基线兼容接受，首次重放必须保留原请求
        const optionalTimelineOmittedBefore = JSON.parse(
            JSON.stringify({
                mutationId: "m-optional-timeline",
                operations: [
                    { type: "set_field", field: "title", value: "新标题", beforeValue: "自由画布 1" },
                    { type: "set_field", field: "timeline", value: { tracks: [] }, beforeValue: undefined },
                ],
            }),
        );
        expect(prepareJournalRequestForReplay(optionalTimelineOmittedBefore, remote, local)).toBe(optionalTimelineOmittedBefore);

        // R5-1 反例：create_mtdada(title="A") 后按顺序执行 set_field(title: A->B) 与 set_field(title: B->C)，服务端按序推进状态并接受，首次重放必须保留原请求
        const createWithSequentialTitleUpdates = {
            mutationId: "m-create-seq-titles",
            operations: [
                { type: "create_mtdada", id: "mtdada", patch: { title: "A" } },
                { type: "set_field", field: "title", value: "B", beforeValue: "A" },
                { type: "set_field", field: "title", value: "C", beforeValue: "B" },
            ],
        } as Parameters<typeof repairPendingMtdadaMutationRequest>[0];
        expect(prepareJournalRequestForReplay(createWithSequentialTitleUpdates, undefined, mtdada({ title: "C" }))).toBe(createWithSequentialTitleUpdates);

        // 反之：非可选字段 (title) 缺失 beforeValue 或空 patch_node 在服务端必然 400 拒绝（无 receipt），首次准备时即执行修复
        const nonOptionalMissingBefore = JSON.parse(
            JSON.stringify({
                mutationId: "m-non-optional-missing",
                operations: [{ type: "set_field", field: "title", value: "新标题", beforeValue: undefined }],
            }),
        );
        expect(prepareJournalRequestForReplay(nonOptionalMissingBefore, mtdada({ title: "旧标题" }), mtdada({ title: "新标题" })).operations).toEqual([{ type: "set_field", field: "title", value: "新标题", beforeValue: "旧标题" }]);
    });
    test("resourceIdFromStorageKey 同时兼容标准 resource:<id> 前缀与前端防御性 32 位 hex 裸资源 ID", () => {
        const hexId = "770755fe738dbd8b7cfb467c7350c1ad";
        expect(resourceIdFromStorageKey(`resource:${hexId}`)).toBe(hexId);
        expect(resourceIdFromStorageKey(hexId)).toBe(hexId);
        expect(resourceIdFromStorageKey(hexId.toUpperCase())).toBe(hexId);
        expect(resourceIdFromStorageKey("image:local-draft-1")).toBe("");
        expect(resourceIdFromStorageKey("")).toBe("");
    });
});
