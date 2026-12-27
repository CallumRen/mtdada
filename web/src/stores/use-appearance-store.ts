import { create } from "zustand";
import type { AppLocale } from "@/i18n/locales";
import { useLocaleStore } from "@/stores/use-locale-store";
import { DEFAULT_MTDADA_APPEARANCE } from "@/lib/mtdada/agent-appearance";
import { DEFAULT_UPDATE_ANNOUNCEMENT, normalizeUpdateAnnouncement } from "@/lib/update-announcement";

import type { PublicAppearance } from "@/services/api/appearance";
import { composeDocumentTitle } from "@/lib/document-title";
import { applySkinTheme, DEFAULT_CLASSIC_SKIN, normalizeSkinDefinition } from "@/lib/skin-themes";
import { applyThemeBrandVariables, applyThemePackMtdada } from "@/themes/apply";
import { useDocumentTitleStore } from "@/stores/use-document-title-store";

const BUILTIN_LOGO_URL = "/logo.svg?v=f28ca19e";
const BUILTIN_FAVICON = { light: "/favicon-unicorn-black-02bc8357.png", dark: "/favicon-unicorn-white-a25ead6a.png" } as const;
export const BROWSER_DARK_QUERY = "(prefers-color-scheme: dark)";

export const DEFAULT_PUBLIC_APPEARANCE: PublicAppearance = {
    updates: DEFAULT_UPDATE_ANNOUNCEMENT,
    mtdada: DEFAULT_MTDADA_APPEARANCE,
    schemaVersion: 10,
    brandName: "马蹄哒哒",
    brandSlug: "mtdada",
    authHeroTitle: "从一句描述，\n到一张图、一段视频。",
    authHeroDescription: "",
    logoUrl: BUILTIN_LOGO_URL,
    darkLogoUrl: BUILTIN_LOGO_URL,
    logoFrameEnabled: true,
    authVideoUrl: "",
    authVideoPosterUrl: "",
    authVideoAutoplay: true,
    skinId: "classic",
    activeSkin: DEFAULT_CLASSIC_SKIN,
    seoTitle: "马蹄哒哒",
    seoDescription: "马蹄哒哒，用于文本、图片和视频生成的内部工作台。",
    seoKeywords: "",
    footerCopyright: `© ${new Date().getFullYear()} 马蹄哒哒. All rights reserved.`,
    icpFilingEnabled: false,
    icpFilingNumber: "",
    redeemPurchaseUrl: "",
    logoConfigured: false,
    darkLogoConfigured: false,
    authVideoConfigured: false,
    authVideoPosterConfigured: false,
    configured: false,
    revision: "builtin",
};

type AppearanceStore = {
    appearance: PublicAppearance;
    resolved: boolean;
    setAppearance: (appearance: PublicAppearance) => void;
};

export const useAppearanceStore = create<AppearanceStore>((set) => ({
    appearance: DEFAULT_PUBLIC_APPEARANCE,
    resolved: false,
    setAppearance: (appearance) => set({ appearance, resolved: true }),
}));

/** 标签页标题 =（后台提醒）+ 页面名称 + 品牌；没有页面名称时用 SEO 标题。 */
function documentTitleFor(appearance: PublicAppearance) {
    const { pageTitle, attentionCount, attentionLabel } = useDocumentTitleStore.getState();
    return composeDocumentTitle({ pageTitle, brandName: appearance.brandName, seoTitle: appearance.seoTitle, attentionCount, attentionLabel });
}

// 页面名称或后台提醒变化时只改标题；外观解析前使用默认 SEO 标题。
useDocumentTitleStore.subscribe(() => {
    if (typeof document === "undefined" || !useAppearanceStore.getState().resolved) return;
    document.title = documentTitleFor(useAppearanceStore.getState().appearance);
});

