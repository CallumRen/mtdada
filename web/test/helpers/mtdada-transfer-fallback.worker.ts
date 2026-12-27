import { expect, mock, test } from "bun:test";
import { ApiError } from "../../src/services/api/request";
import { useMtdadaTransferStore } from "../../src/stores/mtdada/use-mtdada-transfer-store";
import type { MtdadaTransferMode } from "../../src/services/api/mtdada-transfer";

const modes: MtdadaTransferMode[] = [];
let reason = "transfer_requires_portable";
mock.module("../../src/services/user-data-sync", () => ({ saveRemoteUserDataNow: async () => {}, refreshMtdadaAfterAgent: async () => {} }));
mock.module("../../src/services/mtdada-transfer-drawings", () => ({ prepareMtdadaTransferDrawings: async () => [] }));
mock.module("../../src/services/api/mtdada-transfer", () => ({
    createMtdadaTransferExport: async (_ids: string[], mode: MtdadaTransferMode) => {
        modes.push(mode);
        throw new ApiError("节点「封面」的素材：个人存储需完整导出", { status: 409, reason });
    },
    downloadMtdadaTransferExport: async () => {
        throw new Error("未经确认不得下载");
    },
    closeMtdadaTransferExport: async () => {},
    prepareMtdadaTransferImport: async () => {},
    uploadMtdadaTransferFile: async () => {},
    commitMtdadaTransferImport: async () => {},
    getMtdadaTransferImport: async () => {},
    refreshMtdadaTransferTarget: async () => {},
}));
const { exportMtdadaTransfer } = await import("../../src/services/mtdada-transfer");

test("个人存储限制推荐完整包，等待再次确认且取消不发起第二次导出", async () => {
    modes.length = 0;
    reason = "transfer_requires_portable";
    const pending = exportMtdadaTransfer([], "画布", () => {});
    useMtdadaTransferStore.getState().resolveExport("internal");
    for (let i = 0; i < 20 && !useMtdadaTransferStore.getState().exportChoice; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useMtdadaTransferStore.getState().exportChoice).toMatchObject({ initialMode: "portable", warning: expect.stringContaining("封面") });
    expect(modes).toEqual(["internal"]);
    useMtdadaTransferStore.getState().resolveExport(null);
    expect(await pending).toBe(false);
    expect(modes).toEqual(["internal"]);
});

test("托管归属不明保留原错误，不诱导切换完整包", async () => {
    modes.length = 0;
    reason = "transfer_storage_unresolved";
    const pending = exportMtdadaTransfer([], "画布", () => {});
    const failure = pending.catch((error: unknown) => error);
    useMtdadaTransferStore.getState().resolveExport("internal");
    expect(await failure).toMatchObject({ reason });
    expect(useMtdadaTransferStore.getState().exportChoice).toBeNull();
    expect(modes).toEqual(["internal"]);
});
