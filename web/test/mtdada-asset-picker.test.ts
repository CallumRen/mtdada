import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, test } from "bun:test";

import { assetPickerItemsToInsertPayloads } from "@/components/mtdada/asset-picker-modal";
import { filterPickerItems, officialAssetMediaKind, pickerItemMediaKind, type AssetLibraryPickerItem } from "@/components/assets/asset-library-picker-modal";
import type { AudioAsset, ImageAsset, TextAsset, VideoAsset } from "@/stores/use-asset-store";

const timestamp = "2026-08-28T00:00:00.000Z";

describe("素材选择降级筛选", () => {
    const items: AssetLibraryPickerItem[] = [
        { id: "clothing", title: "白色衣服", category: "clothing", kindLabel: "图片", mediaKind: "image", folderId: "references", searchText: "cotton" },
        { id: "expression", title: "表情", category: "expression", kindLabel: "图片", mediaKind: "image" },
        { id: "video", title: "衣服视频", category: "clothing", kindLabel: "视频", mediaKind: "video" },
        { id: "archived", title: "旧衣服", category: "clothing", kindLabel: "图片", mediaKind: "image", archived: true },
    ];

    test("当前分类为空时不把其他分类的缓存计入数量", () => {
        expect(filterPickerItems(items, "pose", "all", "", "image")).toEqual([]);
        expect(filterPickerItems(items, "clothing", "all", "", "image").map((item) => item.id)).toEqual(["clothing"]);
    });

    test("失败降级后的列表与角标遵守搜索和文件夹限制", () => {
        expect(filterPickerItems(items, "clothing", "references", " COTTON ", "image").map((item) => item.id)).toEqual(["clothing"]);
        expect(filterPickerItems(items, "clothing", "missing", "", "image")).toEqual([]);
        expect(filterPickerItems(items, "clothing", "all", "不存在", "image")).toEqual([]);
    });

    test("回收站仅展示归档条目", () => {
        expect(filterPickerItems(items, "archived", "all", "", "image").map((item) => item.id)).toEqual(["archived"]);
    });
});

describe("mtdada asset picker", () => {
    test("maps personal video, image and text selections in the requested order", () => {
        const image: ImageAsset = {
            id: "image-1",
            kind: "image",
            title: "场景图",
            coverUrl: "",
            tags: [],
            createdAt: timestamp,
            updatedAt: timestamp,
            data: { dataUrl: "data:image/png;base64,AAAA", storageKey: "resource:image-1", width: 1280, height: 720, bytes: 1024, mimeType: "image/png" },
        };
        const text: TextAsset = {
            id: "text-1",
            kind: "text",
            title: "旁白",
            coverUrl: "",
            tags: [],
            createdAt: timestamp,
            updatedAt: timestamp,
            data: { content: "夜色渐深。" },
        };
        const video: VideoAsset = {
            id: "video-1",
            kind: "video",
            title: "场景视频",
            coverUrl: "",
            tags: [],
            createdAt: timestamp,
            updatedAt: timestamp,
            data: { url: "https://cdn.example.com/video.mp4", storageKey: "resource:video-1", width: 1920, height: 1080, durationMs: 3000, hasAudio: true, bytes: 2048, mimeType: "video/mp4" },
        };
        const items: AssetLibraryPickerItem[] = [
            { id: image.id, title: image.title, category: "environment", kindLabel: "图片", asset: image },
            { id: text.id, title: text.title, category: "other", kindLabel: "文本", asset: text },
            { id: video.id, title: video.title, category: "environment", kindLabel: "视频", asset: video },
        ];

        expect(assetPickerItemsToInsertPayloads([video.id, image.id, text.id], items)).toEqual([
            { kind: "video", url: "https://cdn.example.com/video.mp4", storageKey: "resource:video-1", title: "场景视频", width: 1920, height: 1080, durationMs: 3000, hasAudio: true, bytes: 2048, mimeType: "video/mp4", assetId: "video-1" },
            { kind: "image", dataUrl: "data:image/png;base64,AAAA", storageKey: "resource:image-1", title: "场景图", width: 1280, height: 720, bytes: 1024, mimeType: "image/png", assetId: "image-1" },
            { kind: "text", content: "夜色渐深。", title: "旁白", assetId: "text-1" },
        ]);
    });

    test("rejects stale selections instead of silently dropping them", () => {
        expect(() => assetPickerItemsToInsertPayloads(["missing"], [])).toThrow("所选素材已不存在");
    });

    test("imported external image inserts by URL instead of uploading a new resource", () => {
        const imported: ImageAsset = {
            id: "imported-1",
            kind: "image",
            title: "导入图",
            coverUrl: "",
            tags: [],
            createdAt: timestamp,
            updatedAt: timestamp,
            data: { dataUrl: "https://cdn.example.com/imported.jpeg", width: 1344, height: 756, bytes: 308592, mimeType: "image/jpeg" },
        };
        const items: AssetLibraryPickerItem[] = [{ id: imported.id, title: imported.title, category: "material", kindLabel: "图片", asset: imported }];

        expect(assetPickerItemsToInsertPayloads([imported.id], items)).toEqual([
            { kind: "image", dataUrl: "", url: "https://cdn.example.com/imported.jpeg", storageKey: undefined, title: "导入图", width: 1344, height: 756, bytes: 308592, mimeType: "image/jpeg", assetId: "imported-1" },
        ]);
    });
});