export function normalizePublicAppearance(value?: Partial<PublicAppearance> | null): PublicAppearance {
    const brandName = String(value?.brandName || "").trim();
    const brandSlug = normalizeBrandSlug(value?.brandSlug);
    const authHeroTitle = normalizeAppearanceCopy(value?.authHeroTitle, DEFAULT_PUBLIC_APPEARANCE.authHeroTitle);
    const authHeroDescription = normalizeAppearanceCopy(value?.authHeroDescription, DEFAULT_PUBLIC_APPEARANCE.authHeroDescription, true);
    const customVideo = Boolean(value?.authVideoConfigured);
    const logoUrl = value?.logoConfigured ? safeAppearanceURL(value.logoUrl, BUILTIN_LOGO_URL) : BUILTIN_LOGO_URL;
    const darkLogoUrl = value?.logoConfigured ? safeAppearanceURL(value.darkLogoUrl, logoUrl) : BUILTIN_LOGO_URL;
    const resolvedBrandName = brandName || DEFAULT_PUBLIC_APPEARANCE.brandName;
    const seoTitle = normalizeAppearanceCopy(value?.seoTitle, resolvedBrandName);
    const seoDescription = normalizeAppearanceCopy(value?.seoDescription, `${resolvedBrandName}，用于文本、图片和视频生成的内部工作台。`, true);
    const seoKeywords = normalizeAppearanceCopy(value?.seoKeywords, "", true);
    const footerCopyright = normalizeAppearanceCopy(value?.footerCopyright, `© ${new Date().getFullYear()} ${resolvedBrandName}. All rights reserved.`);
    const icpFilingNumber = normalizeAppearanceCopy(value?.icpFilingNumber, "", true);
    const redeemPurchaseUrl = typeof value?.redeemPurchaseUrl === "string" ? safeAppearanceURL(value.redeemPurchaseUrl, "") : "";
    return {
        ...DEFAULT_PUBLIC_APPEARANCE,
        ...value,
        schemaVersion: 10,
        updates: normalizeUpdateAnnouncement(value?.updates),
        mtdada: { ...DEFAULT_MTDADA_APPEARANCE, ...value?.mtdada },
        brandName: resolvedBrandName,
        brandSlug,
        authHeroTitle,
        authHeroDescription,
        logoUrl,
        darkLogoUrl,
        logoFrameEnabled: value?.logoFrameEnabled !== false,
        authVideoUrl: safeAppearanceURL(value?.authVideoUrl, DEFAULT_PUBLIC_APPEARANCE.authVideoUrl),
        authVideoPosterUrl: safeAppearanceURL(value?.authVideoPosterUrl, customVideo ? "" : DEFAULT_PUBLIC_APPEARANCE.authVideoPosterUrl),
        authVideoAutoplay: value?.authVideoAutoplay !== false,
        skinId: normalizeSkinDefinition(value?.activeSkin).id,
        activeSkin: normalizeSkinDefinition(value?.activeSkin),
        seoTitle,
        seoDescription,
        seoKeywords,
        footerCopyright,
        icpFilingEnabled: Boolean(value?.icpFilingEnabled && icpFilingNumber),
        icpFilingNumber,
        redeemPurchaseUrl,
        logoConfigured: Boolean(value?.logoConfigured),
        darkLogoConfigured: Boolean(value?.darkLogoConfigured),
        authVideoConfigured: customVideo,
        authVideoPosterConfigured: Boolean(value?.authVideoPosterConfigured),
        configured: Boolean(value?.configured),
        revision: String(value?.revision || DEFAULT_PUBLIC_APPEARANCE.revision),
    };
}

function normalizeAppearanceCopy(value: unknown, fallback: string, allowEmpty = false) {
    if (typeof value !== "string") return fallback;
    const normalized = value.replace(/\r\n?/g, "\n").trim();
    return normalized || (allowEmpty ? "" : fallback);
}

// Keep the admin's saved copy intact when switching between languages.
export function localizeBuiltInBrand(source: PublicAppearance, locale: AppLocale): PublicAppearance {
    const defaults = DEFAULT_PUBLIC_APPEARANCE;
    if (locale === "zh-CN" || source.brandName !== defaults.brandName || source.brandSlug !== defaults.brandSlug) return source;
    const name = defaults.brandSlug;
    return {
        ...source,
        brandName: name,
        seoTitle: source.seoTitle === defaults.seoTitle ? name : source.seoTitle,
        seoDescription: source.seoDescription === defaults.seoDescription ? "mtdada, an internal workspace for generating text, images and videos." : source.seoDescription,
        authHeroTitle: source.authHeroTitle === defaults.authHeroTitle ? "From a single prompt\nto images and videos." : source.authHeroTitle,
        footerCopyright: source.footerCopyright === defaults.footerCopyright ? source.footerCopyright.replace(defaults.brandName, name) : source.footerCopyright,
        mtdada: source.mtdada?.agentName === defaults.brandName ? { ...source.mtdada, agentName: name } : source.mtdada,
    };
}

let savedAppearance = DEFAULT_PUBLIC_APPEARANCE;

useLocaleStore.subscribe((state, previous) => {
    if (state.locale !== previous.locale && useAppearanceStore.getState().resolved) applySavedAppearance();
});

export function commitPublicAppearance(value?: Partial<PublicAppearance> | null) {
    savedAppearance = normalizePublicAppearance(value);
    return applySavedAppearance();
}

