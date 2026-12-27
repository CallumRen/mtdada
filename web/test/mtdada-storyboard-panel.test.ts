import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "bun:test";

const source = (name: string) => readFileSync(resolve(import.meta.dir, `../src/pages/mtdada/${name}`), "utf8");

describe("storyboard prompt panel boundaries", () => {
    test("creation and duplication clear the previous node panel", () => {
        const operations = source("use-mtdada-node-operations.ts");
        expect(operations).toContain("if (type === MtdadaNodeType.Script) setDialogNodeId(null)");
        expect(operations).toContain("if (source.type === MtdadaNodeType.Script) setDialogNodeId(null)");
        expect(operations).toContain("primaryNode.type !== MtdadaNodeType.Script ? primaryNode.id : null");
    });

    test("single and batch connection creation clear the previous panel", () => {
        const connections = source("use-mtdada-connection-controller.ts");
        expect(connections.match(/if \(nodeType === MtdadaNodeType.Script\) setDialogNodeId\(null\)/g)).toHaveLength(2);
    });

    test("focusing a storyboard does not open a panel", () => {
        expect(source("use-mtdada-viewport-controller.ts")).toContain("node.type === MtdadaNodeType.Drawing || node.type === MtdadaNodeType.Script ? null : node.id");
    });

    test("click and overlay guards remain while the storyboard editor stays available", () => {
        const project = source("project.tsx");
        expect(project).toMatch(/else if \(node.type === MtdadaNodeType.Script\) \{\s*setDialogNodeId\(null\)/);
        expect(project).toContain("dialogNode.type !== MtdadaNodeType.Script");
        expect(project).toContain("onOpen={() => setScriptEditorNodeId(contentNode.id)}");
        expect(project).toContain("onGenerateScript={(prompt) => void generateScriptRows(contentNode.id, prompt)}");
    });

    test("storyboard generation strips legacy style instructions without sending project style", () => {
        const storyboard = source("use-mtdada-storyboard.ts");
        expect(storyboard).toContain("stripProjectStyleExecutionBlocks(prompt)");
        expect(storyboard).not.toContain("projectStyle: storyboardContext.projectStyle");
    });
});
