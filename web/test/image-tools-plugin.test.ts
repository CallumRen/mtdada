import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";

test("方舟 Seedream 协议包与源码一致且保留拆层选项和多图输出列表", () => {
    const source = JSON.parse(readFileSync(new URL("../../plugin-packages/volcengine-ark-seedream/manifest.json", import.meta.url), "utf8"));
    const archive = unzipSync(readFileSync(new URL("../../plugin-packages/volcengine-ark-seedream.mtdada-plugin", import.meta.url)));
    const packaged = JSON.parse(strFromU8(archive["manifest.json"]));
    expect(packaged).toEqual(source);
    const provider = packaged.contributes.providers.find((item: { id: string }) => item.id === "volcengine-ark-image");
    expect(provider.create.body.layer_decomposition).toBeDefined();
    expect(provider.imageParameters).toContainEqual(expect.objectContaining({ name: "layerDecomposition", type: "boolean" }));
    expect(provider.create.path).toBe("/api/v3/images/generations");
    expect(provider.response.images).toEqual({ $ref: "response.data" });
});
