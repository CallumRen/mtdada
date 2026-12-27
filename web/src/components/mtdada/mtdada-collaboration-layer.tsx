import { memo, useEffect, useRef, useState, type RefObject } from "react";
import { Monitor, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { translate } from "@/i18n";
import { subscribeMtdadaGraphicsViewportPreview, subscribeMtdadaNodeDragPreview } from "@/lib/mtdada/mtdada-live-viewport";
import { subscribeMtdadaRealtime, updateMtdadaPresence } from "@/services/mtdada-realtime";
import type { MtdadaRealtimeSnapshot, PresenceNode, PresencePoint } from "@/services/mtdada-realtime-client";
import type { MtdadaNodeData, ViewportTransform } from "@/types/mtdada";
import { createMtdadaPresenceRenderer, type MtdadaPeerIdentity } from "./mtdada-presence-renderer";
import "./mtdada-collaboration-layer.css";

const IGNORE_POINTER = "[data-mtdada-no-zoom],[data-mtdada-wheel-scroll],.ant-modal,.ant-popover,.ant-dropdown,.ant-select-dropdown,.ant-picker-dropdown";

export const MtdadaCollaborationLayer = memo(function MtdadaCollaborationLayer({
    mtdadaId,
    enabled,
    containerRef,
    nodesRef,
    viewportRef,
}: {
    mtdadaId: string;
    enabled: boolean;
    containerRef: RefObject<HTMLDivElement | null>;
    nodesRef: RefObject<MtdadaNodeData[]>;
    viewportRef: RefObject<ViewportTransform>;
}) {
    const { t } = useTranslation();
    const [members, setMembers] = useState<MtdadaPeerIdentity[]>([]);
    const graphicsRef = useRef<HTMLDivElement>(null);
    const detailsRef = useRef<HTMLDetailsElement>(null);

    useEffect(() => {
        if (!enabled || !containerRef.current || !graphicsRef.current) return;
        const container = containerRef.current;
        setMembers((current) => (current.length ? [] : current));
        const renderer = createMtdadaPresenceRenderer(graphicsRef.current);
        let membership = "";
        let identities: MtdadaPeerIdentity[] = [];
        let latest: MtdadaRealtimeSnapshot = { connected: false, selfId: null, peers: [] };
        let viewport = viewportRef.current;
        let cursor: PresencePoint | null = null;
        let drag: PresenceNode[] | null = null;
        let bounds: DOMRect | undefined;
        let frame: number | undefined;
        let stopTracking: (() => void) | undefined;

        const paint = () => {
            frame = undefined;
            renderer.render(latest, identities, viewport, bounds);
        };
        const requestPaint = () => {
            if (frame === undefined) frame = requestAnimationFrame(paint);
        };
        const publish = (immediate = false) => updateMtdadaPresence(mtdadaId, cursor, drag, immediate);
        const clear = () => {
            if (cursor || drag) {
                cursor = null;
                drag = null;
                publish(true);
            }
        };

        const track = () => {
            // Layout is measured only on entry/resize/scroll, never on pointer or viewport frames.
            const measure = () => {
                bounds = container.getBoundingClientRect();
                requestPaint();
            };
            measure();
            let indexedNodes: MtdadaNodeData[] | undefined;
            let byId = new Map<string, MtdadaNodeData>();
            const pointer = (event: PointerEvent) => {
                const target = event.target instanceof Element ? event.target : null;
                if (target?.closest(IGNORE_POINTER)) {
                    if (cursor) {
                        cursor = null;
                        publish();
                    }
                    return;
                }
                const view = viewportRef.current;
                cursor = { x: (event.clientX - bounds!.left - view.x) / view.k, y: (event.clientY - bounds!.top - view.y) / view.k };
                publish();
            };
            const outside = (event: PointerEvent) => {
                if (drag && !container.contains(event.target as Node)) pointer(event);
            };
            const leave = () => {
                if (cursor) {
                    cursor = null;
                    publish(true);
                }
            };
            const visibility = () => {
                if (document.hidden) clear();
            };
            const unsubscribeDrag = subscribeMtdadaNodeDragPreview(container, (preview) => {
                if (preview && indexedNodes !== nodesRef.current) {
                    indexedNodes = nodesRef.current;
                    byId = new Map(indexedNodes.map((node) => [node.id, node]));
                }
                drag = preview
                    ? [...preview.nodeIds].slice(0, 100).flatMap((id) => {
                          const node = byId.get(id);
                          return node && node.width > 0 && node.height > 0 ? [{ id, x: node.position.x + preview.x, y: node.position.y + preview.y, width: node.width, height: node.height }] : [];
                      })
                    : null;
                publish(!preview);
            });
            const unsubscribeViewport = subscribeMtdadaGraphicsViewportPreview(container, (view) => {
                viewport = view;
                requestPaint();
            });
            const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
            resize?.observe(container);
            container.addEventListener("pointermove", pointer, { capture: true, passive: true });
            container.addEventListener("pointerleave", leave);
            window.addEventListener("pointermove", outside, { passive: true });
            window.addEventListener("resize", measure, { passive: true });
            // Mtdada scroll notifications are synthetic viewport events, not layout changes.
            const scroll = (event: Event) => {
                if (event.target !== container) measure();
            };
            window.addEventListener("scroll", scroll, { capture: true, passive: true });
            window.addEventListener("blur", clear);
            window.addEventListener("pointercancel", clear);
            document.addEventListener("visibilitychange", visibility);
            return () => {
                clear();
                resize?.disconnect();
                unsubscribeDrag();
                unsubscribeViewport();
                container.removeEventListener("pointermove", pointer, true);
                container.removeEventListener("pointerleave", leave);
                window.removeEventListener("pointermove", outside);
                window.removeEventListener("resize", measure);
                window.removeEventListener("scroll", scroll, true);
                window.removeEventListener("blur", clear);
                window.removeEventListener("pointercancel", clear);
                document.removeEventListener("visibilitychange", visibility);
            };
        };

        const unsubscribe = subscribeMtdadaRealtime(mtdadaId, (snapshot) => {
            latest = snapshot;
            const remote = snapshot.peers.filter((peer) => peer.id !== snapshot.selfId);
            const nextMembership = snapshot.connected && remote.length ? JSON.stringify([snapshot.selfId, ...snapshot.peers.map((peer) => `${peer.id}:${peer.number}`).sort()]) : "";
            if (membership !== nextMembership) {
                membership = nextMembership;
                identities = nextMembership
                    ? snapshot.peers.map((peer) => ({ id: peer.id, number: peer.number, label: translate("mtdadaA.collaboration.deviceLabel", { number: peer.number }), self: peer.id === snapshot.selfId })).sort((a, b) => a.number - b.number)
                    : [];
                setMembers(identities);
            }
            if (nextMembership && !stopTracking) {
                viewport = viewportRef.current;
                stopTracking = track();
            } else if (!nextMembership && stopTracking) {
                stopTracking();
                stopTracking = undefined;
            }
            if (nextMembership) requestPaint();
            else {
                if (frame !== undefined) cancelAnimationFrame(frame);
                frame = undefined;
                renderer.clear();
            }
        });
        return () => {
            stopTracking?.();
            unsubscribe();
            if (frame !== undefined) cancelAnimationFrame(frame);
            renderer.clear();
        };
    }, [mtdadaId, enabled, containerRef, nodesRef, viewportRef]);

    useEffect(() => {
        if (members.length < 2) return;
        const close = (event: PointerEvent) => {
            if (detailsRef.current?.open && !detailsRef.current.contains(event.target as Node)) detailsRef.current.open = false;
        };
        document.addEventListener("pointerdown", close, true);
        return () => document.removeEventListener("pointerdown", close, true);
    }, [members.length]);

    if (!enabled) return null;
    return (
        <div className="mtdada-collaboration-layer" data-mtdada-collaboration>
            <div ref={graphicsRef} className="mtdada-collaboration-graphics" aria-hidden="true" />
            {members.length > 1 ? (
                <details
                    ref={detailsRef}
                    className="mtdada-collaboration-members"
                    data-mtdada-no-zoom
                    onKeyDown={(event) => {
                        if (event.key === "Escape" && detailsRef.current?.open) {
                            event.stopPropagation();
                            detailsRef.current.open = false;
                            detailsRef.current.querySelector("summary")?.focus();
                        }
                    }}
                >
                    <summary aria-label={t("mtdadaA.collaboration.summaryLabel", { count: members.length })}>
                        <Monitor size={14} aria-hidden="true" />
                        <span className="mtdada-collaboration-member-dots" aria-hidden="true">
                            {members
                                .filter((member) => !member.self)
                                .slice(0, 3)
                                .map((member) => (
                                    <i key={member.id} className={`mtdada-collaboration-device--${((member.number - 1) % 6) + 1}`} />
                                ))}
                        </span>
                        <span>{t("mtdadaA.collaboration.online", { count: members.length })}</span>
                        <ChevronDown size={12} aria-hidden="true" />
                    </summary>
                    <div className="mtdada-collaboration-member-panel">
                        <div className="mtdada-collaboration-member-heading">{t("mtdadaA.collaboration.heading")}</div>
                        <ul aria-label={t("mtdadaA.collaboration.devicesList")}>
                            {members.map((member) => (
                                <li key={member.id} data-device-number={member.number} className={`mtdada-collaboration-device--${((member.number - 1) % 6) + 1}`}>
                                    <span className="mtdada-collaboration-member-avatar">{member.number}</span>
                                    <span>{member.label}</span>
                                    <small>{member.self ? t("mtdadaA.collaboration.thisWindow") : t("mtdadaA.collaboration.onlineBadge")}</small>
                                </li>
                            ))}
                        </ul>
                    </div>
                </details>
            ) : null}
        </div>
    );
});
