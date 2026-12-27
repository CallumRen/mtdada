import { MtdadaNodeContextMenu } from "@/components/mtdada/mtdada-context-menu";
import { MtdadaNodeType, type MtdadaFrameColor, type MtdadaNodeData, type MtdadaNodeTypeId, type MtdadaWorkspaceMode, type ContextMenuState, type Position } from "@/types/mtdada";

type MtdadaAssetCategory = NonNullable<NonNullable<MtdadaNodeData["metadata"]>["assetCategory"]>;

type MtdadaProjectContextMenuProps = {
    menu: ContextMenuState | null;
    node: MtdadaNodeData | null;
    workspaceMode: MtdadaWorkspaceMode;
    isProjectLinked: boolean;
    canUndo: boolean;
    canRedo: boolean;
    canPaste: boolean;
    selectedCount: number;
    screenToMtdada: (clientX: number, clientY: number) => Position;
    onClose: () => void;
    onAddNode: (type: MtdadaNodeTypeId, position: Position) => void;
    onAddFolder: (position: Position) => void;
    onChooseStyle: () => void;
    onOpenPrevis: (position?: Position) => void;
    onUpload: (nodeId: string | undefined, position: Position) => void;
    onOpenAssets: (position: Position) => void;
    onOpenProjectCharacters: (position: Position) => void;
    onOpenPoseLibrary?: (position: Position) => void;
    onUndo: () => void;
    onRedo: () => void;
    onPaste: (position: Position) => void;
    onCopyNode: (nodeId: string) => void;
    onCreateGenerationCopy: (nodeId: string) => void;
    onDuplicate: (nodeId: string) => void;
    onDeleteNode: (nodeId: string) => void;
    onDeleteConnection: (connectionId: string) => void;
    onSaveAsset: (node: MtdadaNodeData) => void;
    onViewMedia: (node: MtdadaNodeData) => void;
    onOpenVersions: (node: MtdadaNodeData) => void;
    onEditText: (node: MtdadaNodeData) => void;
    onOpenDrawing: (node: MtdadaNodeData) => void;
    onGenerateImage: (node: MtdadaNodeData) => void;
    onCopyContent: (node: MtdadaNodeData | null) => void;
    onCopyMediaUrl: (node: MtdadaNodeData | null) => void;
    onUploadToArkPrivateAsset: (node: MtdadaNodeData) => void;
    onSetAssetCategory: (nodeId: string, category: MtdadaAssetCategory) => void;
    onToggleFrame: (node: MtdadaNodeData) => void;
    onSetFrameColor: (nodeId: string, color?: MtdadaFrameColor) => void;
    onSpreadSelection: () => void;
    onCopySelection: () => void;
    onDeleteSelection: () => void;
    onSendToAgent: () => void;
    downloadableSelectionCount: number;
    onDownloadSelection: () => void;
    /** 关联短剧时提供：图片与视频节点可采用到短剧。 */
    onAdoptToDrama?: (node: MtdadaNodeData) => void;
    /** 开放短剧时提供：分镜脚本节点可交给短剧自动制作。 */
    onCreateDramaFromStoryboard?: (node: MtdadaNodeData) => void;
};

export function MtdadaProjectContextMenu({ menu, node, screenToMtdada, ...props }: MtdadaProjectContextMenuProps) {
    const { onAdoptToDrama, onCreateDramaFromStoryboard } = props;
    if (!menu) return null;
    const menuPosition = () => (menu.type === "mtdada" ? menu.position : screenToMtdada(menu.x, menu.y));
    return (
        <MtdadaNodeContextMenu
            menu={menu}
            node={node}
            workspaceMode={props.workspaceMode}
            isProjectLinked={props.isProjectLinked}
            canUndo={props.canUndo}
            canRedo={props.canRedo}
            canPaste={props.canPaste}
            selectedCount={props.selectedCount}
            onClose={props.onClose}
            onAddNode={(type) => {
                if (menu.type === "mtdada") props.onAddNode(type, menu.position);
            }}
            onAddFolder={() => {
                if (menu.type === "mtdada") props.onAddFolder(menu.position);
            }}
            onChooseStyle={props.onChooseStyle}
            onOpenPrevis={props.onOpenPrevis}
            onUpload={() => props.onUpload(menu.type === "node" ? menu.nodeId : undefined, menuPosition())}
            onOpenAssets={() => props.onOpenAssets(menuPosition())}
            onOpenProjectCharacters={() => props.onOpenProjectCharacters(menuPosition())}
            onOpenPoseLibrary={props.onOpenPoseLibrary ? () => props.onOpenPoseLibrary?.(menuPosition()) : undefined}
            onUndo={props.onUndo}
            onRedo={props.onRedo}
            onPaste={() => props.onPaste(menuPosition())}
            onCopyNode={() => {
                if (menu.type === "node") props.onCopyNode(menu.nodeId);
            }}
            onCreateGenerationCopy={() => {
                if (menu.type === "node") props.onCreateGenerationCopy(menu.nodeId);
            }}
            onDuplicate={() => {
                if (menu.type === "node") props.onDuplicate(menu.nodeId);
            }}
            onDelete={() => {
                if (menu.type === "node") props.onDeleteNode(menu.nodeId);
                else if (menu.type === "connection") props.onDeleteConnection(menu.connectionId);
            }}
            onSaveAsset={() => {
                if (node) props.onSaveAsset(node);
            }}
            onViewMedia={() => {
                if (node) props.onViewMedia(node);
            }}
            onOpenVersions={() => {
                if (node) props.onOpenVersions(node);
            }}
            onEditText={() => {
                if (node) props.onEditText(node);
            }}
            onOpenDrawing={() => {
                if (node) props.onOpenDrawing(node);
            }}
            onGenerateImage={() => {
                if (node) props.onGenerateImage(node);
            }}
            onCopyContent={() => props.onCopyContent(node)}
            onCopyMediaUrl={() => props.onCopyMediaUrl(node)}
            onUploadToArkPrivateAsset={() => {
                if (node?.type === MtdadaNodeType.Image) props.onUploadToArkPrivateAsset(node);
            }}
            onSetAssetCategory={(category) => {
                if (menu.type === "node") props.onSetAssetCategory(menu.nodeId, category);
            }}
            onToggleFrame={() => {
                if (node?.type === MtdadaNodeType.Frame) props.onToggleFrame(node);
            }}
            onSetFrameColor={(color) => {
                if (menu.type === "node" && node?.type === MtdadaNodeType.Frame && !node.metadata?.folder) props.onSetFrameColor(menu.nodeId, color);
            }}
            onSpreadSelection={props.onSpreadSelection}
            onCopySelection={props.onCopySelection}
            onDeleteSelection={props.onDeleteSelection}
            onSendToAgent={props.onSendToAgent}
            downloadableSelectionCount={props.downloadableSelectionCount}
            onDownloadSelection={props.onDownloadSelection}
            onAdoptToDrama={onAdoptToDrama && node && (node.type === MtdadaNodeType.Image || node.type === MtdadaNodeType.Video) ? () => onAdoptToDrama(node) : undefined}
            onCreateDramaFromStoryboard={onCreateDramaFromStoryboard && node?.type === MtdadaNodeType.Script ? () => onCreateDramaFromStoryboard(node) : undefined}
        />
    );
}
