import { useTranslation } from "react-i18next";
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { Link2 } from "lucide-react";
import { MTDADA_CONNECTION_STROKE_WIDTH, mtdadaThemes } from "@/lib/mtdada-theme";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";

import { mtdadaConnectionPath, MtdadaConnectionBeam, ConnectionPath } from "@/components/mtdada/mtdada-connections";
import { MtdadaFrameNode } from "@/components/mtdada/mtdada-frame-node";
import { MtdadaNode } from "@/components/mtdada/mtdada-node";
import type { MtdadaReferencePickState } from "@/components/mtdada/mtdada-reference-picker";
import { useMtdadaVisualNode } from "@/components/mtdada/mtdada-node-resize-motion";
import type { MtdadaConnectionApproach } from "@/lib/mtdada/mtdada-connection-tilt";
import { MTDADA_SCREEN_CONTROL_SCALE, registerMtdadaScreenControl } from "@/lib/mtdada/mtdada-live-viewport";
import type { MtdadaBatchConnectionPreview } from "@/lib/mtdada/mtdada-batch-connection";
import { batchCellAnchor, BATCH_COLUMN_HEADER_HEIGHT, BATCH_TABLE_HEADER_HEIGHT, parseBatchCellHandle, type BatchScroll } from "@/lib/mtdada/mtdada-batch-references";
import { sortMtdadaNodesByStackOrder, type MtdadaNodeStackOrder } from "@/lib/mtdada/mtdada-node-stack-order";
import type { MtdadaResourceReference } from "@/lib/mtdada/mtdada-resource-references";
import { isFrameNode } from "@/lib/mtdada/mtdada-frame";
import { MTDADA_BATCH_PREVIEW_LIMIT, type MtdadaNodeRenderLOD } from "@/lib/mtdada/mtdada-node-lod";
import type { MtdadaSpatialBounds } from "@/lib/mtdada/mtdada-spatial-index";
import { useMtdadaProgressiveNodeMount } from "./use-mtdada-progressive-node-mount";
import type { MtdadaDisplayConnection, MtdadaFolderStyle, MtdadaFolderTheme, MtdadaNodeData, Position, SelectionBox } from "@/types/mtdada";

type DragPreview = { x: number; y: number; nodeIds: Set<string> } | null;
type NodeBounds = { left: number; top: number; width: number; height: number; count: number } | null;

