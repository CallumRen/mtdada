import { describe, expect, test } from "bun:test";
import { zhCN as mtdadaPageZh } from "../src/i18n/messages/areas/mtdadaPage/zh-CN";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { moduleGroupSource } from "./helpers/module-group-source";

const hook = readFileSync(resolve(import.meta.dir, "../src/pages/mtdada/use-mtdada-previs.ts"), "utf8");
const project = moduleGroupSource("pages/mtdada/project.tsx");

function slice(source: string, from: string, to: string) {
    const start = source.indexOf(from);
    expect(start).toBeGreaterThanOrEqual(0);
    const end = source.indexOf(to, start + from.length);
    expect(end).toBeGreaterThan(start);
    return source.slice(start, end);
}

describe("新建场景的模板参数显式传入", () => {
    test("createPrevisShot 第一个参数是 templateId，没有默认值", () => {
        // 归一化空白：Prettier 会把长 useCallback 拆行，断言只关心签名本身。
        expect(hook.replace(/\s+/g, " ")).toContain("const createPrevisShot = useCallback( (templateId: PrevisTemplateId, position?: Position) => {");
        // 有默认模板等于又回到「无条件塞演员」。
        expect(hook).not.toContain("templateId: PrevisTemplateId = ");
    });

    test("新建走模板工厂，不再走带默认演员的 createPrevisScene", () => {
        expect(hook).toContain('createPrevisSceneFromTemplate(templateId, translate("mtdadaPage.previs.shot", { index: shotIndex }))');
        expect(mtdadaPageZh.previs.shot).toBe("镜头 {{index}}");
        expect(hook).not.toContain("createPrevisScene(");
    });

    test("画布新建入口直接建空白场景，不弹模板选择、不塞默认演员", () => {
        expect(project).toContain('onOpenPrevis: () => createPrevisShot("empty")');
        expect(project).toContain('onOpenPrevis={() => createPrevisShot("empty")}');
        expect(project).toContain('onOpenPrevis={(position) => createPrevisShot("empty", position)}');
        expect(project).not.toContain("setPrevisTemplateRequest");
        expect(project).not.toContain("MtdadaPrevisTemplateModal");
        expect(project).not.toContain("onOpenPrevis={createPrevisShot}");
    });

    test("新建的空白场景默认开启世界环境", () => {
        expect(hook).toContain("world: { ...PREVIS_DEFAULT_WORLD }");
    });
});

describe("已有场景不触发模板选择", () => {
    test("openPrevisWorkbench 命中已存在场景时不建新场景、不弹模板", () => {
        const opener = slice(hook, "const openPrevisWorkbench = useCallback", "/** 每次保存都基于 store");
        // 只有找不到场景（孤儿节点修复）才补建。
        expect(opener).toContain("if (!scene) {");
        expect(opener).toContain('createPrevisSceneFromTemplate("empty"');
        expect(opener).not.toContain("setPrevisTemplateRequest");
    });

    test("孤儿修复用空场景兜底：用户没选过就不许塞演员", () => {
        const opener = slice(hook, "const openPrevisWorkbench = useCallback", "/** 每次保存都基于 store");
        expect(opener).not.toContain('createPrevisSceneFromTemplate("monologue"');
        expect(opener).not.toContain("createPrevisActor");
    });
});

describe("预演场景存储", () => {
    test("mode 不写进 PrevisScene：类型文件里没有 mode 字段", () => {
        const types = readFileSync(resolve(import.meta.dir, "../src/types/previs.ts"), "utf8");
        const sceneType = slice(types, "export type PrevisScene = {", "};");
        expect(sceneType).not.toContain("mode");
    });
});

describe("异步世界引擎输出使用最新权威状态", () => {
    test("上传后重新核验节点与场景，并把预览引用合入最新 scene", () => {
        expect(hook).toContain("const sourceNodeAtStart = nodesRef.current.find");
        expect(hook).toContain("const outputProjectId = projectId;");
        expect(hook).toContain("projectIdRef.current !== outputProjectId");
        expect(hook).toContain("const outputProject = useMtdadaStore.getState().projects.find((item) => item.id === outputProjectId);");
        expect(hook).toContain("const sourceNode = nodesRef.current.find((item) => item.id === sourceNodeId);");
        expect(hook).toContain("const latestScene = outputProject?.previsScenes.find");
        expect(hook).toContain("mergePrevisOutputPreview(latestScene");
        expect(hook).toContain("savePrevisScene(mergedScene);");
        expect(hook).not.toContain("savePrevisScene({ ...output.scene");
    });
});
