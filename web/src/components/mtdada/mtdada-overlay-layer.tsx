import { createContext, useCallback, useContext, useMemo, useState, type MouseEventHandler, type PointerEventHandler, type ReactNode, type WheelEventHandler } from "react";

type MtdadaOverlayLayerContextValue = {
    activeOverlayId: string | null;
    bringToFront: (overlayId: string) => void;
};

const MtdadaOverlayLayerContext = createContext<MtdadaOverlayLayerContextValue | null>(null);

export function MtdadaOverlayLayerProvider({ children }: { children: ReactNode }) {
    const [activeOverlayId, setActiveOverlayId] = useState<string | null>(null);
    const bringToFront = useCallback((overlayId: string) => {
        setActiveOverlayId((current) => (current === overlayId ? current : overlayId));
    }, []);
    const value = useMemo(() => ({ activeOverlayId, bringToFront }), [activeOverlayId, bringToFront]);

    return <MtdadaOverlayLayerContext.Provider value={value}>{children}</MtdadaOverlayLayerContext.Provider>;
}

export function useMtdadaOverlayLayer(overlayId: string, fallbackZIndex: string) {
    const context = useContext(MtdadaOverlayLayerContext);
    const bringToFrontFromContext = context?.bringToFront;
    const bringToFront = useCallback(() => bringToFrontFromContext?.(overlayId), [bringToFrontFromContext, overlayId]);
    const zIndex = context?.activeOverlayId === overlayId ? "var(--z-mtdada-overlay-active)" : fallbackZIndex;

    return { bringToFront, zIndex };
}

export function MtdadaOverlayLayerContainer({
    overlayId,
    fallbackZIndex,
    className,
    children,
    onMouseDown,
    onPointerDown,
    onWheel,
}: {
    overlayId: string;
    fallbackZIndex: string;
    className?: string;
    children: ReactNode;
    onMouseDown?: MouseEventHandler<HTMLDivElement>;
    onPointerDown?: PointerEventHandler<HTMLDivElement>;
    onWheel?: WheelEventHandler<HTMLDivElement>;
}) {
    const { bringToFront, zIndex } = useMtdadaOverlayLayer(overlayId, fallbackZIndex);

    return (
        <div data-mtdada-no-zoom className={className} style={{ zIndex }} onPointerDownCapture={bringToFront} onFocusCapture={bringToFront} onMouseDown={onMouseDown} onPointerDown={onPointerDown} onWheel={onWheel}>
            {children}
        </div>
    );
}