type MtdadaProjectWorldLayersProps = {
    projectId: string;
    viewportScale: number;
    connectionLayerBounds: { left: number; top: number; width: number; height: number };
    displayConnections: MtdadaDisplayConnection[];
    selectedConnectionId: string | null;
    selectedConnectionIds?: Set<string>;
    relatedConnectionIds: Set<string>;
    scriptScrollTopById: Record<string, number>;
    batchScrollById?: Record<string, BatchScroll>;
    connectionTargetNodeId: string | null;
    isConnecting: boolean;
    connectionApproach: MtdadaConnectionApproach;
    nodeById: Map<string, MtdadaNodeData>;
    /** 视口内与缓冲区候选节点；屏外部分由本层分帧挂载。 */
    candidateNodes: MtdadaNodeData[];
    gestureNodes: MtdadaNodeData[];
    immediateRenderNodeIds: Set<string>;
    renderViewBounds: MtdadaSpatialBounds;
    nodeRenderLODById: Map<string, MtdadaNodeRenderLOD>;
    nodeStackOrder: MtdadaNodeStackOrder;
    frameChildrenById: Map<string, MtdadaNodeData[]>;
    linkedFolderPreviewNodesById: Map<string, MtdadaNodeData[]>;
    dragPreview: DragPreview;
    selectedNodeIds: Set<string>;
    frameDropTargetId: string | null;
    relatedNodeIds: Set<string>;
    activeNodeId: string | null;
    selectionBox: SelectionBox | null;
    batchChildCountById: Map<string, number>;
    collapsingBatchIds: Set<string>;
    openingBatchIds: Set<string>;
    batchMotionById: Map<string, { x: number; y: number; index: number }>;
    showImageInfo: boolean;
    resourceReferenceByNodeId: Map<string, MtdadaResourceReference>;
    referencePickStates?: ReadonlyMap<string, MtdadaReferencePickState>;
    onPickReference?: (nodeId: string) => void;
    mentionReferencesByNodeId: Map<string, MtdadaResourceReference[]>;
    mediaEffectsDisabledNodeId?: string | null;
    selectedNodeBounds: NodeBounds;
    batchSourceNodeIds: string[];
    batchConnectionPreview: MtdadaBatchConnectionPreview | null;
    isNodeDragging: boolean;
    selectionBoundsElementRef: RefObject<HTMLDivElement | null>;
    renderMtdadaNodeContent: (node: MtdadaNodeData) => ReactNode;
    onConnectionSelect: (connectionId: string) => void;
    onConnectionDelete: (connectionId: string) => void;
    onConnectionContextMenu: (event: ReactMouseEvent<SVGPathElement>, connectionId: string) => void;
    onNodeMouseDown: (event: ReactMouseEvent, nodeId: string) => void;
    onNodeHoverStart: (nodeId: string) => void;
    onNodeHoverEnd: (nodeId: string) => void;
    onConnectStart: (event: ReactPointerEvent, nodeId: string, handleType: "source" | "target", handleId?: string, anchorRatio?: number) => void;
    onNodeResize: (nodeId: string, width: number, height: number, position?: Position) => void;
    onToggleFrame: (nodeId: string) => void;
    onFolderStyleChange: (nodeId: string, style: MtdadaFolderStyle) => void;
    onFolderThemeChange: (nodeId: string, theme: MtdadaFolderTheme) => void;
    onNodeTitleChange: (nodeId: string, title: string) => void;
    onNodeContextMenu: (event: ReactMouseEvent, nodeId: string) => void;
    onNodeContentChange: (nodeId: string, content: string) => void;
    onToggleBatch: (nodeId: string) => void;
    onSetBatchPrimary: (node: MtdadaNodeData) => void;
    onRetry: (node: MtdadaNodeData) => void;
    onReloadResource: (node: MtdadaNodeData) => void;
    onOpenTaskDetails: (node: MtdadaNodeData) => void;
    onViewImage: (node: MtdadaNodeData) => void;
    onReplaceMedia: (node: MtdadaNodeData) => void;
    onOpenTextEditor: (node: MtdadaNodeData) => void;
    onOpenPrevis: (node: MtdadaNodeData) => void;
    onOpenDrawing: (node: MtdadaNodeData) => void;
    onStartBatchConnection: (event: ReactPointerEvent, sourceNodeIds: string[]) => void;
};

const EMPTY_RESOURCE_REFERENCES: MtdadaResourceReference[] = [];
const EMPTY_MTDADA_NODES: MtdadaNodeData[] = [];

