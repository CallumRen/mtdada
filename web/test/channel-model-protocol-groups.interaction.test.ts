import { expect, test } from "bun:test";
import { resolve } from "node:path";

test("管理员批量修改保存后的刷新失败处理", () => {
    const result = Bun.spawnSync([process.execPath, "test", "./test/fixtures/channel-model-protocol-groups.harness.tsx"], { cwd: resolve(import.meta.dir, ".."), timeout: 60000 });
    const output = new TextDecoder().decode(result.stdout) + new TextDecoder().decode(result.stderr);
    expect(result.exitCode, output).toBe(0);
    expect(output).toContain("0 fail");
}, 65000);