function applySavedAppearance() {
    const appearance = localizeBuiltInBrand(savedAppearance, useLocaleStore.getState().locale);
    applyThemePackMtdada(appearance.activeSkin.id);
    applyThemeBrandVariables(appearance.brandName);
    useAppearanceStore.getState().setAppearance(appearance);
    applySkinTheme(appearance.activeSkin, typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light");
    applyAppearanceMetadata(appearance);
    return appearance;
}

export function applyAppearanceMetadata(appearance: PublicAppearance, targetDocument: Document | undefined = typeof document === "undefined" ? undefined : document) {
    if (!targetDocument) return;
    targetDocument.title = documentTitleFor(appearance);
    setMeta(targetDocument, "name", "description", appearance.seoDescription);
    setMeta(targetDocument, "name", "keywords", appearance.seoKeywords);
    setMeta(targetDocument, "property", "og:title", appearance.seoTitle || appearance.brandName);
    setMeta(targetDocument, "property", "og:description", appearance.seoDescription);
    setMeta(targetDocument, "property", "og:site_name", appearance.brandName);
    setMeta(targetDocument, "property", "og:type", "website");
    setMeta(targetDocument, "name", "twitter:card", "summary");
    setMeta(targetDocument, "name", "twitter:title", appearance.seoTitle || appearance.brandName);
    setMeta(targetDocument, "name", "twitter:description", appearance.seoDescription);
    const mode = targetDocument.documentElement.classList.contains("dark") ? "dark" : "light";
    setMeta(targetDocument, "name", "theme-color", appearance.activeSkin.tokens[mode].mtdada);
    applyAppearanceFavicon(appearance, targetDocument);

    const location = targetDocument.defaultView?.location;
    if (location && (location.protocol === "http:" || location.protocol === "https:")) {
        let canonical = targetDocument.querySelector<HTMLLinkElement>('link[rel="canonical"]');
        if (!canonical) {
            canonical = targetDocument.createElement("link");
            canonical.rel = "canonical";
            targetDocument.head.appendChild(canonical);
        }
        canonical.href = `${location.origin}${location.pathname}`;
    }
}

function setMeta(targetDocument: Document, attribute: "name" | "property", key: string, content: string) {
    let element = targetDocument.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
    if (!content) {
        element?.remove();
        return;
    }
    if (!element) {
        element = targetDocument.createElement("meta");
        element.setAttribute(attribute, key);
        targetDocument.head.appendChild(element);
    }
    element.content = content;
}

export function appearanceLogoURL(appearance: PublicAppearance, theme: "light" | "dark") {
    return theme === "dark" ? appearance.darkLogoUrl || appearance.logoUrl : appearance.logoUrl || appearance.darkLogoUrl;
}

// 自定义 Logo 沿用站点设置。内置黑白图标按浏览器偏好选择，和页面主题相互独立。
export function appearanceFaviconURL(appearance: PublicAppearance, targetDocument: Document) {
    const pageDark = targetDocument.documentElement.classList.contains("dark");
    if (appearance.logoConfigured) return appearanceLogoURL(appearance, pageDark ? "dark" : "light");
    const browserDark = targetDocument.defaultView?.matchMedia?.(BROWSER_DARK_QUERY).matches ?? pageDark;
    return browserDark ? BUILTIN_FAVICON.dark : BUILTIN_FAVICON.light;
}

export function applyAppearanceFavicon(appearance: PublicAppearance, targetDocument: Document) {
    let favicon = targetDocument.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (!favicon) {
        favicon = targetDocument.createElement("link");
        favicon.rel = "icon";
        targetDocument.head.appendChild(favicon);
    }
    const iconURL = appearanceFaviconURL(appearance, targetDocument);
    // 保留首屏的 PNG 声明，避免应用启动和主题切换时反复替换标签图标。
    if (appearance.logoConfigured) {
        favicon.removeAttribute("type");
        favicon.removeAttribute("sizes");
    } else {
        if (favicon.type !== "image/png") favicon.type = "image/png";
        if (favicon.getAttribute("sizes") !== "64x64") favicon.setAttribute("sizes", "64x64");
    }
    if (favicon.getAttribute("href") !== iconURL) favicon.href = iconURL;
}

export function brandStudioLabel(appearance: PublicAppearance) {
    if (appearance.brandSlug === DEFAULT_PUBLIC_APPEARANCE.brandSlug) return appearance.brandSlug;
    return appearance.brandSlug.replace(/-+/g, " ").toLocaleUpperCase();
}

function normalizeBrandSlug(value: unknown) {
    const candidate = String(value || "")
        .trim()
        .toLocaleLowerCase();
    return /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(candidate) ? candidate : DEFAULT_PUBLIC_APPEARANCE.brandSlug;
}

function safeAppearanceURL(value: unknown, fallback: string) {
    const candidate = String(value || "").trim();
    if (!candidate) return fallback;
    if (candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
    try {
        const parsed = new URL(candidate);
        if (parsed.protocol === "https:") return parsed.toString();
    } catch {
        // Invalid or unsafe asset locations fall back to the bundled appearance.
    }
    return fallback;
}