export const MtdadaProjectWorldLayers = memo(function MtdadaProjectWorldLayers(props: MtdadaProjectWorldLayersProps) {
    const { viewportScale } = props;
    const [activeMediaNodeId, setActiveMediaNodeId] = useState<string | null>(null);
    useEffect(() => {
        if (activeMediaNodeId && !props.nodeById.has(activeMediaNodeId)) setActiveMediaNodeId(null);
    }, [activeMediaNodeId, props.nodeById]);
    const mountedNodes = useMtdadaProgressiveNodeMount(props.candidateNodes, props.immediateRenderNodeIds, props.renderViewBounds);
    const gestureIds = useMemo(() => new Set(props.gestureNodes.map((node) => node.id)), [props.gestureNodes]);
    const visibleNodes = useMemo(() => {
        if (!props.gestureNodes.length) return mountedNodes;
        const mountedIds = new Set(mountedNodes.map((node) => node.id));
        return [...mountedNodes, ...props.gestureNodes.filter((node) => !mountedIds.has(node.id))];
    }, [mountedNodes, props.gestureNodes]);
    const orderedVisibleNodes = useMemo(
        () => [
            ...visibleNodes.filter(isFrameNode),
            ...sortMtdadaNodesByStackOrder(
                visibleNodes.filter((node) => !isFrameNode(node)),
                props.nodeStackOrder,
            ),
        ],
        [props.nodeStackOrder, visibleNodes],
    );
    const batchPreviewsRef = useRef(new Map<string, MtdadaNodeData[]>());
    const batchPreviews = useMemo(() => {
        const previous = batchPreviewsRef.current;
        const next = new Map(
            visibleNodes
                .filter((node) => node.metadata?.isBatchRoot)
                .map((node): [string, MtdadaNodeData[]] => {
                    const children: MtdadaNodeData[] = [];
                    for (const id of node.metadata?.batchChildIds || []) {
                        if (id === node.metadata?.primaryImageId) continue;
                        const child = props.nodeById.get(id);
                        if (child?.metadata?.batchRootId === node.id) children.push(child);
                        if (children.length === MTDADA_BATCH_PREVIEW_LIMIT) break;
                    }
                    // 子图对象未变时沿用旧数组，避免挂载/视口变化让所有批次封面重渲染。
                    const current = previous.get(node.id);
                    return [node.id, current && current.length === children.length && children.every((child, index) => child === current[index]) ? current : children];
                }),
        );
        batchPreviewsRef.current = next;
        return next;
    }, [visibleNodes, props.nodeById]);
    const framePreviewNodes = (node: MtdadaNodeData) => {
        const assetFolderId = node.metadata?.folder?.assetFolderId;
        if (assetFolderId) return props.linkedFolderPreviewNodesById.get(assetFolderId) || EMPTY_MTDADA_NODES;
        const localChildren = props.frameChildrenById.get(node.id) || EMPTY_MTDADA_NODES;
        if (localChildren.length) return localChildren;
        return EMPTY_MTDADA_NODES;
    };
    return (
        <>
            <svg
                className="absolute overflow-visible"
                viewBox={`${props.connectionLayerBounds.left} ${props.connectionLayerBounds.top} ${props.connectionLayerBounds.width} ${props.connectionLayerBounds.height}`}
                style={{ left: props.connectionLayerBounds.left, top: props.connectionLayerBounds.top, width: props.connectionLayerBounds.width, height: props.connectionLayerBounds.height, pointerEvents: "none", zIndex: 0 }}
            >
                {!props.referencePickStates &&
                    props.displayConnections.map(({ connection, from, to }) => (
                        <ConnectionPath
                            key={connection.id}
                            connection={connection}
                            from={from}
                            to={to}
                            fromScrollTop={props.scriptScrollTopById[from.id] || 0}
                            toScrollTop={props.scriptScrollTopById[to.id] || 0}
                            fromBatchScroll={props.batchScrollById?.[from.id]}
                            toBatchScroll={props.batchScrollById?.[to.id]}
                            active={props.selectedConnectionId === connection.id || props.selectedConnectionIds?.has(connection.id) || props.relatedConnectionIds.has(connection.id)}
                            selected={props.selectedConnectionId === connection.id || props.selectedConnectionIds?.has(connection.id)}
                            visualMode="hover-only"
                            // 拖动预览由 Leafer 图形层逐帧同步；隐藏这层静态 SVG 描边，避免两套位置叠出残影。
                            hideVisual={props.isNodeDragging}
                            onSelect={() => props.onConnectionSelect(connection.id)}
                            onDelete={() => props.onConnectionDelete(connection.id)}
                            onContextMenu={(event) => props.onConnectionContextMenu(event, connection.id)}
                        />
                    ))}
            </svg>

            {orderedVisibleNodes.map((node) =>
                isFrameNode(node) ? (
                    <MtdadaFrameNode
                        key={node.id}
                        data={node}
                        renderLOD={gestureIds.has(node.id) ? "preview" : props.nodeRenderLODById.get(node.id) || "full"}
                        dragOffset={props.dragPreview?.nodeIds.has(node.id) ? props.dragPreview : undefined}
                        childNodes={framePreviewNodes(node)}
                        scale={viewportScale}
                        isSelected={props.selectedNodeIds.has(node.id)}
                        isDropTarget={props.frameDropTargetId === node.id}
                        onMouseDown={props.onNodeMouseDown}
                        onResize={props.onNodeResize}
                        onToggleCollapsed={props.onToggleFrame}
                        onFolderStyleChange={props.onFolderStyleChange}
                        onFolderThemeChange={props.onFolderThemeChange}
                        onTitleChange={props.onNodeTitleChange}
                        onContextMenu={props.onNodeContextMenu}
                    />
                ) : (
                    <MtdadaNode
                        key={node.id}
                        data={node}
                        renderLOD={gestureIds.has(node.id) ? "preview" : props.nodeRenderLODById.get(node.id) || "full"}
                        dragOffset={props.dragPreview?.nodeIds.has(node.id) ? props.dragPreview : undefined}
                        scale={viewportScale}
                        isSelected={props.selectedNodeIds.has(node.id)}
                        mediaActive={activeMediaNodeId === node.id}
                        onMediaPlayRequest={setActiveMediaNodeId}
                        isRelated={props.relatedNodeIds.has(node.id)}
                        isFocusRelated={props.activeNodeId === node.id}
                        isConnectionTarget={props.connectionTargetNodeId === node.id || props.batchConnectionPreview?.targetNodeId === node.id}
                        isConnecting={props.isConnecting}
                        hideConnectionRails={props.selectedNodeIds.size > 1}
                        connectionApproach={props.connectionApproach?.nodeId === node.id ? props.connectionApproach.point : undefined}
                        forceInputMounted={Boolean(props.batchConnectionPreview)}
                        batchCount={props.batchChildCountById.get(node.id) || 0}
                        batchExpanded={Boolean(node.metadata?.imageBatchExpanded)}
                        batchPreviewNodes={batchPreviews.get(node.id)}
                        batchClosing={Boolean(node.metadata?.batchRootId && props.collapsingBatchIds.has(node.metadata.batchRootId))}
                        batchOpening={props.openingBatchIds.has(node.metadata?.batchRootId || node.id)}
                        batchRecovering={props.collapsingBatchIds.has(node.id)}
                        batchPrimary={Boolean(node.metadata?.batchRootId && props.nodeById.get(node.metadata.batchRootId)?.metadata?.primaryImageId === node.id)}
                        batchMotion={props.batchMotionById.get(node.id)}
                        showImageInfo={props.showImageInfo}
                        disableMediaEffects={props.mediaEffectsDisabledNodeId === node.id}
                        resourceLabel={props.resourceReferenceByNodeId.get(node.id)}
                        referencePickState={props.referencePickStates?.get(node.id)}
                        onPickReference={props.onPickReference}
                        mentionReferences={props.mentionReferencesByNodeId.get(node.id) || EMPTY_RESOURCE_REFERENCES}
                        renderNodeContent={props.renderMtdadaNodeContent}
                        drawingProjectId={props.projectId}
                        onMouseDown={props.onNodeMouseDown}
                        onHoverStart={props.onNodeHoverStart}
                        onHoverEnd={props.onNodeHoverEnd}
                        onConnectStart={props.onConnectStart}
                        onResize={props.onNodeResize}
                        onTitleChange={props.onNodeTitleChange}
                        onContentChange={props.onNodeContentChange}
                        onToggleBatch={props.onToggleBatch}
                        onSetBatchPrimary={props.onSetBatchPrimary}
                        onRetry={props.onRetry}
                        onReloadResource={props.onReloadResource}
                        onOpenTaskDetails={props.onOpenTaskDetails}
                        onViewImage={props.onViewImage}
                        onReplaceMedia={props.onReplaceMedia}
                        onOpenTextEditor={props.onOpenTextEditor}
                        onOpenPrevis={props.onOpenPrevis}
                        onOpenDrawing={props.onOpenDrawing}
                        onContextMenu={props.onNodeContextMenu}
                    />
                ),
            )}

            {!props.referencePickStates && !props.isNodeDragging ? <BatchConnectionTails {...props} /> : null}

            {!props.referencePickStates && props.selectedNodeBounds && !props.selectionBox ? (
                <div
                    ref={props.selectionBoundsElementRef}
                    data-mtdada-selection-bounds
                    className="pointer-events-none absolute z-[var(--z-panel-floating)] rounded-xl"
                    style={{
                        left: props.selectedNodeBounds.left - 12 / viewportScale,
                        top: props.selectedNodeBounds.top - 12 / viewportScale,
                        width: props.selectedNodeBounds.width + 24 / viewportScale,
                        height: props.selectedNodeBounds.height + 24 / viewportScale,
                    }}
                >
                    {props.batchSourceNodeIds.length > 0 ? (
                        <BatchConnectionHandle count={props.batchSourceNodeIds.length} active={Boolean(props.batchConnectionPreview)} onPointerDown={(event) => props.onStartBatchConnection(event, props.batchSourceNodeIds)} />
                    ) : null}
                </div>
            ) : null}
        </>
    );
});

