import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";

const dom = new Window({ url: "http://localhost/" });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({ window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { useMediaQuery } = await import("../../src/hooks/use-media-query");

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, value] of originals) {
        if (value) Object.defineProperty(globalThis, key, value);
        else Reflect.deleteProperty(globalThis, key);
    }
});

test("breakpoint changes update mounted UI and release old subscriptions", async () => {
    const listeners = new Map<string, Set<() => void>>();
    let width = 1024;
    Object.defineProperty(dom, "matchMedia", {
        configurable: true,
        value: (query: string) => ({
            matches: width <= Number(query.match(/\d+/)?.[0]),
            addEventListener: (_: string, listener: () => void) => {
                if (!listeners.has(query)) listeners.set(query, new Set());
                listeners.get(query)!.add(listener);
            },
            removeEventListener: (_: string, listener: () => void) => listeners.get(query)?.delete(listener),
        }),
    });
    function Probe({ query }: { query: string }) {
        return <output>{useMediaQuery(query) ? "mobile" : "desktop"}</output>;
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
        await act(() => root.render(<Probe query="(max-width: 1023px)" />));
        expect(host.textContent).toBe("desktop");
        await act(() => {
            width = 375;
            listeners.get("(max-width: 1023px)")?.forEach((notify) => notify());
        });
        expect(host.textContent).toBe("mobile");
        await act(() => root.render(<Probe query="(max-width: 320px)" />));
        expect(host.textContent).toBe("desktop");
        expect(listeners.get("(max-width: 1023px)")?.size).toBe(0);
    } finally {
        await act(() => root.unmount());
    }
    expect(listeners.get("(max-width: 320px)")?.size).toBe(0);
});
