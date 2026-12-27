import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { applyAppearanceMetadata, normalizePublicAppearance } from "../src/stores/use-appearance-store";

const readProjectFile = (relative: string) => readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");

// 首页标题、描述、OG 和图标由后端按后台「站点及外观」替换（见
// backend/internal/handler/site_index.go）。静态 HTML 里的标记块有两个用途：
// 给后端提供可替换的边界，以及后端不可用时回落内置品牌。搜索引擎不执行 JS，
// 所以块内必须是真实可抓取的光栅图标，不能是空的 data URL。
describe("app icon bootstrap", () => {
    const indexHtml = readProjectFile("index.html");
    const href = indexHtml.match(/<link rel="icon" href="([^"]+)"/)?.[1] ?? "";
    const darkHref = indexHtml.match(/data-dark-href="([^"]+)"/)?.[1] ?? "";

    test("index.html declares crawlable default icons inside the metadata block", () => {
        expect(indexHtml).not.toContain('href="data:,"');
        expect(indexHtml).toContain("<!--site-metadata:start-->");
        expect(indexHtml).toContain("<!--site-metadata:end-->");
        expect(indexHtml.match(/<link rel="icon"/g)).toHaveLength(1);
        expect(href).toMatch(/^\/favicon-unicorn-black-[a-f0-9]{8}\.png$/);
        expect(darkHref).toMatch(/^\/favicon-unicorn-white-[a-f0-9]{8}\.png$/);
        expect(indexHtml).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon-precomposed.png" />');
        for (const [file, size] of [[href, 64], [darkHref, 64], ["/apple-touch-icon-precomposed.png", 180]] as const) {
            const png = readFileSync(new URL(`../public${file}`, import.meta.url));
            expect(png.subarray(1, 4).toString()).toBe("PNG");
            expect(png.readUInt32BE(16)).toBe(size);
            expect(png.readUInt32BE(20)).toBe(size);
            if (size === 64) expect(png[25]).toBe(6); // RGBA
        }
    });

    test("the static default never points at the runtime brand logo", () => {
        expect(indexHtml).not.toContain('href="/logo.svg');
    });

    test("browser scheme controls the transparent tab icon independently of page theme, including badge recovery", () => {
        const page = new Window({ url: "http://localhost/" });
        try {
            const doc = page.document as unknown as Document;
            doc.head.innerHTML = indexHtml.match(/<link rel="icon" [^>]*>/)?.[0] ?? "";
            const icon = doc.querySelector<HTMLLinkElement>('link[rel="icon"]')!;
            const builtin = normalizePublicAppearance({});
            const custom = normalizePublicAppearance({ logoConfigured: true, logoUrl: "/custom.png", darkLogoUrl: "/custom-dark.svg" });
            for (const [browserDark, pageDark] of [[true, false], [false, true], [true, true], [false, false]]) {
                Object.defineProperty(page, "matchMedia", {
                    configurable: true,
                    value: (query: string) => ({ matches: query === "(prefers-color-scheme: dark)" && browserDark }),
                });
                doc.documentElement.classList.toggle("dark", pageDark);
                const expected = browserDark ? darkHref : href;
                applyAppearanceMetadata(builtin, doc);
                expect(icon.getAttribute("href")).toBe(expected);
                icon.href = "data:image/png;base64,AA==";
                applyAppearanceMetadata(builtin, doc);
                expect(icon.getAttribute("href")).toBe(expected);
                applyAppearanceMetadata(custom, doc);
                expect(icon.getAttribute("href")).toBe(pageDark ? "/custom-dark.svg" : "/custom.png");
                expect(icon.hasAttribute("type")).toBe(false);
                expect(icon.hasAttribute("sizes")).toBe(false);
                applyAppearanceMetadata(builtin, doc);
                expect(icon.getAttribute("href")).toBe(expected);
                expect(icon.type).toBe("image/png");
                expect(icon.getAttribute("sizes")).toBe("64x64");
                expect(doc.querySelectorAll('link[rel="icon"]')).toHaveLength(1);
            }
        } finally {
            page.close();
        }
    });
});