/** 表内终段覆盖节点底色，但不接收鼠标，避免细线阻挡格子与提示词。 */
const BatchConnectionTails = memo(function BatchConnectionTails(props: MtdadaProjectWorldLayersProps) {
    const groups = new Map<string, MtdadaDisplayConnection[]>();
    for (const item of props.displayConnections) {
        if (!parseBatchCellHandle(item.connection.toHandleId)) continue;
        const items = groups.get(item.to.id) || [];
        items.push(item);
        groups.set(item.to.id, items);
    }
    return (
        <>
            {Array.from(groups, ([tableId, items]) => {
                const node = props.nodeById.get(tableId);
                if (!node) return null;
                const top = node.position.y + BATCH_TABLE_HEADER_HEIGHT + BATCH_COLUMN_HEADER_HEIGHT;
                const height = Math.max(0, node.height - BATCH_TABLE_HEADER_HEIGHT - BATCH_COLUMN_HEADER_HEIGHT);
                const scroll = props.batchScrollById?.[tableId];
                return (
                    <svg
                        key={tableId}
                        data-batch-cell-connections={tableId}
                        className="pointer-events-none absolute overflow-hidden"
                        viewBox={`${node.position.x} ${top} ${node.width} ${height}`}
                        style={{ left: node.position.x, top, width: node.width, height, zIndex: "var(--z-node-active)" }}
                    >
                        {items.map((item) => (
                            <BatchConnectionTail
                                key={item.connection.id}
                                item={item}
                                top={top}
                                scroll={scroll}
                                fromScrollTop={props.scriptScrollTopById[item.from.id] || 0}
                                fromBatchScroll={props.batchScrollById?.[item.from.id]}
                                active={props.selectedConnectionId === item.connection.id || props.selectedConnectionIds?.has(item.connection.id) || props.relatedConnectionIds.has(item.connection.id)}
                            />
                        ))}
                    </svg>
                );
            })}
        </>
    );
});

