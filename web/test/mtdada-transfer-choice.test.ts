import { expect, test } from "bun:test";
import { useMtdadaTransferStore } from "../src/stores/mtdada/use-mtdada-transfer-store";
import { workspaceApiPath } from "../src/lib/workspace-routes";

test("团队迁移请求使用当前团队空间接口", () => {
    expect(workspaceApiPath("/mtdada-transfers/exports", "team-one", "post")).toBe("/teams/team-one/workspace/mtdada-transfers/exports");
    expect(workspaceApiPath("/mtdada-transfers/imports/session/commit", "team-two", "post")).toBe("/teams/team-two/workspace/mtdada-transfers/imports/session/commit");
});

test("真实导出按错误分类推荐模式，且切换必须再次确认", async () => {
    const child = Bun.spawn([process.execPath, "test", "./test/helpers/mtdada-transfer-fallback.worker.ts"], { cwd: import.meta.dir + "/..", stdout: "pipe", stderr: "pipe" });
    const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect({ code, output: stdout + stderr }).toMatchObject({ code: 0 });
});

test("取消模式选择会关闭弹窗、结束等待并允许重新导出", async () => {
    const controller = new AbortController();
    const pending = useMtdadaTransferStore.getState().chooseExport(controller.signal);
    expect(useMtdadaTransferStore.getState().exportChoice).not.toBeNull();
    controller.abort();
    expect(useMtdadaTransferStore.getState().exportChoice).toBeNull();
    expect(await pending).toBeNull();
    const retry = useMtdadaTransferStore.getState().chooseExport();
    useMtdadaTransferStore.getState().resolveExport("internal");
    expect(await retry).toBe("internal");
});

test("已取消的选择不打开弹窗，旧中止信号不能关闭下一次选择", async () => {
    const controller = new AbortController();
    const first = useMtdadaTransferStore.getState().chooseExport(controller.signal);
    const second = useMtdadaTransferStore.getState().chooseExport();
    expect(await first).toBeNull();
    controller.abort();
    expect(useMtdadaTransferStore.getState().exportChoice).not.toBeNull();
    useMtdadaTransferStore.getState().resolveExport("portable");
    expect(await second).toBe("portable");
    expect(await useMtdadaTransferStore.getState().chooseExport(controller.signal)).toBeNull();
    expect(useMtdadaTransferStore.getState().exportChoice).toBeNull();
});
