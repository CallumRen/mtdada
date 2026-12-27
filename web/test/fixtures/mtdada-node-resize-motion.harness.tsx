import { afterAll, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { MtdadaNodeData } from "../../src/types/mtdada";

const dom = new Window({ url: "http://localhost/" });
const preference = Object.assign(new dom.EventTarget(), { matches: false });
dom.matchMedia = (() => preference) as typeof dom.matchMedia;
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    Element: dom.Element,
    Node: dom.Node,
    HTMLElement: dom.HTMLElement,
    SVGElement: dom.SVGElement,
    CSS: dom.CSS,
    localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    CustomEvent: dom.CustomEvent,
    Event: dom.Event,
    PointerEvent: dom.PointerEvent,
    Document: dom.Document,
    ShadowRoot: dom.ShadowRoot,
    CSSStyleSheet: dom.CSSStyleSheet,
    HTMLMediaElement: dom.HTMLMediaElement,
    HTMLVideoElement: dom.HTMLVideoElement,
    HTMLAudioElement: dom.HTMLAudioElement,
    customElements: dom.customElements,
    screen: dom.screen,
    IntersectionObserver: dom.IntersectionObserver,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: class {
        observe() {}
        disconnect() {}
    },
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
})) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const animations: Array<{ update: (progress: number) => void; complete: () => void; stopped: boolean }> = [];
mock.module("motion", () => ({
    animate: (_from: number, _to: number, options: { onUpdate: (progress: number) => void; onComplete: () => void }) => {
        const animation = { update: options.onUpdate, complete: options.onComplete, stopped: false };
        animations.push(animation);
        return {
            stop: () => {
                animation.stopped = true;
            },
        };
    },
}));

const { act, Profiler } = await import("react");
const { createRoot } = await import("react-dom/client");
const { MtdadaNode } = await import("../../src/components/mtdada/mtdada-node");
const { ConnectionPath, mtdadaConnectionPath } = await import("../../src/components/mtdada/mtdada-connections");
const { MtdadaNodeResizeMotionProvider } = await import("../../src/components/mtdada/mtdada-node-resize-motion");
const { applyNodeConfigPatch } = await import("../../src/lib/mtdada/mtdada-project-domain");
const { MtdadaNodeType } = await import("../../src/types/mtdada");

afterAll(() => {
    dom.happyDOM.abort();
    for (const [key, value] of originals) {
        if (value) Object.defineProperty(globalThis, key, value);
        else Reflect.deleteProperty(globalThis, key);
    }
});

const noop = () => {};
const target: MtdadaNodeData = { id: "target", type: MtdadaNodeType.Image, title: "目标", position: { x: 1300, y: 200 }, width: 520, height: 520 };
const connection = { id: "connection", fromNodeId: "image", toNodeId: target.id };

test("真实节点 DOM 与 SVG 连线同步；中断、禁用动效和卸载清理", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    let node: MtdadaNodeData = { id: "image", type: MtdadaNodeType.Image, title: "图片", position: { x: 100, y: 200 }, width: 520, height: 520, metadata: { size: "1:1" } };
    let contentRenders = 0;
    const recordContentRender = () => {
        contentRenders++;
    };
    const render = () =>
        root.render(
            <MtdadaNodeResizeMotionProvider nodes={[node]}>
                <Profiler id="node-content" onRender={recordContentRender}>
                    <MtdadaNode
                        data={node}
                        scale={0.5}
                        isSelected
                        isRelated={false}
                        isFocusRelated={false}
                        isConnectionTarget={false}
                        showImageInfo={false}
                        onMouseDown={noop}
                        onHoverStart={noop}
                        onHoverEnd={noop}
                        onConnectStart={noop}
                        onResize={noop}
                        onContentChange={noop}
                        onContextMenu={noop}
                    />
                </Profiler>
                <svg>
                    <ConnectionPath connection={connection} from={node} to={target} active={false} onSelect={noop} />
                </svg>
            </MtdadaNodeResizeMotionProvider>,
        );
    const box = () => host.querySelector<HTMLElement>("[data-node-id=image]")!;
    const path = () => host.querySelector("[data-connection-id=connection]")!.getAttribute("d");
    try {
        await act(async () => render());
        node = applyNodeConfigPatch(node, { size: "16:9" });
        await act(async () => render());
        expect(box().style.width).toBe("520px");
        const rendersBeforeFrame = contentRenders;
        expect(rendersBeforeFrame).toBeGreaterThan(0);
        await act(async () => animations[0].update(0.5));
        const display: MtdadaNodeData = { ...node, width: 620, height: 462.5, position: { x: 50, y: 228.75 } };
        expect(box().style.width).toBe(`${display.width}px`);
        expect(box().style.height).toBe(`${display.height}px`);
        expect(box().style.transform).toBe(`translate(${display.position.x}px, ${display.position.y}px)`);
        expect(path()).toBe(mtdadaConnectionPath(connection, display, target).pathD);
        expect(contentRenders).toBe(rendersBeforeFrame);

        node = applyNodeConfigPatch(node, { size: "9:16" });
        await act(async () => render());
        expect(animations[0].stopped).toBe(true);
        expect(box().style.width).toBe(`${display.width}px`);
        await act(async () => box().dispatchEvent(new dom.PointerEvent("pointerdown", { bubbles: true, button: 0 })));
        expect(animations[1].stopped).toBe(true);
        expect(box().style.width).toBe(`${node.width}px`);
        expect(path()).toBe(mtdadaConnectionPath(connection, node, target).pathD);

        node = applyNodeConfigPatch(node, { size: "1:1" });
        await act(async () => render());
        await act(async () => {
            preference.matches = true;
            preference.dispatchEvent(new dom.Event("change"));
        });
        expect(animations[2].stopped).toBe(true);
        expect(box().style.width).toBe(`${node.width}px`);
        node = applyNodeConfigPatch(node, { size: "16:9" });
        await act(async () => render());
        expect(animations).toHaveLength(3);

        await act(async () => {
            preference.matches = false;
            preference.dispatchEvent(new dom.Event("change"));
        });
        node = applyNodeConfigPatch(node, { size: "9:16" });
        await act(async () => render());
        expect(animations).toHaveLength(4);
        await act(async () => {
            document.documentElement.classList.add("no-motion");
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        expect(animations[3].stopped).toBe(true);
        expect(box().style.width).toBe(`${node.width}px`);
        await act(async () => {
            document.documentElement.classList.remove("no-motion");
            await new Promise((resolve) => setTimeout(resolve, 10));
        });
        node = applyNodeConfigPatch(node, { size: "1:1" });
        await act(async () => render());
        await act(async () => root.unmount());
        expect(animations[4].stopped).toBe(true);
    } finally {
        if (host.childNodes.length) await act(async () => root.unmount());
        host.remove();
    }
});