function BatchConnectionTail({ item, top, scroll, fromScrollTop, fromBatchScroll, active }: { item: MtdadaDisplayConnection; top: number; scroll?: BatchScroll; fromScrollTop: number; fromBatchScroll?: BatchScroll; active: boolean }) {
    const { t } = useTranslation();
    const theme = mtdadaThemes[useActiveTheme()];
    const from = useMtdadaVisualNode(item.from);
    const to = useMtdadaVisualNode(item.to);
    const cell = batchCellAnchor(to, item.connection.toHandleId, scroll);
    if (!cell) return null;
    const path = mtdadaConnectionPath(item.connection, from, to, fromScrollTop, 0, fromBatchScroll, scroll);
    return (
        <g>
            <path d={path.pathD} fill="none" stroke={theme.connection.stroke} strokeWidth={MTDADA_CONNECTION_STROKE_WIDTH} strokeOpacity={0.8} vectorEffect="non-scaling-stroke" />
            {active ? <MtdadaConnectionBeam pathD={path.pathD} color={theme.connection.beam} /> : null}
            <circle cx={cell.x} cy={cell.y} r={3} fill={theme.connection.beam} fillOpacity={active ? 1 : 0.65} />
            {active && cell.clipped ? (
                <text x={cell.x + 8} y={cell.y <= top + 8 ? cell.y + 15 : cell.y - 8} fill="var(--foreground)" fontSize={12}>
                    {t("mtdadaPage.worldLayers.scrollToView", { label: cell.label })}
                </text>
            ) : null}
        </g>
    );
}

function BatchConnectionHandle({ count, active, onPointerDown }: { count: number; active: boolean; onPointerDown: (event: ReactPointerEvent) => void }) {
    const { t } = useTranslation();
    const buttonStyle: CSSProperties = {
        right: 0,
        top: "50%",
        width: 30,
        height: 30,
        transform: `${MTDADA_SCREEN_CONTROL_SCALE} translateX(18px)`,
        background: active ? "var(--workspace-accent)" : "var(--workspace-surface-strong)",
        borderColor: active ? "var(--workspace-accent)" : "var(--workspace-border)",
        color: active ? "var(--workspace-accent-foreground)" : "var(--foreground)",
    };
    return (
        <button
            ref={registerMtdadaScreenControl}
            type="button"
            data-mtdada-no-zoom
            data-icon-only
            className="pointer-events-auto absolute grid -translate-y-1/2 translate-x-1/2 place-items-center rounded-full border shadow-md transition-opacity duration-150 hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            style={buttonStyle}
            title={t("mtdadaPage.worldLayers.batchConnect", { count })}
            aria-label={t("mtdadaPage.worldLayers.batchConnect", { count })}
            onPointerDown={onPointerDown}
        >
            <Link2 size={14} strokeWidth={2} />
            <span className="sr-only">{t("mtdadaPage.worldLayers.connectNodes", { count })}</span>
        </button>
    );
}
