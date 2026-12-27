import { LocateFixed, X } from "lucide-react";

import { MtdadaOverlayLayerContainer } from "./mtdada-overlay-layer";
import "./mtdada-empty-viewport-notice.css";

/** 空视图提醒浮层：复用画布 pill 样式，带返回最近节点与关闭。 */
export function MtdadaEmptyViewportNotice({ onReturnToNearestNode, onDismiss }: { onReturnToNearestNode: () => void; onDismiss: () => void }) {
    return (
        <MtdadaOverlayLayerContainer
            overlayId="empty-viewport-notice"
            fallbackZIndex="var(--z-panel)"
            className="mtdada-empty-viewport-notice absolute left-1/2 top-[var(--mtdada-inset-y)] -translate-x-1/2"
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <div className="mtdada-empty-viewport-pill" role="status">
                <span>当前视图没有节点</span>
                <button type="button" className="mtdada-empty-viewport-return" onClick={onReturnToNearestNode}>
                    <LocateFixed size={14} />
                    返回最近节点
                </button>
                <button type="button" className="mtdada-empty-viewport-close" aria-label="关闭提醒" onClick={onDismiss}>
                    <X size={14} />
                </button>
            </div>
        </MtdadaOverlayLayerContainer>
    );
}
