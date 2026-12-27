import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";

import type { PublicMtdadaShareProject } from "../src/services/api/mtdada-share";
import { MtdadaNodeType } from "../src/types/mtdada";

const dom = new Window({ url: "http://localhost/" });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    SVGElement: dom.SVGElement,
    ShadowRoot: dom.ShadowRoot,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const { App } = await import("antd");
const { ReadOnlyMtdadaStage } = await import("../src/components/mtdada/read-only-mtdada-stage");

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, value] of originals) {
        if (value) Object.defineProperty(globalThis, key, value);
        else Reflect.deleteProperty(globalThis, key);
    }
});

test("模板预览按布局尺寸缩放居中，弹窗入场动画不影响结果", async () => {
    const prototype = dom.HTMLElement.prototype;
    const { clientWidth, clientHeight } = Object.getOwnPropertyDescriptors(prototype);
    const isMtdada = (element: HTMLElement) => element.matches("[data-mtdada-viewport][data-popover-anchor-container]");
    Object.defineProperties(prototype, {
        clientWidth: {
            ...clientWidth,
            get(this: HTMLElement) {
                return isMtdada(this) ? 1200 : 0;
            },
        },
        clientHeight: {
            ...clientHeight,
            get(this: HTMLElement) {
                return isMtdada(this) ? 720 : 0;
            },
        },
        getBoundingClientRect: {
            configurable: true,
            value(this: HTMLElement) {
                return isMtdada(this) ? new dom.DOMRect(0, 0, 240, 144) : new dom.DOMRect();
            },
        },
    });

    const project: PublicMtdadaShareProject = {
        id: "template",
        title: "画布模板",
        createdAt: "",
        updatedAt: "",
        nodes: [-100, 500].map((coordinate) => ({
            id: String(coordinate),
            type: MtdadaNodeType.Image,
            title: "图片",
            position: { x: coordinate, y: coordinate },
            width: 400,
            height: 400,
        })),
        connections: [],
        chatSessions: [],
        activeChatId: null,
        backgroundMode: "dots",
        showImageInfo: false,
        viewport: { x: 0, y: 0, k: 0.1 },
        previsScenes: [],
    };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
        await act(async () => {
            root.render(
                <App>
                    <ReadOnlyMtdadaStage project={project} autoFit />
                </App>,
            );
        });
        await act(async () => new Promise<void>((resolve) => dom.requestAnimationFrame(() => resolve())));

        const mtdada = host.querySelector<HTMLElement>("[data-mtdada-viewport][data-popover-anchor-container]")!;
        expect(mtdada.style.getPropertyValue("--mtdada-committed-scale")).toBe("0.6");
        expect(mtdada.querySelector<HTMLElement>("[data-mtdada-world-layer]")?.style.transform).toBe("translate3d(360px, 120px, 0) scale(1)");
    } finally {
        await act(async () => root.unmount());
        host.remove();
        Object.defineProperties(prototype, { clientWidth, clientHeight });
        Reflect.deleteProperty(prototype, "getBoundingClientRect");
    }
});
