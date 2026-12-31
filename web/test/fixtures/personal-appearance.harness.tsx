import { SUPPORTED_LOCALES } from "../../src/i18n/locales";
import { afterAll, afterEach, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createJSONStorage } from "zustand/middleware";
import { DEFAULT_CLASSIC_SKIN } from "../../src/lib/skin-themes";
import { useAppearanceStore } from "../../src/stores/use-appearance-store";
import { useUserStore } from "../../src/stores/use-user-store";
import { personalAppearanceMessages } from "../../src/i18n/personal-appearance-messages";
import "../../src/themes/longying-ink";

const dom = new Window({ url: "https://mtdada.example/settings" });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const { useAppearancePreferencesStore, useEffectiveSkin } = await import("../../src/stores/use-appearance-preferences-store");
useAppearancePreferencesStore.persist.setOptions({ storage: createJSONStorage(() => dom.localStorage) });
const initialAppearance = useAppearanceStore.getState().appearance;
const initialUser = useUserStore.getState().user;
let root: Root | undefined;
let container: HTMLDivElement;

function Preview() {
    const skin = useEffectiveSkin();
    return <output data-skin={skin.id} />;
}

async function render() {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
        root!.render(<Preview />);
    });
    return container.querySelector("output")!;
}

async function account(id: string | null) {
    await act(async () => {
        useUserStore.setState({ user: id ? ({ ...initialUser, id, role: "user", status: "active" } as NonNullable<typeof initialUser>) : null });
    });
}

afterEach(async () => {
    if (root)
        await act(async () => {
            root!.unmount();
        });
    root = undefined;
    container?.remove();
    useAppearancePreferencesStore.setState({ byUser: {} });
    useUserStore.setState({ user: initialUser });
    useAppearanceStore.setState({ appearance: initialAppearance });
    dom.localStorage.clear();
});

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

test("ordinary accounts switch real themes without changing site configuration", async () => {
    const siteSkin = { ...DEFAULT_CLASSIC_SKIN, id: "site-custom" };
    const site = { ...initialAppearance, activeSkin: siteSkin };
    useAppearanceStore.setState({ appearance: site });
    await account("creator-a");
    const output = await render();
    expect(output.dataset.skin).toBe("site-custom");
    await act(async () => {
        useAppearancePreferencesStore.getState().update("creator-a", { skinId: "classic" });
    });
    expect(output.dataset.skin).toBe("classic");
    expect(useAppearanceStore.getState().appearance).toBe(site);
    await act(async () => {
        useAppearancePreferencesStore.getState().update("creator-a", { skinId: "longying-ink" });
    });
    expect(output.dataset.skin).toBe("longying-ink");
    await account("creator-b");
    expect(output.dataset.skin).toBe("site-custom");
    await act(async () => {
        useAppearancePreferencesStore.getState().update("creator-b", { skinId: "classic" });
    });
    expect(output.dataset.skin).toBe("classic");
    await account("creator-a");
    expect(output.dataset.skin).toBe("longying-ink");
    await account(null);
    expect(output.dataset.skin).toBe("site-custom");
});

test("preferences survive reload, reset to the site default and reject invalid writes", async () => {
    await account("creator-a");
    useAppearancePreferencesStore.getState().update("creator-a", { skinId: "classic" });
    const serialized = dom.localStorage.getItem("mtdada:personal-appearance");
    expect(serialized).toContain("creator-a");
    useAppearancePreferencesStore.setState({ byUser: {} });
    dom.localStorage.setItem("mtdada:personal-appearance", serialized!);
    await useAppearancePreferencesStore.persist.rehydrate();
    const output = await render();
    expect(output.dataset.skin).toBe("classic");
    expect(() => useAppearancePreferencesStore.getState().update("", { skinId: "classic" })).toThrow();
    expect(() => useAppearancePreferencesStore.getState().update("creator-a", { skinId: "not-installed" })).toThrow();
    await act(async () => {
        useAppearancePreferencesStore.getState().update("creator-a", { skinId: "" });
    });
    expect(output.dataset.skin).toBe(initialAppearance.activeSkin.id);
    expect(useAppearancePreferencesStore.getState().byUser["creator-a"].skinId).toBe("");
});

test("all supported interface languages include the personal appearance controls", () => {
    expect(Object.keys(personalAppearanceMessages)).toHaveLength(SUPPORTED_LOCALES.length);
    for (const messages of Object.values(personalAppearanceMessages)) {
        expect(Object.keys(messages).sort()).toEqual(Object.keys(personalAppearanceMessages["zh-CN"]).sort());
        expect(Object.values(messages).every((message) => message.trim().length > 0)).toBe(true);
    }
});