describe("asset picker media kind", () => {
    const base: AssetLibraryPickerItem = { id: "item", title: "素材", category: "other", kindLabel: "图片" };
    const image: ImageAsset = {
        id: "asset",
        kind: "image",
        title: "图",
        coverUrl: "",
        tags: [],
        createdAt: timestamp,
        updatedAt: timestamp,
        data: { dataUrl: "", width: 1, height: 1, bytes: 1, mimeType: "image/png" },
    };

    test("prefers the declared media kind over the underlying record", () => {
        expect(pickerItemMediaKind({ ...base, mediaKind: "video", asset: image })).toBe("video");
        expect(pickerItemMediaKind({ ...base, asset: image })).toBe("image");
    });

    test("resolves personal audio assets and skips records without a media kind", () => {
        const audio: AudioAsset = {
            id: "audio-1",
            kind: "audio",
            title: "旁白录音",
            coverUrl: "",
            tags: [],
            createdAt: timestamp,
            updatedAt: timestamp,
            data: { url: "https://cdn.example.com/audio.mp3", storageKey: "resource:audio-1", durationMs: 2000, bytes: 1024, mimeType: "audio/mpeg" },
        };

        expect(pickerItemMediaKind({ ...base, asset: audio })).toBe("audio");
        // 角色卡、3D 模型这类条目没有媒体类型，媒体筛选生效时不应被当成图片留在列表里。
        expect(pickerItemMediaKind(base)).toBeUndefined();
    });
});

describe("official asset picker media kind", () => {
    test("does not send unsupported team text kinds to the official asset API", () => {
        expect(officialAssetMediaKind("text")).toBeUndefined();
        expect(officialAssetMediaKind("image")).toBe("image");
        expect(officialAssetMediaKind(undefined, "video")).toBe("video");
        expect(officialAssetMediaKind(undefined, "audio")).toBeUndefined();
    });
});

describe("mtdada context menu motion", () => {
    test("keeps hover feedback stationary while retaining spotlight surfaces", () => {
        const styles = readFileSync(resolve(import.meta.dir, "../src/styles/globals.css"), "utf8");
        const menu = readFileSync(resolve(import.meta.dir, "../src/components/mtdada/mtdada-context-menu.tsx"), "utf8");
        const menuRule = styles.match(/\.mtdada-menu-item\s*\{([\s\S]*?)\}/)?.[1] || "";

        expect(menuRule).not.toContain("transform");
        expect(styles).not.toContain(".mtdada-menu-item:not(:disabled):hover {");
        expect(styles).not.toContain(".mtdada-menu-item:not(:disabled):active");
        expect(menu).not.toContain("group-hover:translate-x");
        expect(menu).not.toContain("scale: 0.97");
        expect(menu).toContain("<SpotlightSurface");
    });
});
