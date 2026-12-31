import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("切换登录状态时模型保持可见且不请求个人报价", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/guest-model-catalog.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 20000 });
    if (result.exitCode !== 0) throw new Error(new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr));
    expect(result.exitCode).toBe(0);
}, 25000);
