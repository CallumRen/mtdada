import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MTDADA_EMPTY_VIEWPORT_NOTICE_DELAY_MS, isMtdadaViewportEmpty, nearestMtdadaNodeToViewport, nextMtdadaEmptyViewportNoticeState, type MtdadaEmptyViewportNoticeState } from "@/lib/mtdada/mtdada-empty-viewport";
import type { MtdadaViewportSize } from "@/lib/mtdada/mtdada-viewport";
import type { MtdadaNodeData, ViewportTransform } from "@/types/mtdada";

type UseMtdadaEmptyViewportNoticeOptions = {
    enabled: boolean;
    nodes: MtdadaNodeData[];
    viewport: ViewportTransform;
    size: MtdadaViewportSize;
    onReturnToNode: (nodeId: string) => void;
};

/**
 * 当前视图看不到任何节点时，停留 0.2 秒后提醒并提供返回最近节点。
 * 视口状态在平移/缩放停下后才提交，快速路过空区不会触发；
 * 视图内出现节点立即收起；手动关闭后本次空视图不再弹。
 */
export function useMtdadaEmptyViewportNotice({ enabled, nodes, viewport, size, onReturnToNode }: UseMtdadaEmptyViewportNoticeOptions) {
    const [state, setState] = useState<MtdadaEmptyViewportNoticeState>("hidden");
    const stateRef = useRef(state);
    stateRef.current = state;

    const empty = enabled && isMtdadaViewportEmpty(nodes, viewport, size);
    const nearestNode = useMemo(() => (empty ? nearestMtdadaNodeToViewport(nodes, viewport, size) : null), [empty, nodes, size, viewport]);

    useEffect(() => {
        if (!empty) {
            setState((current) => nextMtdadaEmptyViewportNoticeState(current, false, false));
            return;
        }
        setState((current) => nextMtdadaEmptyViewportNoticeState(current, true, false));
        if (stateRef.current === "shown" || stateRef.current === "dismissed") return;
        const timer = setTimeout(() => {
            setState((current) => nextMtdadaEmptyViewportNoticeState(current, true, true));
        }, MTDADA_EMPTY_VIEWPORT_NOTICE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [empty, viewport]);

    const dismiss = useCallback(() => setState("dismissed"), []);
    const returnToNearestNode = useCallback(() => {
        if (!nearestNode) return;
        setState("hidden");
        onReturnToNode(nearestNode.id);
    }, [nearestNode, onReturnToNode]);

    return { visible: state === "shown" && Boolean(nearestNode), dismiss, returnToNearestNode };
}
