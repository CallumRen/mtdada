import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { resolveMtdadaAppearance, resolveMtdadaGridColor, type MtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import { resolveMtdadaPointerIntent } from "@/lib/mtdada/mtdada-selection";
import { isDiscreteMtdadaWheel } from "@/lib/mtdada/mtdada-wheel";
import { mtdadaMenuWheelBoundary, mtdadaWheelBelongsToViewport, mtdadaWheelIntentTarget, createMtdadaWheelIntent, isMtdadaPopupTarget, scrollMtdadaMenuWheel } from "@/lib/mtdada/mtdada-wheel-intent";
import type { MtdadaBackgroundMode } from "@/lib/mtdada-theme";
import { applyMtdadaLiveViewport, MTDADA_GRID_BLEED, mtdadaGridMetrics, setMtdadaGestureActive, subscribeMtdadaViewportPreview } from "@/lib/mtdada/mtdada-live-viewport";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import type { ViewportTransform } from "@/types/mtdada";

type MtdadaViewportProps = {
    interactive?: boolean;
    containerRef: React.RefObject<HTMLDivElement | null>;
    viewport: ViewportTransform;
    appearance?: MtdadaAppearance;
    backgroundMode?: MtdadaBackgroundMode;
    onViewportChange: (viewport: ViewportTransform) => void;
    onViewportPreviewChange?: (viewport: ViewportTransform) => void;
    onMtdadaMouseDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
    boxSelectEnabled?: boolean;
    panOverNodes?: boolean;
    referencePicking?: boolean;
    onMtdadaDoubleClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
    onMtdadaDeselect?: () => void;
    onContextMenu?: (event: React.MouseEvent) => void;
    onDrop?: (event: React.DragEvent<HTMLDivElement>) => void;
    onFileDragEnter?: (event: React.DragEvent<HTMLDivElement>) => void;
    onFileDragLeave?: (event: React.DragEvent<HTMLDivElement>) => void;
    onFileDragOver?: (event: React.DragEvent<HTMLDivElement>) => void;
    children: React.ReactNode;
    graphicsLayer?: React.ReactNode;
};

const MTDADA_WHEEL_IGNORE_SELECTOR = "input,textarea,select,[contenteditable]:not([contenteditable='false']),[data-mtdada-no-zoom],[data-mtdada-wheel-scroll]";
const MTDADA_POINTER_IGNORE_SELECTOR = "[data-mtdada-no-zoom],[data-connection-create-menu]";
const MTDADA_INTERNAL_DRAG_SELECTOR = "[data-mtdada-batch-table]";
const WHEEL_ZOOM_DELTA = 72;
const TRACKPAD_PINCH_ZOOM_DELTA = 24;

type TouchPoint = { x: number; y: number };

type PinchState = {
    active: boolean;
    pointerIds: [number, number];
    initialDistance: number;
    worldX: number;
    worldY: number;
    initialScale: number;
};

export function MtdadaViewport({
    interactive = true,
    containerRef,
    viewport,
    appearance,
    backgroundMode = "dots",
    onViewportChange,
    onViewportPreviewChange,
    onMtdadaMouseDown,
    boxSelectEnabled = false,
    panOverNodes = false,
    referencePicking = false,
    onMtdadaDoubleClick,
    onMtdadaDeselect,
    onContextMenu,
    onDrop,
    onFileDragEnter,
    onFileDragLeave,
    onFileDragOver,
    graphicsLayer,
    children,
}: MtdadaViewportProps) {
    const colorTheme = useActiveTheme();
    const resolvedAppearance = resolveMtdadaAppearance(appearance, colorTheme);
    const panState = useRef({
        isPanning: false,
        pointerId: -1,
        button: -1,
        startX: 0,
        startY: 0,
        initialX: 0,
        initialY: 0,
        hasMoved: false,
    });
    const suppressNextContextMenuRef = useRef(false);
    const viewportRef = useRef(viewport);
    const scaleRef = useRef(viewport.k);
    const containerRectRef = useRef<DOMRect | null>(null);
    const frameRef = useRef<number | null>(null);
    const nextViewportRef = useRef<ViewportTransform | null>(null);
    const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastPreviewNotifyRef = useRef(0);
    const interactingRef = useRef(false);
    const touchPointsRef = useRef(new Map<number, TouchPoint>());
    const pinchStateRef = useRef<PinchState>({ active: false, pointerIds: [-1, -1], initialDistance: 1, worldX: 0, worldY: 0, initialScale: viewport.k });
    const wheelIntentRef = useRef(createMtdadaWheelIntent<Element>());
    const spacePressedRef = useRef(false);
    const [isSpacePressed, setIsSpacePressed] = useState(false);
    const [isPanning, setIsPanning] = useState(false);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cancelLongPress = useCallback(() => {
        if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
    }, []);
    useEffect(() => {
        window.addEventListener("blur", cancelLongPress);
        return () => {
            window.removeEventListener("blur", cancelLongPress);
            cancelLongPress();
        };
    }, [cancelLongPress]);

    useLayoutEffect(() => {
        if (interactive) return;
        cancelLongPress();
        const container = containerRef.current;
        for (const id of [panState.current.pointerId, ...touchPointsRef.current.keys()]) {
            if (container?.hasPointerCapture(id)) container.releasePointerCapture(id);
        }
        panState.current.isPanning = false;
        panState.current.button = -1;
        suppressNextContextMenuRef.current = false;
        pinchStateRef.current.active = false;
        touchPointsRef.current.clear();
        interactingRef.current = false;
        if (frameRef.current) cancelAnimationFrame(frameRef.current);
        if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
        frameRef.current = null;
        syncTimerRef.current = null;
        nextViewportRef.current = null;
        setMtdadaGestureActive(container, "mtdadaViewportInteracting", false);
        setIsPanning(false);
        setIsSpacePressed(false);
    }, [interactive, containerRef, cancelLongPress]);

    useLayoutEffect(() => {
        if (interactingRef.current) return;
        viewportRef.current = viewport;
        scaleRef.current = viewport.k;
        applyMtdadaLiveViewport(containerRef.current, viewport);
    }, [containerRef, viewport]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        return subscribeMtdadaViewportPreview(container, (next) => {
            viewportRef.current = next;
            scaleRef.current = next.k;
        });
    }, [containerRef]);

    useEffect(() => {
        const container = containerRef.current;
        return () => {
            if (frameRef.current) cancelAnimationFrame(frameRef.current);
            if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
            setMtdadaGestureActive(container, "mtdadaViewportInteracting", false);
            setMtdadaGestureActive(container, "mtdadaNodeDragging", false);
        };
    }, [containerRef]);

    const syncViewport = useCallback(() => {
        if (interactive) onViewportChange(viewportRef.current);
    }, [interactive, onViewportChange]);

    const scheduleViewportChange = useCallback(
        (next: ViewportTransform, commitAfterIdle = false) => {
            viewportRef.current = next;
            scaleRef.current = next.k;
            onViewportPreviewChange?.(next);
            const container = containerRef.current;
            setMtdadaGestureActive(container, "mtdadaViewportInteracting", true);
            nextViewportRef.current = next;
            if (!frameRef.current)
                frameRef.current = requestAnimationFrame((now) => {
                    frameRef.current = null;
                    const pending = nextViewportRef.current;
                    if (!pending) return;
                    const notify = now - lastPreviewNotifyRef.current >= 32;
                    applyMtdadaLiveViewport(containerRef.current, pending, notify);
                    if (notify) lastPreviewNotifyRef.current = now;
                });
            if (!commitAfterIdle) return;
            if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
            syncTimerRef.current = setTimeout(() => {
                interactingRef.current = false;
                setMtdadaGestureActive(containerRef.current, "mtdadaViewportInteracting", false);
                syncViewport();
                syncTimerRef.current = null;
            }, 120);
        },
        [containerRef, onViewportPreviewChange, syncViewport],
    );

    useEffect(() => {
        if (!interactive) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.code !== "Space") return;
            if (event.target instanceof Element && event.target.closest("input,textarea,select,button,[contenteditable='true']")) return;
            event.preventDefault();
            spacePressedRef.current = true;
            setIsSpacePressed(true);
        };

        const handleKeyUp = (event: KeyboardEvent) => {
            if (event.code !== "Space") return;
            spacePressedRef.current = false;
            setIsSpacePressed(false);
        };

        const handleBlur = () => {
            wheelIntentRef.current.reset();
            spacePressedRef.current = false;
            setIsSpacePressed(false);
        };

        window.addEventListener("keydown", handleKeyDown, true);
        window.addEventListener("keyup", handleKeyUp, true);
        window.addEventListener("blur", handleBlur);
        return () => {
            window.removeEventListener("keydown", handleKeyDown, true);
            window.removeEventListener("keyup", handleKeyUp, true);
            window.removeEventListener("blur", handleBlur);
        };
    }, [interactive]);

    const handleWheel = useCallback(
        (event: WheelEvent) => {
            const container = containerRef.current;
            const target = event.target instanceof Element ? event.target : null;
            if (!container || event.defaultPrevented) return;
            // 鼠标停在节点二级菜单/参数面板或其下拉弹层上时，Ctrl/Cmd+滚轮不缩放画布：
            // 菜单内容可滚则滚菜单，不可滚则无事发生。下拉弹层经 Portal 渲染，不在视口 DOM 内，单独放行拦截。
            if (event.ctrlKey || event.metaKey) {
                const menuBoundary = mtdadaMenuWheelBoundary(target);
                const isNodePanel = menuBoundary?.hasAttribute("data-mtdada-node-panel");
                if (menuBoundary && (!isNodePanel || mtdadaWheelBelongsToViewport(target, container))) {
                    event.preventDefault();
                    scrollMtdadaMenuWheel(menuBoundary, target, wheelDeltaToPixels(event.deltaX, event.deltaMode), wheelDeltaToPixels(event.deltaY, event.deltaMode));
                    return;
                }
            }
            if (!mtdadaWheelBelongsToViewport(target, container)) return;
            if (isMtdadaPopupTarget(target)) return;

            const deltaX = wheelDeltaToPixels(event.deltaX, event.deltaMode);
            const deltaY = wheelDeltaToPixels(event.deltaY, event.deltaMode);
            const absX = Math.abs(deltaX);
            const absY = Math.abs(deltaY);
            const isPinchZoom = event.ctrlKey || event.metaKey;
            const intentTarget = mtdadaWheelIntentTarget(target);
            const forceMtdada = isPinchZoom || event.shiftKey || absX > absY;
            const wheelOwner = wheelIntentRef.current.resolve(intentTarget, event, performance.now(), forceMtdada);
            if (intentTarget && wheelOwner === "scroll") return;
            if (!intentTarget && target?.closest(MTDADA_WHEEL_IGNORE_SELECTOR) && !isPinchZoom) {
                // 普通滚动仍留在既有输入、弹层和滚动面板边界内。
                if (event.shiftKey || absX > absY) event.preventDefault();
                return;
            }

            // 普通滚轮/触控板双指滑动平移画布；仅 Ctrl/Cmd+滚轮与触控板捏合缩放。
            event.preventDefault();
            interactingRef.current = true;
            const current = viewportRef.current;
            const looksLikeMouseWheel = isDiscreteMtdadaWheel(event.deltaY, event.deltaMode);

            if (!isPinchZoom) {
                const panX = event.shiftKey && absX < 1 ? deltaY : deltaX;
                scheduleViewportChange(
                    {
                        x: current.x - panX,
                        y: current.y - (event.shiftKey && absX < 1 ? 0 : deltaY),
                        k: current.k,
                    },
                    true,
                );
                return;
            }

            const rect = containerRectRef.current || container.getBoundingClientRect();
            if (!rect) return;
            const mouseX = event.clientX - rect.left;
            const mouseY = event.clientY - rect.top;
            const zoomDelta = isPinchZoom && !looksLikeMouseWheel ? TRACKPAD_PINCH_ZOOM_DELTA : WHEEL_ZOOM_DELTA;
            const factor = Math.pow(1.1, -deltaY / zoomDelta);
            const newScale = clampScale(current.k * factor);
            const worldX = (mouseX - current.x) / current.k;
            const worldY = (mouseY - current.y) / current.k;

            scheduleViewportChange(
                {
                    x: mouseX - worldX * newScale,
                    y: mouseY - worldY * newScale,
                    k: newScale,
                },
                true,
            );
        },
        [containerRef, scheduleViewportChange],
    );

    const handlePointerDownCapture = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!interactive || event.pointerType !== "touch") return;
        cancelLongPress();
        const target = mtdadaPointerTarget(event);
        if (!target || target.closest("input,textarea,select,button,a[href],[contenteditable='true']")) return;
        touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (touchPointsRef.current.size < 2) return;
        const [[firstId, first], [secondId, second]] = Array.from(touchPointsRef.current.entries());
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(firstId);
        event.currentTarget.setPointerCapture(secondId);
        const rect = containerRectRef.current || event.currentTarget.getBoundingClientRect();
        const current = viewportRef.current;
        const centerX = (first.x + second.x) / 2 - rect.left;
        const centerY = (first.y + second.y) / 2 - rect.top;
        pinchStateRef.current = {
            active: true,
            pointerIds: [firstId, secondId],
            initialDistance: Math.max(Math.hypot(second.x - first.x, second.y - first.y), 1),
            worldX: (centerX - current.x) / current.k,
            worldY: (centerY - current.y) / current.k,
            initialScale: current.k,
        };
        panState.current.isPanning = false;
        interactingRef.current = true;
        setIsPanning(true);
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!interactive) return;
        // 若浏览器没有派发上一次拖动后的 contextmenu，下一次按下时丢弃过期抑制标记。
        suppressNextContextMenuRef.current = false;
        const target = mtdadaPointerTarget(event);
        if (!target) return;
        const isBackgroundClick = panOverNodes || !target.closest("[data-node-id],[data-connection-id]");
        const isTouch = event.pointerType === "touch";

        const pointerIntent = resolveMtdadaPointerIntent({
            altKey: event.altKey,
            background: isBackgroundClick,
            boxSelectEnabled,
            button: event.button,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            pointerType: event.pointerType,
            shiftKey: event.shiftKey,
            spacePressed: spacePressedRef.current,
        });
        if (pointerIntent === "select") {
            if (referencePicking) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            onMtdadaMouseDown?.(event);
            return;
        }

        if (isTouch) {
            if (!isBackgroundClick) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            if (!event.isPrimary) return;
            const current = viewportRef.current;
            interactingRef.current = true;
            panState.current = {
                isPanning: true,
                pointerId: event.pointerId,
                button: event.button,
                startX: event.clientX,
                startY: event.clientY,
                initialX: current.x,
                initialY: current.y,
                hasMoved: false,
            };
            setIsPanning(true);
            if (onMtdadaDoubleClick && !target?.closest("[data-node-id],[data-connection-id],input,textarea,select,button,a[href],[contenteditable='true']")) {
                longPressTimerRef.current = setTimeout(() => {
                    longPressTimerRef.current = null;
                    panState.current.isPanning = false;
                    interactingRef.current = false;
                    setMtdadaGestureActive(containerRef.current, "mtdadaViewportInteracting", false);
                    setIsPanning(false);
                    onMtdadaDoubleClick(event);
                }, 500);
            }
            return;
        }

        if (pointerIntent === "pan") {
            const current = viewportRef.current;
            // 保留右键单击的 contextmenu；右键拖动在移动后由 contextmenu 回调拦截。
            if (event.button !== 2) event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            interactingRef.current = true;
            panState.current = {
                isPanning: true,
                pointerId: event.pointerId,
                button: event.button,
                startX: event.clientX,
                startY: event.clientY,
                initialX: current.x,
                initialY: current.y,
                hasMoved: false,
            };
            setIsPanning(true);
        }
    };

    useEffect(() => {
        if (!interactive) return;
        const handlePointerMove = (event: PointerEvent) => {
            if (event.pointerType === "touch" && touchPointsRef.current.has(event.pointerId)) {
                touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
                const pinch = pinchStateRef.current;
                if (pinch.active) {
                    const first = touchPointsRef.current.get(pinch.pointerIds[0]);
                    const second = touchPointsRef.current.get(pinch.pointerIds[1]);
                    const rect = containerRectRef.current || containerRef.current?.getBoundingClientRect();
                    if (!first || !second || !rect) return;
                    event.preventDefault();
                    const centerX = (first.x + second.x) / 2 - rect.left;
                    const centerY = (first.y + second.y) / 2 - rect.top;
                    const distance = Math.max(Math.hypot(second.x - first.x, second.y - first.y), 1);
                    const scale = clampScale(pinch.initialScale * (distance / pinch.initialDistance));
                    scheduleViewportChange({
                        x: centerX - pinch.worldX * scale,
                        y: centerY - pinch.worldY * scale,
                        k: scale,
                    });
                    return;
                }
            }

            if (!panState.current.isPanning || panState.current.pointerId !== event.pointerId) return;

            const dx = event.clientX - panState.current.startX;
            const dy = event.clientY - panState.current.startY;
            if (Math.hypot(dx, dy) > 8) cancelLongPress();
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                panState.current.hasMoved = true;
                if (panState.current.button === 2) event.preventDefault();
            }
            if (!panState.current.hasMoved) return;

            scheduleViewportChange({
                x: panState.current.initialX + dx,
                y: panState.current.initialY + dy,
                k: scaleRef.current,
            });
        };

        const handlePointerEnd = (event: PointerEvent) => {
            cancelLongPress();
            if (event.pointerType === "touch" && pinchStateRef.current.active && pinchStateRef.current.pointerIds.includes(event.pointerId)) {
                pinchStateRef.current.active = false;
                touchPointsRef.current.clear();
                panState.current.isPanning = false;
                panState.current.pointerId = -1;
                panState.current.button = -1;
                interactingRef.current = false;
                if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
                setMtdadaGestureActive(containerRef.current, "mtdadaViewportInteracting", false);
                syncViewport();
                setIsPanning(false);
                return;
            }

            if (event.pointerType === "touch") touchPointsRef.current.delete(event.pointerId);
            if (!panState.current.isPanning || panState.current.pointerId !== event.pointerId) return;

            const { button, hasMoved } = panState.current;
            if (event.type === "pointerup" && button === 2 && hasMoved) {
                suppressNextContextMenuRef.current = true;
            }
            if (event.type === "pointerup" && button !== 2 && !hasMoved) {
                onMtdadaDeselect?.();
            }
            panState.current.isPanning = false;
            panState.current.pointerId = -1;
            panState.current.button = -1;
            interactingRef.current = false;
            if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
            setMtdadaGestureActive(containerRef.current, "mtdadaViewportInteracting", false);
            // Edge 等浏览器可能先派发 contextmenu；单击不能提交视口并关闭刚打开的菜单。
            if (hasMoved) syncViewport();
            setIsPanning(false);
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerEnd);
        window.addEventListener("pointercancel", handlePointerEnd);
        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerEnd);
            window.removeEventListener("pointercancel", handlePointerEnd);
        };
    }, [interactive, containerRef, onMtdadaDeselect, scheduleViewportChange, syncViewport, cancelLongPress]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container || !interactive) return;
        const updateRect = () => {
            containerRectRef.current = container.getBoundingClientRect();
        };
        const handleWheelPointerMove = (event: PointerEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            const belongs = mtdadaWheelBelongsToViewport(target, container);
            const intentTarget = belongs ? mtdadaWheelIntentTarget(target) : null;
            wheelIntentRef.current.move(intentTarget, event, performance.now());
        };
        updateRect();
        const observer = new ResizeObserver(updateRect);
        observer.observe(container);
        window.addEventListener("resize", updateRect);
        window.addEventListener("pointermove", handleWheelPointerMove, true);
        window.addEventListener("wheel", handleWheel, { passive: false, capture: true });
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", updateRect);
            window.removeEventListener("pointermove", handleWheelPointerMove, true);
            window.removeEventListener("wheel", handleWheel, { capture: true });
        };
    }, [interactive, containerRef, handleWheel]);

    return (
        <div
            ref={containerRef}
            data-mtdada-viewport
            data-mtdada-reference-mode={referencePicking || undefined}
            data-popover-anchor-container
            data-mtdada-pan-state={isSpacePressed || !boxSelectEnabled ? "grab" : undefined}
            className={`relative h-full w-full select-none overflow-clip touch-none ${isSpacePressed || !boxSelectEnabled ? "cursor-grab" : "mtdada-cursor-select"}`}
            style={
                {
                    background: resolvedAppearance.background,
                    overscrollBehavior: "none",
                    "--mtdada-live-scale": viewport.k,
                    "--mtdada-live-inverse-scale": 1 / Math.max(viewport.k, 0.05),
                    "--mtdada-committed-scale": viewport.k,
                } as React.CSSProperties
            }
            onPointerDown={handlePointerDown}
            onPointerDownCapture={handlePointerDownCapture}
            onDoubleClick={(event) => {
                const target = event.target instanceof Element ? event.target : null;
                if (!target?.closest("[data-node-id],[data-connection-id],[data-mtdada-no-zoom]")) onMtdadaDoubleClick?.(event);
            }}
            onContextMenu={(event) => {
                if ("pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch") {
                    event.preventDefault();
                    return;
                }
                const isRightButtonDrag = panState.current.isPanning && panState.current.button === 2 && panState.current.hasMoved;
                if (suppressNextContextMenuRef.current || isRightButtonDrag) {
                    suppressNextContextMenuRef.current = false;
                    event.preventDefault();
                    return;
                }
                onContextMenu?.(event);
            }}
            onDragEnter={(event) => {
                if (isMtdadaInternalDragEvent(event)) {
                    event.preventDefault();
                    onFileDragEnter?.(event);
                    return;
                }
                onFileDragEnter?.(event);
            }}
            onDragLeave={(event) => {
                if (isMtdadaInternalDragEvent(event)) {
                    event.preventDefault();
                    onFileDragLeave?.(event);
                    return;
                }
                onFileDragLeave?.(event);
            }}
            onDragOver={(event) => {
                if (isMtdadaInternalDragEvent(event)) {
                    event.preventDefault();
                    onFileDragOver?.(event);
                    return;
                }
                event.preventDefault();
                onFileDragOver?.(event);
            }}
            onDrop={(event) => {
                if (isMtdadaInternalDragEvent(event)) {
                    event.preventDefault();
                    return;
                }
                onDrop?.(event);
            }}
        >
            <MtdadaGrid appearance={appearance} mode={backgroundMode} viewport={viewport} />
            {graphicsLayer}
            <div data-mtdada-world-layer data-popover-anchor-container className="mtdada-world-layer absolute origin-top-left" style={{ transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0)` }}>
                <div data-mtdada-world-raster-layer data-popover-anchor-container className="mtdada-world-raster-layer absolute origin-top-left">
                    {children}
                </div>
            </div>
            {isPanning ? <div aria-hidden className="absolute inset-0 z-[var(--z-mtdada-overlay)] cursor-grabbing" /> : null}
        </div>
    );
}

function mtdadaPointerTarget(event: React.PointerEvent<HTMLDivElement>) {
    const target = event.target;
    // React Portal 的事件仍会沿组件树冒泡，不能让视口捕获画布外的指针。
    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return null;
    if (isMtdadaPopupTarget(target) || target.closest(MTDADA_POINTER_IGNORE_SELECTOR)) return null;
    return target;
}

function isMtdadaInternalDragEvent(event: React.DragEvent<HTMLDivElement>) {
    const target = event.target instanceof Element ? event.target : null;
    return Boolean(target?.closest(MTDADA_INTERNAL_DRAG_SELECTOR));
}

const MTDADA_GRID_BASE: Record<Exclude<MtdadaBackgroundMode, "blank">, number> = { dots: 24, lines: 32 };

export function MtdadaGrid({ appearance, mode, viewport }: { appearance?: MtdadaAppearance; mode: MtdadaBackgroundMode; viewport: ViewportTransform }) {
    const colorTheme = useActiveTheme();
    const gridColor = resolveMtdadaGridColor(appearance, colorTheme, mode);
    if (mode === "blank") return null;
    const base = MTDADA_GRID_BASE[mode];
    const backgroundImage = mode === "dots" ? `radial-gradient(circle, ${gridColor} 1px, transparent 1.4px)` : `linear-gradient(${gridColor} 1px, transparent 1px), linear-gradient(90deg, ${gridColor} 1px, transparent 1px)`;
    // 首帧和提交后的位置由 render 给出；交互期由 applyMtdadaLiveViewport 直接写 transform，不触发 React。
    const { spacing, offsetX, offsetY } = mtdadaGridMetrics(viewport, base);

    return (
        <div
            data-mtdada-grid-layer
            data-mtdada-grid-base={base}
            aria-hidden
            className="pointer-events-none absolute"
            style={{
                top: -MTDADA_GRID_BLEED,
                left: -MTDADA_GRID_BLEED,
                right: 0,
                bottom: 0,
                backgroundImage,
                backgroundSize: `${spacing}px ${spacing}px`,
                transform: `translate3d(${offsetX}px, ${offsetY}px, 0)`,
                opacity: mode === "dots" ? 0.62 : 0.4,
            }}
        />
    );
}

function wheelDeltaToPixels(delta: number, deltaMode: number) {
    if (deltaMode === 1) return delta * 16;
    if (deltaMode === 2) return delta * 720;
    return delta;
}

function clampScale(scale: number) {
    return Math.min(Math.max(scale, 0.05), 2);
}
