import { afterEach, expect, mock, spyOn, test } from "bun:test";

import { buildNodeGenerationContext } from "@/components/mtdada/mtdada-node-generation";
import { createMtdadaStateWriter } from "@/lib/mtdada/mtdada-editor-state";
import { commitMtdadaGenerationResult } from "@/lib/mtdada/mtdada-generation-result";
import { mtdadaNodeToAsset } from "@/lib/mtdada/mtdada-node-asset";
import { writeMtdadaNodePrompt } from "@/lib/mtdada/mtdada-node-prompt";
import { createMtdadaNode } from "@/lib/mtdada/mtdada-project-domain";
import { executeImageGeneration } from "@/pages/mtdada/mtdada-image-generation-executor";
import { executeAudioGeneration, executeVideoGeneration } from "@/pages/mtdada/mtdada-media-generation-executors";
import * as generation from "@/services/api/generation-task";
import { defaultConfig } from "@/stores/use-config-store";
import { MtdadaNodeType, type MtdadaNodeData } from "@/types/mtdada";

afterEach(() => mock.restore());

const executors = { image: executeImageGeneration, video: executeVideoGeneration, audio: executeAudioGeneration };
const noop = () => {};

async function generate(mode: keyof typeof executors, source: MtdadaNodeData, prompt: string, live = source, count = 1) {
    const nodes = { current: [live] };
    const controller = new AbortController();
    const submittedTitles: string[] = [];
    spyOn(generation, "runBackendGenerationTask").mockImplementation(async (request) => {
        submittedTitles.push(String(request.metadata?.assetTitle));
        request.onTaskUpdate?.({ id: `task-${request.metadata?.nodeId}`, type: `mtdada_${mode}`, status: "succeeded", prompt: request.prompt, createdAt: "", updatedAt: "", attempts: 1 });
        return {};
    });
    await executors[mode]({
        projectId: "",
        nodeId: source.id,
        sourceNode: source,
        mtdadaNodes: nodes.current,
        mtdadaConnections: [],
        prompt,
        effectivePrompt: prompt,
        generationConfig: { ...defaultConfig, count: String(count) },
        generationContext: buildNodeGenerationContext(source.id, nodes.current, [], prompt, []),
        controller,
        editingTextNode: false,
        styleMetadata: {},
        skillMetadata: {},
        setNodes: createMtdadaStateWriter(nodes, noop),
        setConnections: noop,
        setSelectedNodeIds: noop,
        setSelectedConnectionId: noop,
        setDialogNodeId: noop,
        startGenerationRequest: () => controller,
        finishGenerationRequest: noop,
        bindGenerationTask: noop,
        applyGenerationTaskResult: async () => {},
        registerPendingNodeIds: noop,
        showError: (message) => {
            throw new Error(message);
        },
    });
    return { nodes: nodes.current, submittedTitles };
}

for (const mode of [MtdadaNodeType.Image, MtdadaNodeType.Video, MtdadaNodeType.Audio] as const) {
    const prompt = "从远景推进到车站月台";
    test(`${mode} 已命名的空节点经提示词编辑、生成、入库和重试后保留名称`, async () => {
        const source = writeMtdadaNodePrompt({ ...createMtdadaNode(mode, { x: 0, y: 0 }), title: "月台初遇" }, prompt);
        const {
            nodes: [result],
            submittedTitles,
        } = await generate(mode, source, prompt);
        expect(submittedTitles).toEqual(["月台初遇"]);
        expect(result).toMatchObject({ id: source.id, title: "月台初遇", metadata: { manualTitle: true } });
        const asset = mtdadaNodeToAsset({ ...result, metadata: { ...result.metadata, storageKey: "resource:sample" } }, { mtdadaId: "mtdada", source: "mtdada-generation" });
        expect(asset?.title).toBe("月台初遇");

        const retry = writeMtdadaNodePrompt({ ...result, metadata: { ...result.metadata, status: "error" } }, "切换到人物特写");
        expect((await generate(mode, retry, "切换到人物特写")).submittedTitles).toEqual(["月台初遇"]);
    });

    test(`${mode} 在准备参考素材时改名，以提交时的名称为准`, async () => {
        const source = writeMtdadaNodePrompt(createMtdadaNode(mode, { x: 0, y: 0 }), prompt);
        const renamed = { ...source, title: "站台背影", metadata: { ...source.metadata, manualTitle: true } };
        const { nodes, submittedTitles } = await generate(mode, source, prompt, renamed);
        expect(nodes[0]).toMatchObject({ title: renamed.title, metadata: { manualTitle: true } });
        expect(submittedTitles).toEqual([renamed.title]);
    });

    test(`${mode} 默认名的节点首次生成与重试分别采用各自的提示词`, async () => {
        const source = writeMtdadaNodePrompt(createMtdadaNode(mode, { x: 0, y: 0 }), prompt);
        const first = await generate(mode, source, prompt);
        expect(first.submittedTitles).toEqual([prompt]);
        const retry = writeMtdadaNodePrompt({ ...first.nodes[0], metadata: { ...first.nodes[0].metadata, status: "error" } }, "灯光渐暗");
        expect((await generate(mode, retry, "灯光渐暗")).submittedTitles).toEqual(["灯光渐暗"]);
    });
}

test("同批子图按手动命名编号，迟到的任务结果保留节点与子图的改名", async () => {
    const source = writeMtdadaNodePrompt({ ...createMtdadaNode(MtdadaNodeType.Image, { x: 0, y: 0 }), title: "月台初遇" }, "侧光");
    const {
        nodes: [root, child, sibling],
        submittedTitles,
    } = await generate("image", source, "侧光", source, 2);
    expect(submittedTitles).toEqual(["月台初遇 · 1", "月台初遇 · 2"]);
    const childAsset = mtdadaNodeToAsset({ ...child, metadata: { ...child.metadata, storageKey: "resource:sample" } }, { mtdadaId: "mtdada", source: "mtdada-generation" });
    expect(childAsset?.title).toBe("月台初遇 · 1");
    const renamedChild = { ...child, title: "备选镜头", metadata: { ...child.metadata, manualTitle: true } };
    const committed = commitMtdadaGenerationResult([root, renamedChild, sibling], root, { ...root, title: "侧光", metadata: { ...root.metadata, manualTitle: false } }, "task", [child]);
    expect(committed[0]).toMatchObject({ title: root.title, metadata: { manualTitle: true } });
    expect(committed[1]).toMatchObject({ title: renamedChild.title, metadata: { manualTitle: true } });
});
