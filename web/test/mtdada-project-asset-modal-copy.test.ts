import { describe, expect, it } from "bun:test";
import { projectAssetModalCopy } from "@/components/mtdada/mtdada-project-asset-modal";

describe("mtdada project asset modal copy", () => {
    it("identifies the personal asset library", () => {
        expect(projectAssetModalCopy).toEqual({ title: "我的素材", note: "从个人素材库选择素材" });
    });
});
