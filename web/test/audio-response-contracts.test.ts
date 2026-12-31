import { describe, expect, test } from "bun:test";
import { storeGeneratedAudio } from "../src/services/api/audio";

describe("audio response contracts", () => {
    test("保存前拒绝无效响应 · 音频错误响应格式无效", async () => {
        const blob = new Blob(["{"], { type: "application/json" });
        await expect(storeGeneratedAudio(blob)).rejects.toThrow("音频错误响应格式无效");
    });

    test("保存前拒绝无效响应 · 只返回了 JSON", async () => {
        const blob = new Blob(["{\"code\":0}"], { type: "application/json" });
        await expect(storeGeneratedAudio(blob)).rejects.toThrow("只返回了 JSON");
    });

    test("保存前拒绝无效响应 · 音频响应为空", async () => {
        const blob = new Blob([""], { type: "audio/mpeg" });
        await expect(storeGeneratedAudio(blob)).rejects.toThrow("音频响应为空");
    });

    test("保存前拒绝无效响应 · 额度不足", async () => {
        const blob = new Blob(["{\"code\":403,\"msg\":\"额度不足\"}"], { type: "application/octet-stream" });
        await expect(storeGeneratedAudio(blob)).rejects.toThrow("额度不足");
    });

    test("保存前拒绝无效响应 · 网页", async () => {
        const blob = new Blob(["<!doctype html><html>login</html>"], { type: "application/octet-stream" });
        await expect(storeGeneratedAudio(blob)).rejects.toThrow("网页");
    });

    test("保存前拒绝无效响应 · XML 错误", async () => {
        const blob = new Blob(["<?xml version=\"1.0\"?><Error><Code>AccessDenied</Code></Error>"], { type: "application/xml" });
        await expect(storeGeneratedAudio(blob)).rejects.toThrow("XML 错误");
    });

    test("保存前拒绝无效响应 · 上游拒绝", async () => {
        const blob = new Blob(["{\"error\":{\"message\":\"上游拒绝\"}}"], { type: "application/json" });
        await expect(storeGeneratedAudio(blob)).rejects.toThrow("上游拒绝");
    });
});
