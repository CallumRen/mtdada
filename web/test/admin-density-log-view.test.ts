import { expect, test } from "bun:test";
import { adminDensityStorageKey, normalizeAdminDensity } from "../src/pages/admin/components/admin-density";
import { logStatus, normalizeLogView, videoRecoveryAvailable } from "../src/pages/admin/logs/log-view";

test("后台默认紧凑，密度偏好按账号隔离且拒绝无效值", () => {
    expect(normalizeAdminDensity(null)).toBe("compact");
    expect(normalizeAdminDensity("invalid")).toBe("compact");
    expect(normalizeAdminDensity("comfortable")).toBe("comfortable");
    expect(adminDensityStorageKey("ops:a")).not.toBe(adminDensityStorageKey("ops:b"));
    expect(adminDensityStorageKey("ops:a")).toContain("ops%3Aa");
});

test("请求视图默认排障，支持查看用量或全部字段", () => {
    expect(normalizeLogView(null)).toBe("troubleshoot");
    expect(normalizeLogView("unknown")).toBe("troubleshoot");
    expect(normalizeLogView("usage")).toBe("usage");
    expect(normalizeLogView("billing")).toBe("troubleshoot");
    expect(normalizeLogView("all")).toBe("all");
});

test("供应商进行中与失败状态优先于 HTTP 成功，失败不会变绿", () => {
    expect(logStatus({ status: "succeeded", providerStatus: "RUNNING" }).tone).toBe("warning");
    for (const providerStatus of ["failed", "cancelled", "canceled", "expired"]) {
        expect(logStatus({ status: "succeeded", providerStatus }).tone).toBe("error");
    }
    expect(logStatus({ status: "failed", providerStatus: "running" }).tone).toBe("error");
    expect(logStatus({ status: "succeeded" }).tone).toBe("success");
});

test("只允许恢复有任务记录的失败视频", () => {
    const log = { capability: "video", taskId: "task-1", status: "failed" } as const;
    expect(videoRecoveryAvailable(log)).toBe(true);
    expect(videoRecoveryAvailable({ ...log, taskStatus: "running" })).toBe(false);
    expect(videoRecoveryAvailable({ ...log, taskStatus: "succeeded" })).toBe(false);
    expect(videoRecoveryAvailable({ ...log, taskId: "" })).toBe(false);
    expect(videoRecoveryAvailable({ ...log, capability: "image" })).toBe(false);
});
