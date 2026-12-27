import { workspacePath, workspaceTeamId } from "@/lib/workspace-routes";
import { useMtdadaTransferAccess } from "@/hooks/use-mtdada-transfer-access";
import { MtdadaWorkspacePanel } from "@/components/mtdada/mtdada-workspace-panel";
import { MtdadaGestureRenderWindow } from "./mtdada-gesture-render-window";
import { MtdadaNodeResizeMotionProvider } from "@/components/mtdada/mtdada-node-resize-motion";
import "@/lib/plugins/builtin/ai-art-critique";
import "@/lib/plugins/builtin/media-conversion";
import { useMtdadaImageLayerGroups } from "./use-mtdada-image-layer-groups";
import { useMtdadaImageLayerMaterials } from "./use-mtdada-image-layer-materials";
import { isMtdadaNodeGenerating } from "@/lib/mtdada/mtdada-node-task-state";
import { createMtdadaStateWriter } from "@/lib/mtdada/mtdada-editor-state";
import { canCancelGenerationTask } from "@/lib/generation-task-display";
import { generationErrorMessage } from "@/lib/generation-error";
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, MouseEvent as ReactMouseEvent, SetStateAction } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { loadAssetsForUse, saveRemoteUserDataNow } from "@/services/user-data-sync";
import { mtdadaAssetHandoffIds } from "@/lib/mtdada/mtdada-asset-handoff";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { createMtdadaGenerationLiveProjectAdapter, registerMtdadaGenerationLiveProject } from "@/services/mtdada-generation-consumer";
import { getActiveUserScope } from "@/lib/user-scope";
import { getResource, getResourceAccess, resolveResourceAccessURL, resourceFileUrl, resourceIdFromStorageKey, syncResourceToArkPrivateAsset } from "@/services/api/resources";
import { uploadImage } from "@/services/image-storage";
import { imageMetadata } from "@/lib/mtdada/mtdada-generation-task-sync";
import copyToClipboard from "copy-to-clipboard";
import { saveAs } from "file-saver";
import { serializeSrtEntries } from "@/lib/timeline/srt-parser";
import { nanoid } from "nanoid";
import { mtdadaAppearanceBaseTheme, mtdadaAppearanceForTheme, DEFAULT_MTDADA_BACKGROUND_MODE, normalizeMtdadaAppearance, resolveMtdadaAppearance, writeMtdadaAppearanceDefault, type MtdadaAppearance } from "@/lib/mtdada/mtdada-appearance";
import { mtdadaThemes, type MtdadaBackgroundMode } from "@/lib/mtdada-theme";
import { filterMtdadaDisplayConnections, persistMtdadaHideNodeConnections, readMtdadaHideNodeConnections } from "@/lib/mtdada/mtdada-connection-visibility";
import { summarizeMtdadaContext } from "@/lib/mtdada/mtdada-context-summary";
import { refreshMtdadaCharacterReferenceNodes } from "@/lib/mtdada/mtdada-character-reference";
import { flushAssetStorePersistence, useAssetStore, type ImageAsset } from "@/stores/use-asset-store";
import { flushMtdadaStorePersistence, useMtdadaStore } from "@/stores/mtdada/use-mtdada-store";
import { ensureMtdadaNodeAsset } from "@/services/project-asset-sync";
import { useMtdadaThemeStore, useMtdadaThemeScope } from "@/stores/mtdada/use-mtdada-theme-store";
import { useUserStore } from "@/stores/use-user-store";
import { App, Button } from "antd";
import { ArrowLeftRight, X } from "lucide-react";
import { AppModal } from "@/components/ui/product/app-modal";
import { getNodeSpec } from "@/constant/mtdada";
import { MtdadaConfigComposer } from "@/components/mtdada/mtdada-config-composer";
import { MtdadaConfigNodePanel } from "@/components/mtdada/mtdada-config-node-panel";
import { MtdadaActiveTaskPanel } from "@/components/mtdada/mtdada-active-task-panel";
import { MtdadaDramaSidebar } from "@/components/mtdada/mtdada-drama-sidebar";
import { MtdadaDramaAdoptModal } from "@/components/mtdada/mtdada-drama-adopt-modal";
import { mtdadaStoryboardToDramaSource } from "@/lib/mtdada/drama-mtdada-projection";
import { MtdadaProjectAssetModal } from "@/components/mtdada/mtdada-project-asset-modal";
import { MtdadaCharacterLibraryModal } from "@/components/mtdada/mtdada-character-library-modal";
import { MtdadaPoseLibraryModal } from "@/components/mtdada/mtdada-pose-library-modal";
import { MtdadaCharacterReferenceNodeContent } from "@/components/mtdada/mtdada-character-reference-node";
import { MtdadaCharacterReferenceModal } from "@/components/mtdada/mtdada-character-reference-modal";
import { WorkspaceState } from "@/components/layout/workspace-state";
import { resolveProjectMtdadaStyle } from "@/components/mtdada/mtdada-style-picker-modal";
import { createStyleProfileSnapshot, resolveStyleProfile, serializeStyleProfile } from "@/lib/mtdada/style-profile";
import { MtdadaNodeToolbar, MtdadaNodeInfoModal } from "@/components/mtdada/mtdada-node-toolbar";
import { MtdadaMediaVersionModal } from "@/components/mtdada/mtdada-media-version-modal";
import { MtdadaVideoFrameDialog } from "@/components/mtdada/mtdada-video-frame-dialog";
import { MtdadaVideoSegmentDialog } from "@/components/mtdada/mtdada-video-segment-dialog";
import { MtdadaVideoEnhanceDialog } from "@/components/mtdada/mtdada-video-enhance-dialog";
import { MtdadaVideoDepthDialog } from "@/components/mtdada/mtdada-video-depth-dialog";
import { listVideoProcessingModels } from "@/lib/mtdada/mtdada-video-processing";
import { MtdadaNodeAnglePanel } from "@/components/mtdada/mtdada-node-angle-dialog";
import { MtdadaNodeLightingPanel } from "@/components/mtdada/mtdada-node-lighting-dialog";
import { MtdadaNodeSearchModal } from "@/components/mtdada/mtdada-node-search-modal";
import { MtdadaStylePickerModal } from "@/components/mtdada/mtdada-style-picker-modal";
import { MtdadaFileDropOverlay } from "@/components/mtdada/mtdada-file-drop-overlay";
import { MtdadaUploadModal } from "@/components/mtdada/mtdada-upload-modal";
import { MtdadaPanoramaConfigModal } from "@/components/mtdada/mtdada-panorama-config-modal";
import { MtdadaViewport } from "@/components/mtdada/mtdada-viewport";
import { MtdadaCollaborationLayer } from "@/components/mtdada/mtdada-collaboration-layer";
import { Minimap } from "@/components/mtdada/mtdada-mini-map";
import { MtdadaNodePromptPanel, type MtdadaNodeGenerationMode } from "@/components/mtdada/mtdada-node-prompt-panel";
import { MtdadaReferencePickerBar, type MtdadaReferencePickState } from "@/components/mtdada/mtdada-reference-picker";
import { MtdadaVideoDraftActions } from "@/components/mtdada/mtdada-video-draft-actions";
import { handleListGenerate } from "./list-mode-generator";
import { MtdadaToolbar } from "@/components/mtdada/mtdada-toolbar";
import { useMtdadaCreateCommands } from "@/components/mtdada/use-mtdada-create-commands";
import { AssetPickerModal, assetPickerSelectionToInsertPayloads, type InsertAssetPayload } from "@/components/mtdada/asset-picker-modal";
import { getProject, listCharacters, type ProjectAsset } from "@/services/api/projects";
import { MtdadaZoomControls } from "@/components/mtdada/mtdada-zoom-controls";
import { MtdadaEmptyViewportNotice } from "@/components/mtdada/mtdada-empty-viewport-notice";
import { persistMtdadaAgentCameraFollow, readMtdadaAgentCameraFollow } from "@/lib/mtdada/mtdada-agent-camera-follow";
import { MtdadaShareModal } from "@/components/mtdada/mtdada-share-modal";
import { MtdadaScriptEditor, MtdadaScriptNodeContent } from "@/components/mtdada/mtdada-script-node";
import { StoryboardAssetPickerModal } from "@/components/mtdada/storyboard-asset-picker-modal";
import { bindingForConnectedNode, replaceStoryboardRowAssets, storyboardRowReferenceNodeIds } from "@/lib/mtdada/mtdada-storyboard-materializer";
import { normalizeStoryboardAssetBindings } from "@/lib/mtdada/mtdada-storyboard-assets";
import { normalizeAssetCategory } from "@/lib/asset-category";
import { MtdadaBatchTableNodeContent } from "@/components/mtdada/mtdada-batch-table-node";
import { BatchGenerationSettingsDialog } from "@/components/mtdada/batch-generation-settings-dialog";
import { promoteLegacyBatchTableSize } from "@/lib/mtdada/mtdada-batch-table";
import { filterBatchCellConnections, reconcileBatchCellConnections, syncBatchColumnReferences, type BatchScroll } from "@/lib/mtdada/mtdada-batch-references";
import { useMtdadaBatchReferences } from "./use-mtdada-batch-references";
import { useMtdadaImageRotation } from "./use-mtdada-image-rotation";
import { useMtdadaAudioStem } from "./use-mtdada-audio-stem";
import { MtdadaAudioStemDialog } from "@/components/mtdada/mtdada-audio-stem-dialog";
import { MtdadaAudioStemTask } from "@/components/mtdada/mtdada-audio-stem-task";
import { storyboardMinNodeHeight } from "@/lib/mtdada/mtdada-storyboard-layout";
import { MtdadaPrevisNodePanel } from "@/components/mtdada/previs/mtdada-previs-node-panel";
import { useFocusMode } from "@/hooks/use-focus-mode";
import { mtdadaReferenceCycleNodeIds, mtdadaResourceMentionConfigId, mtdadaResourceMentionReceiverId, connectMtdadaResourceMention, getDisallowedMtdadaReferenceTypes, isMtdadaReferenceTypeAllowed } from "@/lib/mtdada/mtdada-resource-mention";
import { writeMtdadaNodePrompt } from "@/lib/mtdada/mtdada-node-prompt";
import {
    applyMtdadaConnectionPromptSync,
    buildMtdadaAgentMentionReferences,
    mtdadaResourceMentionToken,
    buildMtdadaNodeMentionReferenceMap,
    buildMtdadaResourceReferences,
    getContextResourceNodes,
    normalizeMtdadaNodeMentionTokens,
    reorderMtdadaResourceConnections,
    replaceMtdadaReferenceMentions,
    type MtdadaResourceReference,
} from "@/lib/mtdada/mtdada-resource-references";
import { buildImageToPrevisAgentPrompt, buildImageToPrevisDisplayText } from "@/lib/mtdada/image-to-previs-agent";
import type { CloudAgentMessagePresentation } from "@/services/cloud-agent-conversations";
import { MtdadaConnectionCreateMenu, MtdadaNodePanelOverlay } from "@/components/mtdada/mtdada-workspace-overlays";
import { MtdadaOverlayLayerContainer, MtdadaOverlayLayerProvider } from "@/components/mtdada/mtdada-overlay-layer";
import { MtdadaLeaferGraphicsLayer } from "@/components/mtdada/mtdada-leafer-graphics-layer";
import {
    MtdadaDramaEmptyState,
    MtdadaFreeformEmptyState,
    MtdadaLinkedProjectEmptyState,
    MtdadaShortDramaEmptyState,
    MtdadaShortDramaGuide,
    MtdadaStoryInputNodeContent,
    MtdadaStylePlaceholderNodeContent,
} from "@/components/mtdada/mtdada-short-drama-entry";
import { resolveMtdadaEmptyStateKind } from "@/lib/mtdada/mtdada-starter";
import { failedImageBatchChildren, markImageBatchRetrying, reconcileImageBatchRoot, restoreUnsubmittedImageBatchChild } from "@/lib/mtdada/mtdada-image-batch-retry";
import { cinematicStoryboardColumns, createMtdadaNode, getInputSummary, isHiddenBatchChild } from "@/lib/mtdada/mtdada-project-domain";
import { buildVideoRemakeDraft } from "@/lib/mtdada/mtdada-video-remake";
import { findAvailableGenerationGroupPosition } from "@/lib/mtdada/mtdada-generation-layout";
import { COLLAGE_MAX_IMAGES } from "@/lib/mtdada/mtdada-collage";
import { IMAGE_NODE_MAX_SIZE } from "@/lib/mtdada/mtdada-node-size";
import { bindStoryboardKeyframes, storyboardKeyframeTime, storyboardRowsFromBatchTable } from "@/lib/mtdada/mtdada-batch-storyboard";
import { stampMtdadaNodeChanges, updateMtdadaNode, updateMtdadaNodes } from "@/lib/mtdada/mtdada-node-timestamps";
import { mtdadaAssetHandoffAttempt, finalizeMtdadaAssetHandoff, uninsertedMtdadaAssetHandoffPayloads } from "@/lib/mtdada/mtdada-asset-handoff";
import { expandBatchSourceNodeIds } from "@/lib/mtdada/mtdada-batch-connection";
import { isFrameNode } from "@/lib/mtdada/mtdada-frame";
import { deriveStoryboardPipelineProgress } from "@/lib/mtdada/mtdada-storyboard-progress";
import { MtdadaOperationChangeToast, MtdadaUploadStatusToast } from "./mtdada-project-feedback";
import { getGenerationCount, videoDraftFinalResolutions } from "@/lib/mtdada/mtdada-project-generation";
import { mtdadaReferenceImageDimensions } from "@/lib/mtdada/mtdada-reference-image-size";
import { cancelGenerationTask } from "@/services/api/task-center";
import { MtdadaProjectHeading, MtdadaTopBar, type MtdadaProjectView } from "./mtdada-project-top-bar";
import { useMtdadaTransferStore } from "@/stores/mtdada/use-mtdada-transfer-store";
import { createMtdadaTransferHistory } from "@/lib/mtdada/mtdada-transfer-history";
import { MtdadaAssetView } from "@/components/mtdada/mtdada-asset-view";
import type { MtdadaAssetVersion } from "@/lib/mtdada/mtdada-asset-catalog";
import { canDownloadMtdadaNodeMedia } from "@/lib/mtdada/mtdada-media-download";
import { MtdadaSyncStatus } from "./mtdada-sync-status";
import { MtdadaFocusModeBar } from "@/components/mtdada/mtdada-focus-mode-bar";
import { MtdadaProjectContextMenu } from "./mtdada-project-context-menu";
import { MtdadaProjectMediaDialogs } from "./mtdada-project-media-dialogs";
import { MtdadaImageCollageDialog } from "./mtdada-image-collage-dialog";
import { MtdadaProjectSelectionToolbar } from "./mtdada-project-selection-toolbar";
import { MtdadaProjectStatusDialogs } from "./mtdada-project-status-dialogs";
import { MtdadaProjectWorldLayers } from "./mtdada-project-world-layers";
import { MtdadaNodeActionContext, type MtdadaNodeActionContextValue } from "@/components/mtdada/mtdada-node-action-context";
import { bringMtdadaNodeToFront, type MtdadaNodeStackOrder } from "@/lib/mtdada/mtdada-node-stack-order";
import { AiArtCritiqueModal } from "@/components/mtdada/art-critique/ai-art-critique-modal";
import { MtdadaNodeGraphContext, type MtdadaNodeGraphContextValue } from "@/components/mtdada/mtdada-node-graph-context";
import { MtdadaRefreshShell } from "./mtdada-refresh-shell";
import { mtdadaNodeCanResyncTask } from "@/lib/mtdada/mtdada-task-state";
import type { MtdadaImageEmotionPayload } from "@/components/mtdada/mtdada-node-emotion-panel";
import { MtdadaEmotionWorkspace } from "@/components/mtdada/mtdada-emotion-workspace";
import { removeMtdadaDrawing } from "@/lib/mtdada/mtdada-drawing-storage";
import { useMtdadaConnectionController } from "./use-mtdada-connection-controller";
import { useMtdadaOperationHistory } from "./use-mtdada-operation-history";
import { useMtdadaAssistantVisibility } from "./use-mtdada-assistant-visibility";
import { useGlobalAgentStore, type AgentInsertedNode } from "@/stores/use-global-agent-store";
import { useMtdadaActiveTasks } from "./use-mtdada-active-tasks";
import { useMtdadaStyleWorkflow } from "./use-mtdada-style-workflow";
import { useMtdadaPrevis } from "./use-mtdada-previs";
import { useMtdadaGeneration } from "./use-mtdada-generation";
import { useMtdadaVideoDraftRecovery } from "./use-mtdada-video-draft-recovery";
import { useMtdadaGenerationBatches } from "./use-mtdada-generation-batches";
import { useMtdadaBatchTable } from "./use-mtdada-batch-table";
import { useMtdadaGenerationExecutor, type MtdadaNodeGenerationOptions } from "./use-mtdada-generation-executor";
import { useMtdadaGenerationRetry } from "./use-mtdada-generation-retry";
import { useMtdadaHistory } from "./use-mtdada-history";
import { useMtdadaKeyboard } from "./use-mtdada-keyboard";
import { useMtdadaMediaTools } from "./use-mtdada-media-tools";
import { useMtdadaNodeEditor } from "./use-mtdada-node-editor";
import { useMtdadaNodeOperations } from "./use-mtdada-node-operations";
import { useMtdadaProjectLifecycle } from "./use-mtdada-project-lifecycle";
import { applyMtdadaImport } from "./mtdada-import-save";
import { waitForMtdadaSync } from "@/lib/mtdada/sync-recovery";
import { useMtdadaRenderModel } from "./use-mtdada-render-model";
import { useMtdadaSelectionController } from "./use-mtdada-selection-controller";
import { useMtdadaShortDrama } from "./use-mtdada-short-drama";
import { useMtdadaDrama, type UseMtdadaDramaInput } from "./use-mtdada-drama";
import { useMtdadaStoryboard } from "./use-mtdada-storyboard";
import { useMtdadaUpload } from "./use-mtdada-upload";
import { useMtdadaProjectAssetPicker } from "./use-mtdada-project-asset-picker";
import { useMtdadaViewportController } from "./use-mtdada-viewport-controller";
import { useMtdadaEmptyViewportNotice } from "./use-mtdada-empty-viewport-notice";
import { isNodeHiddenByCollapsedFrame } from "@/lib/mtdada/mtdada-frame";
import "./mtdada-agent-focus.css";
import {
    MtdadaNodeType,
    type MtdadaAssistantSession,
    type MtdadaConnection,
    type MtdadaFolderStyle,
    type MtdadaFolderTheme,
    type MtdadaNodeData,
    type MtdadaNodeMetadata,
    type StoryboardColumn,
    type StoryboardShotCount,
    type StoryboardShotDuration,
    type MtdadaWorkspaceMode,
    type MtdadaToolMode,
    type ContextMenuState,
    type Position,
    type ViewportTransform,
} from "@/types/mtdada";
import { ART_CRITIQUE_NODE_TYPE } from "@/lib/art-critique/contracts";
import { copyImageToSystemClipboard } from "./mtdada-clipboard";

const MtdadaDrawingEditorModal = lazy(() => import("@/components/mtdada/mtdada-drawing-editor-modal").then((module) => ({ default: module.MtdadaDrawingEditorModal })));

const MtdadaTextEditorModal = lazy(() => import("@/components/mtdada/mtdada-text-editor-modal").then((module) => ({ default: module.MtdadaTextEditorModal })));

const LibTVImportDialog = lazy(() => import("./components/libtv-import-dialog").then((module) => ({ default: module.LibTVImportDialog })));

const TapNowImportDialog = lazy(() => import("./components/tapnow-import-dialog").then((module) => ({ default: module.TapNowImportDialog })));

const JimengImportDialog = lazy(() => import("./components/jimeng-import-dialog").then((module) => ({ default: module.JimengImportDialog })));

const MtdadaImageCompareModal = lazy(() => import("@/components/mtdada/mtdada-image-compare-modal").then((module) => ({ default: module.MtdadaImageCompareModal })));

const NODE_STATUS_SUCCESS = "success" as const;
const EMPTY_RESOURCE_REFERENCES: MtdadaResourceReference[] = [];

function visibleGenerationBatch(node: MtdadaNodeData) {
    const batches = node.metadata?.generationBatches || [];
    for (let index = batches.length - 1; index >= 0; index -= 1) {
        if (batches[index].status === "queued" || batches[index].status === "running") return batches[index];
    }
    return batches.at(-1);
}

export default function MtdadaPage() {
    const { id } = useParams<{ id: string }>();
    useMtdadaThemeScope();
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted) return <MtdadaRefreshShell />;

    return <MtdadaViewportPage key={id} />;
}

function MtdadaViewportPage() {
    const transferAccess = useMtdadaTransferAccess();
    // 命令式确认必须走 App.useApp().modal；静态 Modal.confirm 拿不到主题和 App 上下文。
    const { message, modal } = App.useApp();
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const params = useParams<{ id: string }>();
    const [searchParams, setSearchParams] = useSearchParams();
    const projectId = params.id || "";
    const mtdadaStorageScope = getActiveUserScope();
    const containerRef = useRef<HTMLDivElement>(null);
    const didInitialCenterRef = useRef(false);
    const assetHandoffRef = useRef("");

    const effectiveConfig = useEffectiveConfig();
    const assets = useAssetStore((state) => state.assets);
    const assetsHydrated = useAssetStore((state) => state.hydrated);
    const cleanupAssetImages = useAssetStore((state) => state.cleanupImages);
    const colorTheme = useMtdadaThemeStore((state) => state.theme);
    const setTheme = useMtdadaThemeStore((state) => state.setTheme);
    const theme = mtdadaThemes[colorTheme];
    const defaultDrawingEngine = useUserStore((state) => state.drawingEngine.defaultEngine);
    const shortDramaEnabled = useUserStore((state) => state.features.shortDramaEnabled) && !workspaceTeamId;
    const previsOnboardingScope = useUserStore((state) => state.user?.id?.trim() || "");
    const nodesRef = useRef<MtdadaNodeData[]>([]);
    const [nodes, setNodesState] = useState<MtdadaNodeData[]>([]);
    const setNodes = useMemo(() => createMtdadaStateWriter(nodesRef, setNodesState, stampMtdadaNodeChanges), []);
    const [nodeStackOrder, setNodeStackOrder] = useState<MtdadaNodeStackOrder>([]);
    const bringNodeToFront = useCallback((nodeId: string) => {
        setNodeStackOrder((current) => bringMtdadaNodeToFront(current, nodeId));
    }, []);
    const [connections, setConnectionsState] = useState<MtdadaConnection[]>([]);
    const connectionsRef = useRef<MtdadaConnection[]>([]);
    const setConnections = useMemo(() => createMtdadaStateWriter(connectionsRef, setConnectionsState), []);
    const [chatSessions, setChatSessions] = useState<MtdadaAssistantSession[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);
    const [viewport, setViewport] = useState<ViewportTransform>({ x: 0, y: 0, k: 1 });
    const [size, setSize] = useState({ width: 1200, height: 720 });
    const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
    const [selectedConnectionId, setSelectedConnectionIdState] = useState<string | null>(null);
    const [selectedConnectionIds, setSelectedConnectionIds] = useState<Set<string>>(new Set());
    const selectedConnectionIdsRef = useRef(selectedConnectionIds);
    selectedConnectionIdsRef.current = selectedConnectionIds;
    // 单选连线（点击/右键/清空）时清掉框选的多选连线，避免两套选择并存。
    const setSelectedConnectionId = useCallback<Dispatch<SetStateAction<string | null>>>((value) => {
        setSelectedConnectionIdState(value);
        if (selectedConnectionIdsRef.current.size) {
            selectedConnectionIdsRef.current = new Set();
            setSelectedConnectionIds(new Set());
        }
    }, []);
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    // 每次发送带递增 id：重复发送同一节点时文本相同，仍需触发一次追加。
    const [agentPrefillRequest, setAgentPrefillRequest] = useState<(CloudAgentMessagePresentation & { id: number; text: string; autoSubmit?: boolean; requiresVision?: boolean }) | null>(null);
    const [isMiniMapOpen, setIsMiniMapOpen] = useState(false);
    const [mtdadaAppearance, setMtdadaAppearance] = useState<MtdadaAppearance>(() => mtdadaAppearanceForTheme(colorTheme));
    const [backgroundMode, setBackgroundMode] = useState<MtdadaBackgroundMode>(DEFAULT_MTDADA_BACKGROUND_MODE);
    const [showImageInfo, setShowImageInfo] = useState(false);
    const [mtdadaTool, setMtdadaTool] = useState<MtdadaToolMode>("box-select");
    const [hideNodeConnections, setHideNodeConnections] = useState(readMtdadaHideNodeConnections);
    const [agentFollowCamera] = useState(readMtdadaAgentCameraFollow);
    const [projectLoaded, setProjectLoaded] = useState(false);
    useLayoutEffect(() => {
        if (!projectLoaded) return;
        const nextNodes = syncBatchColumnReferences(nodesRef.current, connectionsRef.current);
        const nextConnections = reconcileBatchCellConnections(nextNodes, connectionsRef.current);
        if (nextNodes !== nodesRef.current) setNodes(nextNodes);
        if (nextConnections !== connectionsRef.current) setConnections(nextConnections);
    }, [projectLoaded, nodes, connections, setNodes, setConnections]);
    const workspaceMode: MtdadaWorkspaceMode = "professional";
    const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [tapNowImportOpen, setTapNowImportOpen] = useState(false);
    const [jimengImportOpen, setJimengImportOpen] = useState(false);
    const [nodeSearchOpen, setNodeSearchOpen] = useState(false);
    const [arkPrivateAssetUploadNodeId, setArkPrivateAssetUploadNodeId] = useState<string | null>(null);
    const [nodeImageSettingsOpen, setNodeImageSettingsOpen] = useState(false);
    const [dialogNodeId, setDialogNodeId] = useState<string | null>(null);
    const [referencePickSession, setReferencePickSession] = useState<{ projectId: string; nodeId: string } | null>(null);
    const [videoDraftFinalNodeId, setVideoDraftFinalNodeId] = useState<string | null>(null);
    const [textEditorNodeId, setTextEditorNodeId] = useState<string | null>(null);
    const [characterReferenceNodeId, setCharacterReferenceNodeId] = useState<string | null>(null);
    const [characterLibraryOpen, setCharacterLibraryOpen] = useState(false);
    const [characterLibraryPosition, setCharacterLibraryPosition] = useState<Position | undefined>();
    const [drawingNodeId, setDrawingNodeId] = useState<string | null>(null);
    const [stylePickerOpen, setStylePickerOpen] = useState(false);
    // 姿势库：null 表示未打开，position 为右键菜单落点，缺省插到视口中心。
    const [poseLibraryRequest, setPoseLibraryRequest] = useState<{ position?: Position } | null>(null);
    const [infoNodeId, setInfoNodeId] = useState<string | null>(null);
    const [comparedImageIds, setComparedImageIds] = useState<string[] | null>(null);
    const [collageSources, setCollageSources] = useState<MtdadaNodeData[] | null>(null);
    const [mediaVersionNodeId, setMediaVersionNodeId] = useState<string | null>(null);
    const [superResolveNodeId, setSuperResolveNodeId] = useState<string | null>(null);
    const [previewNodeId, setPreviewNodeId] = useState<string | null>(null);
    const [scriptEditorNodeId, setScriptEditorNodeId] = useState<string | null>(null);
    const [artCritiqueNodeId, setArtCritiqueNodeId] = useState<string | null>(null);
    const artCritiqueRunningRef = useRef(false);
    const [artCritiqueStartRequest, setArtCritiqueStartRequest] = useState<{ nodeId: string; id: string; restart: boolean } | null>(null);
    const [scriptScrollTopById, setScriptScrollTopById] = useState<Record<string, number>>({});
    const [batchScrollById, setBatchScrollById] = useState<Record<string, BatchScroll>>({});
    const [previsNodeId, setPrevisNodeId] = useState<string | null>(null);
    const [dramaPrevisEntry, setDramaPrevisEntry] = useState<{ nodeId: string; mode: "layout" | "animate" } | null>(null);
    const [libTVImportOpen, setLibTVImportOpen] = useState(false);
    const [titleEditing, setTitleEditing] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    const [shortcutRequestNonce, setShortcutRequestNonce] = useState(0);
    const [cinematicAgentEntry, setCinematicAgentEntry] = useState(false);
    const { assistantOpen, closeAgent, openAgent: openAssistant } = useMtdadaAssistantVisibility();
    const agentMentionReferences = useMemo(() => buildMtdadaAgentMentionReferences(nodes), [nodes]);

    const savedProject = useMtdadaStore((state) => state.projects.some((project) => project.id === projectId));
    const { tasks: activeTasks } = useMtdadaActiveTasks(projectId, projectLoaded && savedProject);
    const { focusMode, enterFocusMode, exitFocusMode, toggleFocusMode } = useFocusMode();
    const [focusDockRevealed, setFocusDockRevealed] = useState(false);
    // 画布 / 资产视图写在 URL 上，刷新和分享链接都能回到同一视图；专注模式只服务画布编辑。
    const mtdadaView: MtdadaProjectView = searchParams.get("view") === "assets" && !focusMode ? "assets" : "mtdada";

    // 资产视图是整页浮层：锁住页面滚动，避免画布内容把文档撑宽后裁掉浮层右侧和底部。
    useEffect(() => {
        if (mtdadaView !== "assets") return;
        const root = document.documentElement;
        const body = document.body;
        const previousRootOverflow = root.style.overflow;
        const previousBodyOverflow = body.style.overflow;
        root.style.overflow = "hidden";
        body.style.overflow = "hidden";
        return () => {
            root.style.overflow = previousRootOverflow;
            body.style.overflow = previousBodyOverflow;
        };
    }, [mtdadaView]);

    useEffect(() => {
        persistMtdadaHideNodeConnections(hideNodeConnections);
    }, [hideNodeConnections]);

    useEffect(() => {
        persistMtdadaAgentCameraFollow(agentFollowCamera);
    }, [agentFollowCamera]);

    useEffect(() => {
        didInitialCenterRef.current = false;
        setNodeStackOrder([]);
    }, [projectId]);

    useEffect(() => {
        const nodeIds = new Set(nodes.map((node) => node.id));
        setNodeStackOrder((current) => {
            const next = current.filter((nodeId) => nodeIds.has(nodeId));
            return next.length === current.length ? current : next;
        });
    }, [nodes]);

    const chatSessionsRef = useRef(chatSessions);
    const activeChatIdRef = useRef(activeChatId);
    const selectedNodeIdsRef = useRef(selectedNodeIds);
    const viewportRef = useRef(viewport);
    const [workspaceOpen, setWorkspaceOpen] = useState(false);
    const [storyboardAssetTarget, setStoryboardAssetTarget] = useState<{ nodeId: string; rowId: string } | null>(null);
    const generateNodeRef = useRef<((nodeId: string, mode: MtdadaNodeGenerationMode, prompt: string, options?: MtdadaNodeGenerationOptions) => Promise<void>) | null>(null);

    useEffect(() => {
        if (!projectId) return;
        return registerMtdadaGenerationLiveProject({
            scope: mtdadaStorageScope,
            projectId,
            adapter: createMtdadaGenerationLiveProjectAdapter({ nodesRef, connectionsRef, chatSessionsRef, activeChatIdRef, setNodes, setConnections, setChatSessions, setActiveChatId }),
        });
    }, [mtdadaStorageScope, projectId]);

    const resolvedMtdadaAppearance = useMemo(() => resolveMtdadaAppearance(mtdadaAppearance, colorTheme), [mtdadaAppearance, colorTheme]);
    const applyMtdadaAppearance = useCallback(
        (next: MtdadaAppearance) => {
            const fallback = mtdadaAppearanceBaseTheme(next, colorTheme);
            const normalized = normalizeMtdadaAppearance(next, fallback);
            setMtdadaAppearance(normalized);
            setTheme(mtdadaAppearanceBaseTheme(normalized, fallback));
        },
        [colorTheme, setTheme],
    );
    const saveMtdadaAppearanceDefault = useCallback(
        (next: MtdadaAppearance) => {
            writeMtdadaAppearanceDefault({ appearance: next, backgroundMode });
            message.success("已保存为当前账号在本机的新建画布默认外观");
        },
        [backgroundMode, message],
    );

    const applyTransferHistory = useMemo(
        () =>
            createMtdadaTransferHistory(
                () => (getActiveUserScope() === mtdadaStorageScope ? useMtdadaStore.getState().openProject(projectId) : null),
                (patch) => useMtdadaStore.getState().updateProject(projectId, patch),
            ),
        [mtdadaStorageScope, projectId],
    );
    const { getHistoryCleanupContext, historyPausedRef, historyState, redoMtdada, resetHistory, undoMtdada, commitHistoryNow } = useMtdadaHistory({
        onApplyNodeHistory: applyTransferHistory,
        onRetainNodeHistory: applyTransferHistory.retain,
        projectLoaded,
        nodes,
        connections,
        chatSessions,
        activeChatId,
        mtdadaAppearance,
        backgroundMode,
        showImageInfo,
        setNodes,
        setConnections,
        setChatSessions,
        setActiveChatId,
        applyMtdadaAppearance,
        setBackgroundMode,
        setShowImageInfo,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setContextMenu,
    });

    const cleanupMtdadaFiles = useCallback(
        (extra?: unknown) => {
            cleanupAssetImages({ extra, ...getHistoryCleanupContext() });
        },
        [cleanupAssetImages, getHistoryCleanupContext],
    );

    const { loadError, retryLoad, addedSkills, agentFocus, clearMtdadaFiles, createAndOpenProject, currentProject, deleteCurrentProject, renameCurrentProject, saveMtdadaProject, persistLocalEdits, updateProject } = useMtdadaProjectLifecycle({
        projectId,
        projectLoaded,
        nodes,
        connections,
        chatSessions,
        activeChatId,
        mtdadaAppearance,
        backgroundMode,
        showImageInfo,
        viewport,
        nodesRef,
        connectionsRef,
        chatSessionsRef,
        activeChatIdRef,
        viewportRef,
        historyPausedRef,
        setNodes,
        setConnections,
        setChatSessions,
        setActiveChatId,
        setMtdadaAppearance,
        setBackgroundMode,
        setShowImageInfo,
        setViewport,
        setProjectLoaded,
        resetHistory,
        cleanupAssetImages,
        cleanupMtdadaFiles,
    });

    const openAgent = useCallback(() => {
        if (workspaceTeamId) {
            void message.info("当前空间尚未开放 Agent");
            return;
        }
        openAssistant();
    }, [message, openAssistant]);

    const sendSelectionToAgent = useCallback(
        (nodeId?: string) => {
            const ids = nodeId ? [nodeId] : Array.from(selectedNodeIdsRef.current);
            const references = ids.map((id) => agentMentionReferences.find((reference) => reference.nodeId === id)).filter((reference): reference is MtdadaResourceReference => Boolean(reference));
            if (!references.length) return;
            if (nodeId && !selectedNodeIdsRef.current.has(nodeId)) {
                const selection = new Set([nodeId]);
                selectedNodeIdsRef.current = selection;
                setSelectedNodeIds(selection);
            }
            const text = `${references.map(mtdadaResourceMentionToken).join(" ")} `;
            setAgentPrefillRequest((current) => ({ id: (current?.id ?? 0) + 1, text }));
            openAgent();
            setContextMenu(null);
        },
        [agentMentionReferences, openAgent],
    );

    const sendImageToPrevisAgent = useCallback(
        (node: MtdadaNodeData) => {
            if (node.type !== MtdadaNodeType.Image) return;
            const reference = agentMentionReferences.find((item) => item.nodeId === node.id && item.kind === "image");
            if (!reference) {
                message.warning("这张图片暂时没有可供 Agent 引用的画布资源");
                return;
            }
            if (!selectedNodeIdsRef.current.has(node.id)) {
                const selection = new Set([node.id]);
                selectedNodeIdsRef.current = selection;
                setSelectedNodeIds(selection);
            }
            setAgentPrefillRequest((current) => ({
                id: (current?.id ?? 0) + 1,
                text: buildImageToPrevisAgentPrompt(reference),
                displayText: buildImageToPrevisDisplayText(),
                mtdadaReferenceNodeId: reference.nodeId,
                autoSubmit: true,
                requiresVision: true,
            }));
            openAgent();
            setContextMenu(null);
        },
        [agentMentionReferences, message, openAgent],
    );
    const applyImportedMtdada = useCallback(
        async (importedNodes: MtdadaNodeData[], importedConnections: MtdadaConnection[]) => {
            return applyMtdadaImport(importedNodes, importedConnections, {
                mtdadaId: projectId,
                read: () => ({ nodes: nodesRef.current, connections: connectionsRef.current }),
                write: ({ nodes, connections }) => {
                    nodesRef.current = nodes;
                    connectionsRef.current = connections;
                    setNodes(nodes);
                    setConnections(connections);
                },
                persistLocal: async () => {
                    await persistLocalEdits();
                    await waitForMtdadaSync(flushAssetStorePersistence());
                },
                syncRemote: () => saveRemoteUserDataNow(projectId),
            });
        },
        [persistLocalEdits, projectId, setConnections, setNodes],
    );
    const linkedProjectId = shortDramaEnabled ? currentProject?.projectId || "" : "";
    const linkedProjectQuery = useQuery({ queryKey: ["project", linkedProjectId], queryFn: () => getProject(linkedProjectId), enabled: Boolean(linkedProjectId) });
    const refetchLinkedProject = linkedProjectQuery.refetch;
    const archiveNodesToLinkedFolder = useCallback(
        (folder: MtdadaNodeData, droppedNodes: MtdadaNodeData[]) => {
            const folderId = folder.metadata?.folder?.assetFolderId;
            const domainProjectId = folder.metadata?.folder?.projectId || linkedProjectId;
            if (!folderId || !domainProjectId || !droppedNodes.length) return;
            void Promise.all(droppedNodes.map((node) => ensureMtdadaNodeAsset({ mtdadaId: projectId, domainProjectId, folderId, node, source: "mtdada-manual" })))
                .then((results) => {
                    const archivedByNodeId = new Map(droppedNodes.map((node, index) => [node.id, { assetId: results[index].assetId, content: node.metadata?.content, previousAssetId: node.metadata?.assetId }]));
                    setNodes((current) =>
                        current.map((node) => {
                            const archived = archivedByNodeId.get(node.id);
                            if (!archived || node.metadata?.content !== archived.content || node.metadata?.assetId !== archived.previousAssetId) return node;
                            return { ...node, metadata: { ...node.metadata, assetId: archived.assetId } };
                        }),
                    );
                    void refetchLinkedProject();
                    message.success(`已归档到“${folder.title}”`);
                })
                .catch((error) => message.error(error instanceof Error ? error.message : "素材归档失败"));
        },
        [linkedProjectId, message, projectId, refetchLinkedProject, setNodes],
    );
    useEffect(() => {
        if (!projectLoaded || !linkedProjectQuery.data) return;
        setNodes((current) => refreshMtdadaCharacterReferenceNodes(current, linkedProjectQuery.data.assets));
    }, [linkedProjectQuery.data, projectLoaded, setNodes]);
    const mtdadaCharacterIds = useMemo(() => {
        const ids = new Set<string>();
        for (const node of nodes) {
            const assetId = node.metadata?.workflowKind === "character" ? node.metadata.characterAssetId?.trim() : "";
            if (assetId) ids.add(assetId);
        }
        return [...ids].sort();
    }, [nodes]);
    const characterCardsQuery = useQuery({ queryKey: ["characters", "mtdada-refresh", mtdadaCharacterIds], queryFn: () => listCharacters({ ids: mtdadaCharacterIds }), enabled: projectLoaded && mtdadaCharacterIds.length > 0 });
    useEffect(() => {
        if (!projectLoaded || !characterCardsQuery.data) return;
        const assets = characterCardsQuery.data.characters.map((item) => ({ ...item.asset, character: item.character })) as ProjectAsset[];
        setNodes((current) => refreshMtdadaCharacterReferenceNodes(current, assets));
    }, [characterCardsQuery.data, projectLoaded, setNodes]);
    const mtdadaContext = useMemo(() => summarizeMtdadaContext(nodes, selectedNodeIds, linkedProjectQuery.data?.units), [linkedProjectQuery.data?.units, nodes, selectedNodeIds]);
    // 扩展节点（对比/图表/调色）要读自己的上游才能渲染，经 Context 下发；
    // 取上游复用 mtdada-resource-references 的实现，别在这里另写一份。必须 memo——
    // 每帧新对象会让所有节点跟着重渲染，错题本里多条崩溃都出在画布高频更新。
    const nodeGraphContext = useMemo<MtdadaNodeGraphContextValue>(() => ({ getUpstreamNodes: (nodeId: string) => getContextResourceNodes(nodeId, nodes, connections) }), [connections, nodes]);

    const { applyGenerationTaskResult, bindGenerationTask, finishGenerationRequest, openNodeTaskDetails, resyncGenerationTaskNode, runningNodeId, setRunningNodeId, setTaskDetail, startGenerationRequest, taskDetail, taskDetailLoading, taskDetailLogs } =
        useMtdadaGeneration({
            projectId,
            domainProjectId: linkedProjectId,
            projectLoaded,
            nodes,
            nodesRef,
            setNodes,
        });

    const cancelMtdadaTask = useCallback(
        (task: import("@/services/api/task-center").GenerationTask) => {
            if (!canCancelGenerationTask(task)) {
                message.info("第三方请求已提交，任务将继续创作，不能取消");
                return;
            }
            modal.confirm({
                title: "取消生成任务？",
                content: "任务会立即停止本地执行；如果已经提交到上游，系统会继续核对取消结果和积分状态。",
                okText: "取消任务",
                okButtonProps: { danger: true },
                cancelText: "继续等待",
                onOk: async () => {
                    const latestTask = taskDetail?.id === task.id ? taskDetail : task;
                    if (!canCancelGenerationTask(latestTask)) {
                        message.info("第三方请求已提交，任务将继续创作，不能取消");
                        return;
                    }
                    try {
                        const next = await cancelGenerationTask(task.id);
                        const node = nodesRef.current.find((item) => item.metadata?.taskId === task.id);
                        if (node) bindGenerationTask(node.id, next);
                        setTaskDetail((current) => (current?.id === task.id ? next : current));
                        await queryClient.invalidateQueries({ queryKey: ["mtdada-active-tasks", projectId] });
                        message.success("任务已取消");
                    } catch (error) {
                        message.error(error instanceof Error ? error.message : "取消任务失败");
                    }
                },
            });
        },
        [bindGenerationTask, message, modal, nodesRef, projectId, queryClient, setTaskDetail, taskDetail],
    );

    useEffect(() => {
        const sessionId = searchParams.get("conversation");
        if (!projectLoaded || !sessionId) return;
        if (!chatSessions.some((session) => session.id === sessionId)) {
            message.warning("未找到要接续的会话，请从首页重新进入。");
        } else {
            activeChatIdRef.current = sessionId;
            setActiveChatId(sessionId);
            openAgent();
        }
        const next = new URLSearchParams(searchParams);
        next.delete("conversation");
        setSearchParams(next, { replace: true });
    }, [projectLoaded, chatSessions, searchParams, setSearchParams, openAgent, message]);

    useEffect(() => {
        if (!projectLoaded || searchParams.get("agent") !== "1") return;
        openAgent();
        const next = new URLSearchParams(searchParams);
        next.delete("agent");
        setSearchParams(next, { replace: true });
    }, [projectLoaded, searchParams, setSearchParams, openAgent]);

    // 沉浸专注进入时收起智能体与小地图、重置 Dock 唤出态；仅响应「进入」瞬间，避免关闭专注内主动唤出的面板。
    const prevFocusModeRef = useRef(focusMode);
    useEffect(() => {
        const enteredFocus = focusMode && !prevFocusModeRef.current;
        prevFocusModeRef.current = focusMode;
        if (!enteredFocus) return;
        closeAgent();
        setIsMiniMapOpen(false);
        setFocusDockRevealed(false);
    }, [closeAgent, focusMode]);

    useEffect(() => {
        if (!dialogNodeId) setNodeImageSettingsOpen(false);
    }, [dialogNodeId]);

    useLayoutEffect(() => {
        chatSessionsRef.current = chatSessions;
        activeChatIdRef.current = activeChatId;
        selectedNodeIdsRef.current = selectedNodeIds;
    }, [activeChatId, chatSessions, selectedNodeIds]);

    useLayoutEffect(() => {
        viewportRef.current = viewport;
    }, [viewport]);

    useEffect(() => {
        if (!projectLoaded) return;
        const el = containerRef.current;
        if (!el) return;

        const updateSize = () => {
            const rect = el.getBoundingClientRect();
            setSize((current) => (current.width === rect.width && current.height === rect.height ? current : { width: rect.width, height: rect.height }));
            if (!didInitialCenterRef.current) {
                didInitialCenterRef.current = true;
                const current = viewportRef.current;
                if (current.x === 0 && current.y === 0 && current.k === 1) {
                    const centered = { x: rect.width / 2, y: rect.height / 2, k: 1 };
                    viewportRef.current = centered;
                    setViewport(centered);
                }
            }
        };

        updateSize();
        const resizeObserver = new ResizeObserver(updateSize);
        resizeObserver.observe(el);
        return () => resizeObserver.disconnect();
    }, [projectLoaded]);

    const {
        fitMtdadaContent,
        fitMtdadaSelection,
        focusMtdadaImageNode,
        focusMtdadaNode,
        getMtdadaCenter,
        handleMtdadaDoubleClick,
        handleViewportChange,
        handleViewportPreviewChange,
        previewViewport,
        returnToMtdadaNode,
        screenToMtdada,
        setZoomScale,
        zoomMtdadaIn,
        zoomMtdadaOut,
        zoomToActualSize,
    } = useMtdadaViewportController({
        agentFocus,
        agentFollowCamera,
        containerRef,
        size,
        viewportRef,
        nodesRef,
        selectedNodeIdsRef,
        setViewport,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setContextMenu,
        setDialogNodeId,
    });

    const emptyViewportNotice = useMtdadaEmptyViewportNotice({
        enabled: projectLoaded && mtdadaView === "mtdada",
        nodes: nodes.filter((node) => !isHiddenBatchChild(node, nodes) && !isNodeHiddenByCollapsedFrame(node, nodes)),
        viewport,
        size,
        onReturnToNode: returnToMtdadaNode,
    });

    // 记录鼠标在画布容器内的位置，键盘粘贴时整组节点落在鼠标处；移出容器后清空回退中心。
    const pastePointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
    useEffect(() => {
        const onPointerMove = (event: PointerEvent) => {
            const rect = containerRef.current?.getBoundingClientRect();
            const inside = rect && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
            pastePointerRef.current = inside ? { clientX: event.clientX, clientY: event.clientY } : null;
        };
        window.addEventListener("pointermove", onPointerMove, true);
        return () => window.removeEventListener("pointermove", onPointerMove, true);
    }, []);
    const getPasteAnchor = useCallback(() => {
        const pointer = pastePointerRef.current;
        return pointer ? screenToMtdada(pointer.clientX, pointer.clientY) : null;
    }, [screenToMtdada]);

    // 关联短剧的精修画布：投送、过期提示与采用弹窗。定位节点要用到后面才定义的视图切换，经 ref 转发。
    const dramaFocusRef = useRef<(nodeIds: string[]) => void>(() => {});
    const focusDramaNodes = useCallback((nodeIds: string[]) => dramaFocusRef.current(nodeIds), []);
    const dramaPrevisRef = useRef<UseMtdadaDramaInput["openPrevis"]>(async () => {
        throw new Error("预演台尚未就绪，请稍后重试");
    });
    const openDramaPrevis = useCallback<UseMtdadaDramaInput["openPrevis"]>((request, editor) => dramaPrevisRef.current(request, editor), []);
    const drama = useMtdadaDrama({
        mtdadaId: projectId,
        dramaId: linkedProjectId,
        projectLoaded,
        nodes,
        nodesRef,
        connectionsRef,
        setNodes,
        setConnections,
        focusNodes: focusDramaNodes,
        openPrevis: openDramaPrevis,
        searchParams,
        setSearchParams,
    });

    useEffect(() => {
        // 短剧的画风写在制作设置里，由短剧流水线使用；精修画布不再生成项目画风节点。
        if (drama.active) return;
        const project = linkedProjectQuery.data?.project;
        const preset = resolveProjectMtdadaStyle(project?.stylePresetId, project?.styleProfileJson);
        if (!projectLoaded || !preset) return;
        const profile = resolveStyleProfile(project?.stylePresetId, project?.styleProfileJson, preset.profile || createStyleProfileSnapshot(preset));
        if (!profile) return;
        const current = nodesRef.current.find((node) => node.type === MtdadaNodeType.Text && node.metadata?.workflowKind === "styleboard");
        const nextMetadata = {
            content: profile.prompt,
            prompt: profile.prompt,
            status: NODE_STATUS_SUCCESS,
            workflowKind: "styleboard" as const,
            workflowTitle: "项目画风",
            workflowDescription: profile.description,
            stylePresetId: profile.presetId,
            styleProfileJson: serializeStyleProfile(profile),
            fontSize: 14,
            locked: true,
        };
        if (current) {
            if (current.metadata?.stylePresetId === profile.presetId && current.metadata?.content === profile.prompt && current.metadata?.styleProfileJson === nextMetadata.styleProfileJson && current.metadata?.locked) return;
            setNodes((nodes) => nodes.map((node) => (node.id === current.id ? { ...node, title: `项目画风 · ${profile.title}`, metadata: { ...node.metadata, ...nextMetadata } } : node)));
            return;
        }
        const node = createMtdadaNode(MtdadaNodeType.Text, getMtdadaCenter(), nextMetadata);
        node.title = `项目画风 · ${profile.title}`;
        node.width = 420;
        node.height = 240;
        setNodes((nodes) => [...nodes, node]);
    }, [drama.active, getMtdadaCenter, linkedProjectQuery.data?.project, projectLoaded, setNodes]);

    const {
        assetPickerOpen,
        closeUploadModal,
        closeAssetPicker,
        createAssetPayloadNode,
        createImageAssetNode,
        fileDropActive,
        handleAssetsInsert,
        handleDrop,
        handleFileDragEnter,
        handleFileDragLeave,
        handleFileDragOver,
        handleImageInputChange,
        handleProjectAssetsInsert,
        handleProjectChapterInsert,
        handleUploadFiles,
        handleUploadRequest,
        imageInputRef,
        openAssetsAtPosition,
        pasteSystemClipboard,
        replaceNodeMedia,
        createFileNode,
        startUploadStatus,
        uploadModalOpen,
        uploadStatus,
    } = useMtdadaUpload({
        mtdadaId: projectId,
        domainProjectId: linkedProjectId,
        nodesRef,
        selectedNodeIdsRef,
        getMtdadaCenter,
        screenToMtdada,
        setNodes,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setContextMenu,
        setDialogNodeId,
    });
    const replaceMtdadaNodeMedia = useCallback((node: MtdadaNodeData) => handleUploadRequest(node.id), [handleUploadRequest]);
    const remakeVideo = useCallback(
        (source: MtdadaNodeData) => {
            try {
                const draft = buildVideoRemakeDraft(source.id, nodesRef.current, connectionsRef.current, effectiveConfig);
                setNodes(draft.nodes);
                setConnections(draft.connections);
                focusMtdadaNode(draft.target.id);
            } catch (error) {
                message.error(generationErrorMessage(error));
            }
        },
        [connectionsRef, effectiveConfig, focusMtdadaNode, message, nodesRef, setConnections, setNodes],
    );
    const { actions: batchReferences, pickerModal: batchReferencePickerModal } = useMtdadaBatchReferences({ nodesRef, connectionsRef, setNodes, setConnections, createFileNode });
    const { rotateImageNode, rotatingNodeId } = useMtdadaImageRotation({ projectId, nodesRef, setNodes, setConnections, setSelectedNodeIds, readOnly: false });
    const audioStem = useMtdadaAudioStem({ projectId, domainProjectId: linkedProjectId, nodesRef, setNodes, setConnections });
    const { projectAssetOpen, projectAssetInitialCategory, projectAssetInitialFolderId, projectAssetInsertPosition, handleProjectAssetSelection, openProjectAssets, closeProjectAssets } = useMtdadaProjectAssetPicker({
        linkedProjectId,
        refetchLinkedProject,
        handleProjectAssetsInsert,
    });
    const openCharacterLibrary = useCallback((position?: Position) => {
        setCharacterLibraryPosition(position);
        setCharacterLibraryOpen(true);
        setContextMenu(null);
    }, []);
    const openPoseLibrary = useCallback((position?: Position) => {
        setPoseLibraryRequest({ position });
        setContextMenu(null);
    }, []);
    const selectedCharacterImage = nodes.find((node) => selectedNodeIds.has(node.id) && node.type === MtdadaNodeType.Image && resourceIdFromStorageKey(node.metadata?.storageKey));
    const selectedCharacterAudio = nodes.find((node) => selectedNodeIds.has(node.id) && node.type === MtdadaNodeType.Audio && resourceIdFromStorageKey(node.metadata?.storageKey));

    useEffect(() => {
        if (!projectLoaded || searchParams.get("mode") !== "handoff") return;
        void loadAssetsForUse(mtdadaAssetHandoffIds(searchParams)).catch((error) => message.error(error instanceof Error ? error.message : "转入素材读取失败"));
    }, [projectLoaded, searchParams, message]);

    useEffect(() => {
        if (!projectLoaded || !assetsHydrated || searchParams.get("mode") !== "handoff") return;
        const attempt = mtdadaAssetHandoffAttempt(assets, searchParams);
        const { assetIds, payloads } = attempt;
        if (!assetIds.length) return;
        const assetReadiness = assetIds
            .map((assetId) => {
                const asset = assets.find((candidate) => candidate.id === assetId);
                return `${assetId}:${asset?.kind || "missing"}`;
            })
            .join("|");
        const handoffKey = `${projectId}:${assetReadiness}`;
        if (assetHandoffRef.current === handoffKey) return;
        assetHandoffRef.current = handoffKey;

        if (attempt.kind === "retry") return;
        const pendingPayloads = uninsertedMtdadaAssetHandoffPayloads(nodesRef.current, payloads);
        const persistHandoff = async (createdNodes: MtdadaNodeData[]) => {
            const finalized = await finalizeMtdadaAssetHandoff({
                searchParams,
                currentNodes: nodesRef.current,
                createdNodes,
                persist: async (nextNodes) => {
                    nodesRef.current = nextNodes;
                    updateProject(projectId, { nodes: nextNodes });
                    await flushMtdadaStorePersistence();
                },
            });
            setSearchParams(finalized.searchParams, { replace: true });
        };
        const insertion = pendingPayloads.length ? handleProjectAssetsInsert(pendingPayloads) : Promise.resolve([] as MtdadaNodeData[]);
        void insertion.then(persistHandoff).catch(() => {
            assetHandoffRef.current = "";
        });
    }, [assets, assetsHydrated, handleProjectAssetsInsert, message, nodesRef, projectId, projectLoaded, searchParams, setSearchParams, updateProject]);

    const {
        angleNodeId,
        lightingNodeId,
        emotionNodeId,
        annotationNodeId,
        annotationEditNodeId,
        createImageReversePromptNodes,
        openPortraitTextureEditor,
        cropImageNode,
        cropNodeId,
        closeFrameDialog,
        closeSegmentDialog,
        extractAudioFromVideo,
        extractVideoFrames,
        extractingVideoFramesNodeId,
        frameDialogNodeId,
        generateNineGridNode,
        generateAngleNode,
        generateLightingNode,
        openPanoramaConfig,
        createPanoramaViewerWithConfig,
        addPanoramaCaptureNode,
        panoramaConfigNodeId,
        setPanoramaConfigNodeId,
        generateEmotionNode,
        handleSegmentConfirm,
        regionEditImageNode,
        regionEditNodeId,
        imageEditNodeId,
        imageEditPreset,
        layerDecompositionNodeId,
        textEditNodeId,
        saveAnnotatedImageNode,
        segmentDialogMode,
        segmentDialogNodeId,
        segmentRunningMode,
        setFrameDialogNodeId,
        setSegmentDialogNodeId,
        setAngleNodeId,
        setLightingNodeId,
        setEmotionNodeId,
        setAnnotationNodeId,
        setAnnotationEditNodeId,
        setCropNodeId,
        setRegionEditNodeId,
        setImageEditNodeId,
        setImageEditPreset,
        openBackgroundRemoval,
        openLayerDecomposition,
        decomposeImageLayers,
        activeLayerGroupIds,
        setLayerDecompositionNodeId,
        setTextEditNodeId,
        openTextEditNode,
        openAnnotationEditNode,
        detectImageText,
        editTextImageNode,
        editAnnotatedImageNode,
        editImageNode,
        setUpscaleNodeId,
        splitImageNode,
        saveImageCollage,
        openVideoFrameExtractor,
        openVideoSegmentExtractor,
        upscaleImageNode,
        upscaleNodeId,
        videoProcessingDialog,
        setVideoProcessingDialog,
        openVideoProcessing,
        processVideoNode,
    } = useMtdadaMediaTools({
        projectId,
        domainProjectId: linkedProjectId,
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setDialogNodeId,
        setContextMenu,
        setHoveredNodeId,
        setRunningNodeId,
        startUploadStatus,
        startGenerationRequest,
        finishGenerationRequest,
        bindGenerationTask,
        applyGenerationTaskResult,
    });

    useMtdadaImageLayerGroups({ projectId, enabled: projectLoaded, nodes, nodesRef, setNodes, runningNodeId, activeLayerGroupIds });
    const extractLayerMaterials = useMtdadaImageLayerMaterials({ projectId, domainProjectId: currentProject?.projectId, enabled: projectLoaded, nodes, nodesRef, setNodes, setConnections });

    const handleNodesDeleted = useCallback(
        (removedIds: Set<string>, nextNodes: MtdadaNodeData[], removedNodes: MtdadaNodeData[]) => {
            const clearDeletedId = (current: string | null) => (current && removedIds.has(current) ? null : current);
            setHoveredNodeId(clearDeletedId);
            setDialogNodeId(clearDeletedId);
            setTextEditorNodeId(clearDeletedId);
            setCharacterReferenceNodeId(clearDeletedId);
            setDrawingNodeId(clearDeletedId);
            setInfoNodeId(clearDeletedId);
            setFrameDialogNodeId(clearDeletedId);
            setSegmentDialogNodeId(clearDeletedId);
            setVideoProcessingDialog((current) => (current && removedIds.has(current.nodeId) ? null : current));
            setCropNodeId(clearDeletedId);
            setRegionEditNodeId(clearDeletedId);
            setAnnotationNodeId(clearDeletedId);
            setUpscaleNodeId(clearDeletedId);
            setAngleNodeId(clearDeletedId);
            setLightingNodeId(clearDeletedId);
            setEmotionNodeId(clearDeletedId);
            setSuperResolveNodeId(clearDeletedId);
            setPreviewNodeId(clearDeletedId);
            setRunningNodeId(clearDeletedId);
            setScriptEditorNodeId(clearDeletedId);
            setArtCritiqueNodeId(clearDeletedId);
            setPrevisNodeId(clearDeletedId);
            setScriptScrollTopById((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !removedIds.has(id))));
            setContextMenu((current) => (current?.type === "node" && removedIds.has(current.nodeId) ? null : current));
            const removedDrawingIds = removedNodes.flatMap((node) => (node.type === MtdadaNodeType.Drawing && node.metadata?.drawingId ? [node.metadata.drawingId] : []));
            if (removedDrawingIds.length) {
                void Promise.all(removedDrawingIds.map((drawingId) => removeMtdadaDrawing(projectId, drawingId))).catch(() => message.warning("绘图节点已删除，但本地绘图缓存清理失败"));
            }
            cleanupMtdadaFiles({ projectId, nodes: nextNodes, chatSessions });
        },
        [
            chatSessions,
            cleanupMtdadaFiles,
            message,
            projectId,
            setAngleNodeId,
            setAnnotationNodeId,
            setArtCritiqueNodeId,
            setCropNodeId,
            setEmotionNodeId,
            setFrameDialogNodeId,
            setLightingNodeId,
            setRegionEditNodeId,
            setSegmentDialogNodeId,
            setVideoProcessingDialog,
            setUpscaleNodeId,
            setRunningNodeId,
        ],
    );

    const {
        alignSelectedNodes,
        autoArrangeMtdadaNodes,
        arrangeSelectedNodes,
        spreadSelectedNodes,
        copyNodesToClipboard,
        copySelectedNodes,
        createFolder,
        createFrameAroundSelection,
        createNode,
        createReferenceGroup,
        createStoryboardGroup,
        deleteConnection,
        deleteNodes,
        duplicateNode,
        hasCopiedNodes,
        pasteCopiedNodes,
        restoreCopiedNodesFromText,
        releaseCopiedNodesPastePriority,
        shouldPreferCopiedNodes,
        toggleNodeLocked,
        setPrimaryVersion,
        adoptNodeMediaVersion,
        deleteNodeMediaVersion,
        extractNodeMediaVersion,
    } = useMtdadaNodeOperations({
        projectId,
        defaultDrawingEngine,
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        getMtdadaCenter,
        getPasteAnchor,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setContextMenu,
        setDialogNodeId,
        onNodesDeleted: handleNodesDeleted,
    });

    const handleReplaceNodeReference = useCallback(
        (targetNodeId: string, oldReference: { id: string; nodeId?: string; label?: string; title?: string }, sourceNodeId: string) => {
            const sourceNode = nodesRef.current.find((n) => n.id === sourceNodeId);
            if (!sourceNode || sourceNode.id === oldReference.nodeId) return;

            const previousNodes = nodesRef.current;
            const previousConnections = connectionsRef.current;

            const configNodeId = previousConnections.find((c) => c.fromNodeId === targetNodeId && previousNodes.find((n) => n.id === c.toNodeId)?.type === MtdadaNodeType.Config)?.toNodeId;
            const receiverId = configNodeId || targetNodeId;

            let rewired = false;
            const nextConnections = previousConnections.map((c) => {
                if (!rewired && c.fromNodeId === oldReference.nodeId && (c.toNodeId === targetNodeId || c.toNodeId === configNodeId)) {
                    rewired = true;
                    return { ...c, fromNodeId: sourceNodeId };
                }
                return c;
            });

            if (!rewired) {
                nextConnections.push({
                    id: nanoid(),
                    fromNodeId: sourceNodeId,
                    toNodeId: receiverId,
                });
            }

            const nextReferencesMap = buildMtdadaNodeMentionReferenceMap(previousNodes, nextConnections, previousNodes);
            const targetNextReferences = nextReferencesMap.get(targetNodeId) || [];
            const newRef = targetNextReferences.find((r) => r.nodeId === sourceNodeId);

            const targetNode = previousNodes.find((n) => n.id === targetNodeId);
            let nextNodes = previousNodes;
            if (targetNode && newRef) {
                const currentPrompt = targetNode.metadata?.composerContent ?? targetNode.metadata?.prompt ?? "";
                const replacementToken = `@${newRef.label}`;
                const updatedPrompt = replaceMtdadaReferenceMentions(currentPrompt, oldReference, replacementToken, sourceNode.title ? sourceNode.title : newRef.label);

                nextNodes = previousNodes.map((n) => (n.id === targetNodeId ? writeMtdadaNodePrompt(n, updatedPrompt) : n));
            }

            nodesRef.current = nextNodes;
            connectionsRef.current = nextConnections;
            setNodes(nextNodes);
            setConnections(nextConnections);
            message.success(`已将参考图「${oldReference.label || "参考图"}」替换为「${sourceNode.title || "新图片"}」，提示词已同步更新`);
        },
        [connectionsRef, message, nodesRef, setConnections, setNodes],
    );

    const handleReplaceNodeReferenceFiles = useCallback(
        async (targetNodeId: string, oldReference: { id: string; nodeId?: string; label?: string; title?: string }, files: File[]) => {
            const file = files.find((f) => f.type.startsWith("image/"));
            if (!file || !oldReference.nodeId) return;
            const target = nodesRef.current.find((node) => node.id === targetNodeId);
            if (target?.metadata?.videoRemake) {
                const area = findAvailableGenerationGroupPosition(nodesRef.current, { x: target.position.x - IMAGE_NODE_MAX_SIZE.width - 96, y: target.position.y }, IMAGE_NODE_MAX_SIZE);
                const newImageId = await createFileNode(file, { x: area.x + IMAGE_NODE_MAX_SIZE.width / 2, y: area.y + IMAGE_NODE_MAX_SIZE.height / 2 }, undefined, { preserveSelection: true });
                if (!newImageId) return;
                if (!connectionsRef.current.some((edge) => edge.toNodeId === targetNodeId && edge.fromNodeId === oldReference.nodeId)) {
                    message.warning("新图片已加入画布。原引用已变化，请重新连接");
                    return;
                }
                handleReplaceNodeReference(targetNodeId, oldReference, newImageId);
                return;
            }
            if (await replaceNodeMedia(oldReference.nodeId, file)) message.success("参考图片已替换");
        },
        [connectionsRef, createFileNode, handleReplaceNodeReference, message, nodesRef, replaceNodeMedia],
    );

    const {
        cancelPendingConnectionCreate,
        closeConnectionCreateMenu,
        connectionTargetNodeId,
        connectionApproach,
        connectionReplaceHover,
        connectingParams,
        createConnectedNode,
        getConnectionCreateDisabledReason,
        handleConnectStart,
        handleConnectDrop,
        handleBatchConnectionTargetClick,
        batchConnectionPreview,
        beginBatchConnectionMode,
        startBatchConnection,
        mouseWorld,
        pendingConnectionCreate,
    } = useMtdadaConnectionController({
        projectId,
        config: effectiveConfig,
        defaultDrawingEngine,
        nodesRef,
        connectionsRef,
        containerRef,
        viewportRef,
        onViewportChange: setViewport,
        scriptScrollTopById,
        batchScrollById,
        onBatchCellConnect: batchReferences.connectCell,
        screenToMtdada,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setContextMenu,
        setDialogNodeId,
        setDrawingNodeId,
        onReplaceReference: handleReplaceNodeReference,
    });

    // 选中背板等同于选中其内部素材：单独点中背板也能直接拖出连线。
    const batchSourceNodeIds = useMemo(() => expandBatchSourceNodeIds(selectedNodeIds, nodes), [nodes, selectedNodeIds]);
    const batchSourceNodeIdsRef = useRef(batchSourceNodeIds);
    batchSourceNodeIdsRef.current = batchSourceNodeIds;

    const handleMtdadaSelectionStart = useCallback(() => {
        setContextMenu(null);
    }, []);

    const handleNodeInteractionStart = useCallback((selectionModifier: boolean) => {
        setContextMenu(null);
        setHoveredNodeId(null);
        if (selectionModifier) setDialogNodeId(null);
    }, []);

    const handleSelectedNodeClick = useCallback(
        (node: MtdadaNodeData) => {
            setVideoDraftFinalNodeId((current) => (current === node.id ? current : null));
            // Selection is transient, but the LibTV-style paint order survives
            // deselection so a clicked lower node stays above its neighbours.
            if (node.type !== MtdadaNodeType.Frame) bringNodeToFront(node.id);
            if (node.type === MtdadaNodeType.Drawing) {
                setDialogNodeId(null);
                setDrawingNodeId(node.id);
            } else if (node.type === MtdadaNodeType.Script) {
                setDialogNodeId(null);
            } else if (node.type === MtdadaNodeType.Text && node.metadata?.workflowKind === "character" && (node.metadata.characterAssetId || node.metadata.officialAssetId)) {
                setDialogNodeId(null);
                setCharacterReferenceNodeId(node.id);
            } else if (node.type === MtdadaNodeType.Text) {
                setDialogNodeId(node.id);
            } else if (node.type === MtdadaNodeType.Frame) {
                setDialogNodeId((current) => (current === node.id ? current : null));
            } else if (node.type === ART_CRITIQUE_NODE_TYPE) {
                setDialogNodeId(null);
                setArtCritiqueNodeId(node.id);
            } else if (node.type === MtdadaNodeType.Panorama) {
                // 全景节点是纯查看器，没有可编辑提示词，不弹提示词面板。
                setDialogNodeId(null);
            } else if (node.type === MtdadaNodeType.Video && node.metadata?.videoDraftSourceTaskId) {
                setDialogNodeId(node.id);
            } else {
                // 选择参考媒体时保留当前工作流配置面板，避免点击图片后配置“返回/消失”。
                // 没有工作流配置面板时，媒体节点仍按原逻辑打开自己的面板。
                setDialogNodeId((current) => {
                    const currentNode = current ? nodesRef.current.find((item) => item.id === current) : undefined;
                    return currentNode?.type === MtdadaNodeType.Config ? current : node.id;
                });
            }
        },
        [bringNodeToFront, nodesRef],
    );

    const handleNodeBringToFront = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (node && node.type !== MtdadaNodeType.Frame) bringNodeToFront(nodeId);
        },
        [bringNodeToFront, nodesRef],
    );

    const handleNodeDragEnd = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (
                !node ||
                node.type === MtdadaNodeType.Frame ||
                node.type === MtdadaNodeType.Script ||
                node.type === MtdadaNodeType.Drawing ||
                node.type === MtdadaNodeType.Panorama ||
                node.type === ART_CRITIQUE_NODE_TYPE ||
                (node.metadata?.workflowKind === "character" && (node.metadata.characterAssetId || node.metadata.officialAssetId))
            ) {
                setDialogNodeId(null);
                return;
            }
            // A drag selects a new node even though it is not a click. Keep the
            // generation editor bound to the node most recently moved so a stale
            // panel from the previous node cannot reappear after mouse-up.
            setDialogNodeId(node.id);
        },
        [nodesRef],
    );

    const handleMtdadaDeselect = useCallback(() => {
        setContextMenu(null);
        setHoveredNodeId(null);
        setDialogNodeId(null);
        setVideoDraftFinalNodeId(null);
    }, []);

    const { cancelSelectionBox, deselectMtdada, dragPreview, frameDropTargetId, handleMtdadaMouseDown, handleNodeMouseDown, isNodeDragging, nodeDraggingRef, selectionBoundsElementRef, selectionBox } = useMtdadaSelectionController({
        containerRef,
        nodesRef,
        viewportRef,
        selectedNodeIdsRef,
        historyPausedRef,
        screenToMtdada,
        setNodes,
        setSelectedNodeIds,
        setSelectedConnectionId,
        connectionsRef,
        selectedConnectionIdsRef,
        setSelectedConnectionIds,
        cancelPendingConnectionCreate,
        onMtdadaSelectionStart: handleMtdadaSelectionStart,
        onNodeInteractionStart: handleNodeInteractionStart,
        onNodeBringToFront: handleNodeBringToFront,
        onNodeClick: handleSelectedNodeClick,
        onNodeDragEnd: handleNodeDragEnd,
        onBatchConnectionTarget: handleBatchConnectionTargetClick,
        onLinkedFolderDrop: archiveNodesToLinkedFolder,
        onDeselect: handleMtdadaDeselect,
        onViewportChange: setViewport,
    });

    const {
        collapsingBatchIds,
        downloadNodeImage,
        downloadNodesMedia,
        handleConfigNodeChange,
        handleFolderStyleChange,
        handleFolderThemeChange,
        handleFontSizeChange,
        handleNodeContentChange,
        handleNodePromptChange,
        handleNodeResize,
        handleNodeTitleChange,
        openingBatchIds,
        saveNodeAsset,
        setBatchPrimary,
        toggleBatchExpanded,
        toggleFrameCollapsed,
        toggleNodeFreeResize,
    } = useMtdadaNodeEditor({
        config: effectiveConfig,
        mtdadaId: projectId,
        mtdadaTitle: currentProject?.title || "未命名画布",
        domainProjectId: linkedProjectId,
        nodesRef,
        setNodes,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setDialogNodeId,
        setHoveredNodeId,
    });

    const handleRemoveNodeReference = useCallback(
        (targetNodeId: string, reference: MtdadaResourceReference) => {
            const referenceNodeId = reference.nodeId;
            if (!referenceNodeId) return;
            // 生成节点可能通过配置节点接收参考，只移除参考来源边，保留目标到配置节点的主链。
            const previousNodes = nodesRef.current;
            const previousConnections = connectionsRef.current;
            if (previousNodes.find((node) => node.id === targetNodeId)?.metadata?.locked) return;
            const configNodeId = mtdadaResourceMentionConfigId(previousNodes, previousConnections, targetNodeId);
            const editableConfigId = previousNodes.find((node) => node.id === configNodeId)?.metadata?.locked ? undefined : configNodeId;
            const removedConnectionIds = new Set(
                previousConnections.filter((connection) => connection.fromNodeId === referenceNodeId && (connection.toNodeId === targetNodeId || connection.toNodeId === editableConfigId)).map((connection) => connection.id),
            );
            if (!removedConnectionIds.size) return;
            const nextConnections = previousConnections.filter((connection) => !removedConnectionIds.has(connection.id));
            const nextNodes = applyMtdadaConnectionPromptSync(previousNodes, previousConnections, previousNodes, nextConnections);
            if (nextNodes !== previousNodes) {
                nodesRef.current = nextNodes;
                setNodes(nextNodes);
            }
            connectionsRef.current = nextConnections;
            setConnections(nextConnections);
            setSelectedConnectionId((current) => (current && removedConnectionIds.has(current) ? null : current));
        },
        [connectionsRef, nodesRef, setConnections, setNodes, setSelectedConnectionId],
    );

    const handleReorderNodeReferences = useCallback(
        (targetNodeId: string, orderedNodeIds: string[]) => {
            const previousNodes = nodesRef.current;
            const previousConnections = connectionsRef.current;
            const nextConnections = reorderMtdadaResourceConnections(targetNodeId, orderedNodeIds, previousNodes, previousConnections);
            if (nextConnections === previousConnections) return;
            const nextNodes = applyMtdadaConnectionPromptSync(previousNodes, previousConnections, previousNodes, nextConnections);
            if (nextNodes !== previousNodes) {
                nodesRef.current = nextNodes;
                setNodes(nextNodes);
            }
            connectionsRef.current = nextConnections;
            setConnections(nextConnections);
        },
        [connectionsRef, nodesRef, setConnections, setNodes],
    );

    const handleProjectFolderInsert = useCallback(
        (folderId: string) => {
            const folder = linkedProjectQuery.data?.assetFolders.find((item) => item.id === folderId);
            if (!folder || !linkedProjectId) throw new Error("素材文件夹已不存在，请刷新后重试");
            const style: MtdadaFolderStyle = folder.style === "stacked" || folder.style === "midnight" || folder.style === "paper" || folder.style === "cinema" || folder.style === "compact" ? folder.style : "glass";
            const theme: MtdadaFolderTheme = folder.theme === "obsidian" || folder.theme === "ember" || folder.theme === "pearl" ? folder.theme : "aurora";
            createFolder(projectAssetInsertPosition, { id: folder.id, projectId: linkedProjectId, title: folder.name, style, theme, createdAt: folder.createdAt });
        },
        [createFolder, linkedProjectId, linkedProjectQuery.data?.assetFolders, projectAssetInsertPosition],
    );

    const handleFrameToggle = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            const linkedFolderId = node?.metadata?.folder?.assetFolderId;
            if (linkedFolderId) {
                openProjectAssets("all", node ? { x: node.position.x + node.width + 40, y: node.position.y } : undefined, linkedFolderId);
                return;
            }
            toggleFrameCollapsed(nodeId);
        },
        [nodesRef, openProjectAssets, toggleFrameCollapsed],
    );

    const linkedFolderPreviewNodesById = useMemo(() => {
        const result = new Map<string, MtdadaNodeData[]>();
        const localById = new Map(assets.map((asset) => [asset.id, asset]));
        for (const asset of linkedProjectQuery.data?.assets || []) {
            if (!asset.folderId) continue;
            const local = localById.get(asset.id);
            const characterCover = asset.character?.representations.find((item) => item.role === "turnaround_sheet") || asset.character?.representations.find((item) => item.role === "primary") || asset.character?.representations[0];
            const type = asset.category === "character" || asset.mediaType === "image" ? MtdadaNodeType.Image : asset.mediaType === "video" ? MtdadaNodeType.Video : asset.mediaType === "audio" ? MtdadaNodeType.Audio : MtdadaNodeType.Text;
            const remoteResourceId = resourceIdFromStorageKey(asset.storageKey);
            const storageKey = characterCover ? `resource:${characterCover.resourceId}` : local?.kind === "image" || local?.kind === "video" || local?.kind === "audio" ? local.data.storageKey : remoteResourceId ? asset.storageKey : undefined;
            const content = characterCover
                ? resourceFileUrl(characterCover.resourceId)
                : local?.kind === "image"
                  ? local.data.dataUrl || local.coverUrl
                  : local?.kind === "video" || local?.kind === "audio"
                    ? local.data.url
                    : local?.kind === "text"
                      ? local.data.content
                      : remoteResourceId
                        ? resourceFileUrl(remoteResourceId)
                        : asset.previewText || "";
            const preview: MtdadaNodeData = { id: asset.id, type, title: asset.title, position: { x: 0, y: 0 }, width: 240, height: 160, metadata: { assetId: asset.id, content, storageKey } };
            const current = result.get(asset.folderId) || [];
            current.push(preview);
            result.set(asset.folderId, current);
        }
        return result;
    }, [assets, linkedProjectQuery.data?.assets]);

    useEffect(() => {
        const folders = linkedProjectQuery.data?.assetFolders;
        if (!folders?.length) return;
        const byId = new Map(folders.map((folder) => [folder.id, folder]));
        setNodes((current) => {
            let changed = false;
            const next = current.map((node) => {
                const folderId = node.metadata?.folder?.assetFolderId;
                const folder = folderId ? byId.get(folderId) : undefined;
                if (!folder) return node;
                const style: MtdadaFolderStyle = folder.style === "stacked" || folder.style === "midnight" || folder.style === "paper" || folder.style === "cinema" || folder.style === "compact" ? folder.style : "glass";
                const theme: MtdadaFolderTheme = folder.theme === "obsidian" || folder.theme === "ember" || folder.theme === "pearl" ? folder.theme : "aurora";
                if (node.title === folder.name && node.metadata?.folder?.style === style && node.metadata?.folder?.theme === theme) return node;
                changed = true;
                return { ...node, title: folder.name, metadata: { ...node.metadata, folder: { ...node.metadata!.folder!, style, theme, themeCover: undefined } } };
            });
            return changed ? next : current;
        });
    }, [linkedProjectQuery.data?.assetFolders, setNodes]);

    const {
        activePrevisScene,
        activeNodeId,
        activeScriptNode,
        activeStylePresetId,
        angleNode,
        lightingNode,
        emotionNode,
        annotationNode,
        batchChildCountById,
        batchMotionById,
        configInputsById,
        connectionLayerBounds,
        contextMenuNode,
        cropNode,
        displayConnections,
        queryGesturePreview,
        frameChildrenById,
        infoNode,
        regionEditNode,
        imageEditNode,
        mentionReferencesByNodeId,
        nodeById,
        nodeRenderLODById,
        previewNode,
        relatedHighlight,
        resourceReferenceByNodeId,
        selectedNodeBounds,
        selectedVideoNodes,
        skillMentionReferences,
        superResolveNode,
        toolbarNode,
        upscaleNode,
        candidateNodes,
        immediateRenderNodeIds,
        renderViewBounds,
    } = useMtdadaRenderModel({
        nodes,
        connections,
        assets,
        viewport,
        viewportSize: size,
        selectedNodeIds,
        dragPreview,
        collapsingBatchIds,
        addedSkills,
        previsScenes: currentProject?.previsScenes,
        infoNodeId,
        cropNodeId,
        regionEditNodeId,
        imageEditNodeId,
        annotationNodeId,
        splitNodeId: null,
        upscaleNodeId,
        superResolveNodeId,
        angleNodeId,
        lightingNodeId,
        emotionNodeId,
        previewNodeId,
        contextMenu,
        previsNodeId,
        scriptEditorNodeId,
        dialogNodeId,
    });
    // 单独选中背板时没有多选包围框，用背板自身的范围承载批量连线手柄。
    const singleSelectedFrame = selectedNodeIds.size === 1 ? nodeById.get([...selectedNodeIds][0]) : undefined;
    const batchConnectionBounds = useMemo(() => {
        if (selectedNodeBounds) return selectedNodeBounds;
        if (!isFrameNode(singleSelectedFrame) || !batchSourceNodeIds.length) return null;
        return { left: singleSelectedFrame.position.x, top: singleSelectedFrame.position.y, width: singleSelectedFrame.width, height: singleSelectedFrame.height, count: 1 };
    }, [batchSourceNodeIds.length, selectedNodeBounds, singleSelectedFrame]);

    const filterSceneConnections = useCallback(
        (entries: typeof displayConnections) =>
            filterBatchCellConnections(
                filterMtdadaDisplayConnections(entries, {
                    enabled: hideNodeConnections,
                    hoveredNodeId,
                    selectedNodeIds,
                    activeNodeId,
                    selectedConnectionId,
                }),
                batchScrollById,
                selectedConnectionId,
            ),
        [activeNodeId, batchScrollById, hideNodeConnections, hoveredNodeId, selectedConnectionId, selectedNodeIds],
    );
    useEffect(() => {
        setNodes((current) => {
            let changed = false;
            const next = current.map((node) => {
                const references = mentionReferencesByNodeId.get(node.id);
                const savedPrompt = node.metadata?.composerContent ?? node.metadata?.prompt;
                if (!references?.length || !savedPrompt?.includes("@[node:")) return node;
                const normalizedPrompt = normalizeMtdadaNodeMentionTokens(savedPrompt, references);
                if (normalizedPrompt === savedPrompt) return node;
                changed = true;
                return {
                    ...node,
                    metadata: node.metadata?.composerContent !== undefined ? { ...node.metadata, composerContent: normalizedPrompt } : { ...node.metadata, prompt: normalizedPrompt },
                };
            });
            return changed ? next : current;
        });
    }, [mentionReferencesByNodeId, setNodes]);
    const dialogNode = dialogNodeId ? nodeById.get(dialogNodeId) || null : null;
    useMtdadaVideoDraftRecovery(projectId, dialogNode, effectiveConfig, nodesRef, setNodes);
    const dialogDraftStage = dialogNode?.type === MtdadaNodeType.Video ? dialogNode.metadata?.videoDraftStage : undefined;
    const hasVideoDraftActions = (dialogDraftStage === "draft_ready" || dialogDraftStage === "final_generating") && Boolean(dialogNode?.metadata?.videoDraftSourceTaskId);
    const showVideoDraftFinal = hasVideoDraftActions && dialogNodeId === videoDraftFinalNodeId;
    const referencePickTarget = !showVideoDraftFinal && mtdadaView === "mtdada" && referencePickSession && referencePickSession.projectId === projectId && dialogNode?.id === referencePickSession.nodeId && !dialogNode.metadata?.locked ? dialogNode : null;
    const referencePickTargetId = referencePickTarget?.id;
    const closeReferencePick = useCallback(() => setReferencePickSession(null), []);
    useEffect(() => {
        if (referencePickSession && !referencePickTargetId) closeReferencePick();
    }, [closeReferencePick, referencePickSession, referencePickTargetId]);

    const referencePickStates = useMemo(() => {
        if (!referencePickTarget) return undefined;
        const targetId = referencePickTarget.id;
        const configId = mtdadaResourceMentionConfigId(nodes, connections, targetId);
        const receiverId = mtdadaResourceMentionReceiverId(nodes, connections, targetId);
        const receiverLocked = Boolean(nodeById.get(receiverId)?.metadata?.locked);
        const removable = new Set(connections.filter(({ toNodeId }) => toNodeId === targetId || (toNodeId === configId && !nodeById.get(toNodeId)?.metadata?.locked)).map(({ fromNodeId }) => fromNodeId));
        const connected = new Set((mentionReferencesByNodeId.get(targetId) ?? []).filter((item) => item.active).map(({ nodeId }) => nodeId));
        const cycleNodeIds = mtdadaReferenceCycleNodeIds(connections, receiverId);
        const disallowedTypes = getDisallowedMtdadaReferenceTypes(referencePickTarget.type);
        const states = new Map<string, MtdadaReferencePickState>([[targetId, "target"]]);
        for (const reference of resourceReferenceByNodeId.values()) {
            const { nodeId, kind } = reference;
            if (nodeId === targetId) continue;
            if (connected.has(nodeId)) {
                states.set(nodeId, removable.has(nodeId) ? "selected" : "linked");
                continue;
            }
            const canSelect = !receiverLocked && !cycleNodeIds.has(nodeId) && kind !== "tool" && kind !== "skill" && isMtdadaReferenceTypeAllowed(disallowedTypes, kind);
            states.set(nodeId, canSelect ? "available" : "blocked");
        }
        return states;
    }, [connections, mentionReferencesByNodeId, nodeById, nodes, referencePickTarget, resourceReferenceByNodeId]);

    const commitMtdadaReference = useCallback(
        (targetId: string, sourceId: string, nextNodes = nodesRef.current) => {
            const linked = connectMtdadaResourceMention(nextNodes, connectionsRef.current, targetId, sourceId, nanoid());
            nodesRef.current = linked.nodes;
            connectionsRef.current = linked.connections;
            setNodes(linked.nodes);
            setConnections(linked.connections);
            return linked.reference;
        },
        [connectionsRef, nodesRef, setConnections, setNodes],
    );

    const pickMtdadaReference = useCallback(
        (sourceId: string) => {
            if (!referencePickTargetId) return;
            const state = referencePickStates?.get(sourceId);
            const reference = resourceReferenceByNodeId.get(sourceId);
            if (!reference) return;
            if (state === "selected") handleRemoveNodeReference(referencePickTargetId, reference);
            if (state === "available") {
                try {
                    commitMtdadaReference(referencePickTargetId, sourceId);
                } catch (cause) {
                    message.warning(cause instanceof Error ? cause.message : "素材引用失败");
                }
            }
        },
        [commitMtdadaReference, handleRemoveNodeReference, message, referencePickStates, referencePickTargetId, resourceReferenceByNodeId],
    );
    // dragPreview is published on the same pointer-down frame as isNodeDragging.
    // Treat either signal as moving so floating editors disappear before the
    // first preview transform is painted and never affect drag layout.
    const isMtdadaNodeMoving = isNodeDragging || Boolean(dragPreview?.nodeIds.size);
    const deferDragOverlays = useDeferredValue(isMtdadaNodeMoving);
    const dramaAdoptNode = drama.adoptNodeId ? nodeById.get(drama.adoptNodeId) || null : null;
    const comparedImages = comparedImageIds?.map((id) => nodeById.get(id)).filter((node): node is MtdadaNodeData => Boolean(node)) || [];
    const selectionImages = nodes.filter((node) => selectedNodeIds.has(node.id) && node.type === MtdadaNodeType.Image && Boolean(node.metadata?.content || node.metadata?.storageKey));
    const canCreateImageCollage = selectionImages.length === selectedNodeIds.size && selectionImages.length >= 2 && selectionImages.length <= COLLAGE_MAX_IMAGES;
    const mediaVersionNode = mediaVersionNodeId ? nodeById.get(mediaVersionNodeId) || null : null;
    const frameNode = frameDialogNodeId ? nodeById.get(frameDialogNodeId) || null : null;
    const segmentNode = segmentDialogNodeId ? nodeById.get(segmentDialogNodeId) || null : null;
    const videoProcessingNode = videoProcessingDialog ? nodeById.get(videoProcessingDialog.nodeId) || null : null;
    const videoProcessingModels = useMemo(() => ({ enhance: listVideoProcessingModels(effectiveConfig, "enhance"), depth: listVideoProcessingModels(effectiveConfig, "depth") }), [effectiveConfig]);
    const textEditorNode = textEditorNodeId ? nodeById.get(textEditorNodeId) || null : null;
    const characterReferenceNode = characterReferenceNodeId ? nodeById.get(characterReferenceNodeId) || null : null;
    const drawingNode = drawingNodeId ? nodeById.get(drawingNodeId) || null : null;
    const artCritiqueNode = artCritiqueNodeId ? nodeById.get(artCritiqueNodeId) || null : null;
    const artCritiqueInputs = artCritiqueNode
        ? connections
              .filter((connection) => connection.toNodeId === artCritiqueNode.id)
              .sort((left, right) => left.id.localeCompare(right.id))
              .map((connection) => nodeById.get(connection.fromNodeId))
              .filter((node): node is MtdadaNodeData => Boolean(node))
        : [];
    const pendingConnectionSourceNode = pendingConnectionCreate?.connection.handleType === "source" ? nodeById.get(pendingConnectionCreate.connection.nodeId) : null;
    const canCreateDrawingFromConnection = !pendingConnectionCreate?.batchSourceNodeIds?.length && pendingConnectionSourceNode?.type === MtdadaNodeType.Image && Boolean(pendingConnectionSourceNode.metadata?.content);

    const openTextNodeEditor = useCallback((node: MtdadaNodeData) => {
        if (node.type !== MtdadaNodeType.Text) return;
        setSelectedNodeIds(new Set([node.id]));
        setSelectedConnectionId(null);
        setContextMenu(null);
        setDialogNodeId(null);
        if (node.metadata?.workflowKind === "character" && (node.metadata.characterAssetId || node.metadata.officialAssetId)) {
            setCharacterReferenceNodeId(node.id);
            return;
        }
        setTextEditorNodeId(node.id);
    }, []);

    const openDrawingNode = useCallback((node: MtdadaNodeData) => {
        if (node.type !== MtdadaNodeType.Drawing) return;
        setSelectedNodeIds(new Set([node.id]));
        setSelectedConnectionId(null);
        setContextMenu(null);
        setDialogNodeId(null);
        setDrawingNodeId(node.id);
    }, []);

    const openArtCritique = useCallback((node: MtdadaNodeData) => {
        if (node.type !== ART_CRITIQUE_NODE_TYPE) return;
        setSelectedNodeIds(new Set([node.id]));
        setSelectedConnectionId(null);
        setContextMenu(null);
        setDialogNodeId(null);
        setArtCritiqueNodeId(node.id);
    }, []);
    const duplicateNodeFromContent = useCallback((node: MtdadaNodeData) => duplicateNode(node.id), [duplicateNode]);
    const deleteNodeFromContent = useCallback((node: MtdadaNodeData) => deleteNodes(new Set([node.id])), [deleteNodes]);
    const updateNodeFromContent = useCallback((nodeId: string, update: (node: MtdadaNodeData) => MtdadaNodeData) => {
        setNodesState((current) => {
            const next = updateMtdadaNode(current, nodeId, update);
            nodesRef.current = next;
            return next;
        });
    }, []);
    const getNodeFromContent = useCallback((nodeId: string) => nodesRef.current.find((node) => node.id === nodeId), []);
    const pendingMediaUpdatesRef = useRef(new Map<string, (node: MtdadaNodeData) => MtdadaNodeData>());
    const mediaUpdateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const updateMediaNodeFromContent = useCallback((nodeId: string, update: (node: MtdadaNodeData) => MtdadaNodeData) => {
        const previous = pendingMediaUpdatesRef.current.get(nodeId);
        pendingMediaUpdatesRef.current.set(nodeId, previous ? (node) => update(previous(node)) : update);
        if (mediaUpdateTimerRef.current) return;
        mediaUpdateTimerRef.current = setTimeout(() => {
            const updates = pendingMediaUpdatesRef.current;
            pendingMediaUpdatesRef.current = new Map();
            mediaUpdateTimerRef.current = null;
            if (!updates.size) return;
            setNodesState((current) => {
                const next = updateMtdadaNodes(current, updates);
                nodesRef.current = next;
                return next;
            });
        }, 120);
    }, []);
    const updateNodeMetadataFromContent = useCallback(
        (nodeId: string, patch: MtdadaNodeMetadata) => {
            updateNodeFromContent(nodeId, (node) => ({ ...node, metadata: { ...node.metadata, ...patch } }));
        },
        [updateNodeFromContent],
    );
    const mtdadaNodeActions = useMemo<MtdadaNodeActionContextValue>(
        () => ({
            upload: replaceMtdadaNodeMedia,
            download: downloadNodeImage,
            duplicate: duplicateNodeFromContent,
            deleteNode: deleteNodeFromContent,
            updateMetadata: updateNodeMetadataFromContent,
            updateNode: updateNodeFromContent,
            getNode: getNodeFromContent,
            updateMediaNode: updateMediaNodeFromContent,
            openArtCritique,
            addPanoramaCaptureNode,
            extractLayerMaterials,
            toggleBatchExpanded,
            openMediaVersions: (node: MtdadaNodeData) => setMediaVersionNodeId(node.id),
            dramaStaleNodeIds: drama.staleNodeIds,
            refreshFromDrama: drama.active ? drama.refreshNode : undefined,
        }),
        [
            addPanoramaCaptureNode,
            deleteNodeFromContent,
            downloadNodeImage,
            drama.active,
            drama.refreshNode,
            drama.staleNodeIds,
            duplicateNodeFromContent,
            extractLayerMaterials,
            getNodeFromContent,
            openArtCritique,
            replaceMtdadaNodeMedia,
            updateMediaNodeFromContent,
            updateNodeFromContent,
            updateNodeMetadataFromContent,
            toggleBatchExpanded,
        ],
    );
    const { dismissLastAgentChange, lastAgentChange, undoAgentOps, viewLastAgentChange } = useMtdadaOperationHistory({
        projectId,
        domainProjectId: currentProject?.projectId,
        projectTitle: currentProject?.title || "未命名画布",
        nodes,
        connections,
        selectedNodeIds,
        viewport,
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        viewportRef,
        generateNodeRef,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setViewport,
        setContextMenu,
        focusSelection: fitMtdadaSelection,
    });

    const { selectMtdadaStyle, styleApplying } = useMtdadaStyleWorkflow({
        mtdadaId: projectId,
        domainProjectId: currentProject?.projectId,
        nodesRef,
        selectedNodeIdsRef,
        getMtdadaCenter,
        setNodes,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setDialogNodeId,
        setStylePickerOpen,
    });

    const { addPrevisToMtdada, applyPrevisOutput, createPrevisShot, openPrevisWorkbench, prepareDramaPrevis, savePrevisScene } = useMtdadaPrevis({
        projectId,
        domainProjectId: currentProject?.projectId,
        previsNodeId,
        previsScenes: currentProject?.previsScenes || [],
        nodesRef,
        connectionsRef,
        getMtdadaCenter,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setPrevisNodeId,
        updateProject,
    });

    dramaPrevisRef.current = async (request, editor) => {
        const nodeId = await prepareDramaPrevis(request);
        setDramaPrevisEntry({ nodeId, mode: editor === "timeline" ? "animate" : "layout" });
        setPrevisNodeId(nodeId);
    };

    const {
        activateStep: activateShortDramaStep,
        createPipeline: createShortDramaPipeline,
        guideCollapsed: shortDramaGuideCollapsed,
        openStoryInput,
        progress: shortDramaProgress,
        setGuideCollapsed: setShortDramaGuideCollapsed,
        skipGuide: skipShortDramaGuide,
    } = useMtdadaShortDrama({
        nodes,
        connections,
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        getMtdadaCenter,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setStylePickerOpen,
        fitMtdadaSelection,
        focusMtdadaNode,
        openTextEditor: openTextNodeEditor,
    });

    const shortDramaGuide = shortDramaEnabled && !currentProject?.projectId && shortDramaProgress.active ? { progress: shortDramaProgress, collapsed: shortDramaGuideCollapsed, onToggle: () => setShortDramaGuideCollapsed((value) => !value) } : undefined;

    const clearMtdada = useCallback(() => {
        const drawingIds = nodesRef.current.flatMap((node) => (node.type === MtdadaNodeType.Drawing && node.metadata?.drawingId ? [node.metadata.drawingId] : []));
        if (drawingIds.length) {
            void Promise.all(drawingIds.map((drawingId) => removeMtdadaDrawing(projectId, drawingId))).catch(() => message.warning("画布已清空，但部分本地绘图缓存清理失败"));
        }
        setNodes([]);
        setConnections([]);
        setTextEditorNodeId(null);
        setDrawingNodeId(null);
        setInfoNodeId(null);
        setCropNodeId(null);
        setRegionEditNodeId(null);
        setAnnotationNodeId(null);
        setAngleNodeId(null);
        setLightingNodeId(null);
        setEmotionNodeId(null);
        setPreviewNodeId(null);
        setRunningNodeId(null);
        setArtCritiqueNodeId(null);
        deselectMtdada();
        setClearConfirmOpen(false);
        clearMtdadaFiles();
    }, [clearMtdadaFiles, deselectMtdada, message, nodesRef, projectId, setEmotionNodeId]);

    useMtdadaKeyboard({
        // 资产视图覆盖画布时，删除、粘贴、撤销等画布快捷键不能作用到看不见的节点上。
        enabled: projectLoaded && mtdadaView === "mtdada",
        nodesRef,
        selectedNodeIdsRef,
        selectedConnectionId,
        selectedConnectionIdsRef,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setSelectedConnectionIds,
        setContextMenu,
        setShortcutRequestNonce,
        setInfoNodeId,
        setCropNodeId,
        setRegionEditNodeId,
        setAnnotationNodeId,
        saveMtdadaProject,
        zoomToActualSize,
        fitMtdadaContent,
        fitMtdadaSelection,
        undoMtdada,
        redoMtdada,
        cancelSelectionBox,
        copySelectedNodes,
        pasteCopiedNodes,
        restoreCopiedNodesFromText,
        shouldPreferCopiedNodes,
        pasteSystemClipboard,
        deleteNodes,
        deleteConnection,
        deselectMtdada,
        onExitReferencePick: referencePickTargetId ? closeReferencePick : undefined,
        zoomMtdadaIn,
        zoomMtdadaOut,
        focusMode,
        exitFocusMode,
        toggleFocusMode,
        onOpenSearch: () => setNodeSearchOpen(true),
        beginBatchConnection: () => {
            const selected = selectedNodeIdsRef.current;
            const hasFrame = [...selected].some((id) => isFrameNode(nodesRef.current.find((node) => node.id === id)));
            if (selected.size > 1 || hasFrame) beginBatchConnectionMode(batchSourceNodeIdsRef.current);
        },
    });

    const startTitleEditing = useCallback(() => {
        setTitleDraft(currentProject?.title || "未命名画布");
        setTitleEditing(true);
    }, [currentProject?.title]);

    const finishTitleEditing = useCallback(() => {
        const nextTitle = titleDraft.trim();
        if (nextTitle) renameCurrentProject(nextTitle);
        setTitleEditing(false);
    }, [renameCurrentProject, titleDraft]);

    const pasteAtPosition = useCallback(
        (position: Position) => {
            if (shouldPreferCopiedNodes() && pasteCopiedNodes(position)) return;
            void (async () => {
                try {
                    // 标记写入成功时仍优先系统图片，兼容截图和从外部应用复制的媒体。
                    const handled = await pasteSystemClipboard(position);
                    if (!handled) pasteCopiedNodes(position);
                } catch {
                    if (!pasteCopiedNodes(position)) message.warning("无法读取剪贴板内容");
                }
            })();
        },
        [message, pasteCopiedNodes, pasteSystemClipboard, shouldPreferCopiedNodes],
    );

    const copyingNodeContentRef = useRef(false);
    const copyNodeContentToClipboard = useCallback(
        async (node: MtdadaNodeData | null) => {
            if (copyingNodeContentRef.current) return;
            copyingNodeContentRef.current = true;
            releaseCopiedNodesPastePriority();
            if (!node) {
                copyingNodeContentRef.current = false;
                message.warning("没有可复制的内容");
                return;
            }

            try {
                const content = node.metadata?.content?.trim();
                const resourceId = [MtdadaNodeType.Image, MtdadaNodeType.Video, MtdadaNodeType.Audio].includes(node.type as MtdadaNodeType) ? resourceIdFromStorageKey(node.metadata?.storageKey) : "";
                // Resource-backed media must use the central access contract. This keeps
                // copy operations on the configured CDN/OSS URL instead of copying the
                // platform file endpoint or a stale URL persisted in mtdada metadata.
                const copySource = resourceId ? resolveResourceAccessURL((await getResourceAccess(`resource:${resourceId}`, "copy")).url) : content || "";
                if (!copySource) throw new Error("没有可复制的内容");
                if (node.type === MtdadaNodeType.Image) {
                    try {
                        await copyImageToSystemClipboard(copySource, node.metadata?.storageKey);
                        message.success("图片已复制到剪贴板");
                        return;
                    } catch (imageErr) {
                        const fallbackUrl = new URL(copySource, window.location.href).toString();
                        if (navigator.clipboard?.writeText) {
                            await navigator.clipboard.writeText(fallbackUrl).catch(() => undefined);
                            message.info("由于浏览器未获得焦点，已为您复制图片地址");
                            return;
                        }
                        if (await copyToClipboard(fallbackUrl)) {
                            message.info("由于浏览器未获得焦点，已为您复制图片地址");
                            return;
                        }
                        throw imageErr;
                    }
                }

                if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(copySource);
                else if (!copyToClipboard(copySource)) throw new Error("当前浏览器不支持写入剪贴板");
                message.success(node.type === MtdadaNodeType.Text ? "文本已复制" : "内容链接已复制");
            } catch (error) {
                message.error(error instanceof Error ? error.message : "复制失败，请检查浏览器剪贴板权限");
            } finally {
                copyingNodeContentRef.current = false;
            }
        },
        [message, releaseCopiedNodesPastePriority],
    );

    const copyNodeMediaUrlToClipboard = useCallback(
        async (node: MtdadaNodeData | null) => {
            releaseCopiedNodesPastePriority();
            try {
                const storageKey = node?.metadata?.storageKey;
                const content = node?.metadata?.content?.trim();
                const resourceId = resourceIdFromStorageKey(storageKey);
                const mediaPath = content && !content.startsWith("data:") && !content.startsWith("blob:") ? content : "";
                const mediaURL = resourceId ? resolveResourceAccessURL((await getResourceAccess(`resource:${resourceId}`, "copy")).url) : mediaPath ? new URL(mediaPath, window.location.href).toString() : "";
                if (!mediaURL) throw new Error("当前媒体只有本地内容，没有可复制的地址");
                if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(mediaURL);
                else if (!(await copyToClipboard(mediaURL))) throw new Error("当前浏览器不支持写入剪贴板");
                message.success(node?.type === MtdadaNodeType.Video ? "视频地址已复制" : "图片地址已复制");
            } catch (error) {
                message.error(error instanceof Error ? error.message : "媒体地址复制失败");
            }
        },
        [message, releaseCopiedNodesPastePriority],
    );

    const uploadNodeImageToArkPrivateAsset = useCallback(
        async (node: MtdadaNodeData) => {
            if (node.type !== MtdadaNodeType.Image || !node.metadata?.content) {
                message.warning("请选择一张可用图片后再上传");
                return;
            }
            if (arkPrivateAssetUploadNodeId === node.id) return;
            const feedbackKey = `ark-private-asset-${node.id}`;
            setArkPrivateAssetUploadNodeId(node.id);
            message.loading({ key: feedbackKey, content: "正在保存并上传到方舟素材库...", duration: 0 });
            try {
                let resourceID = resourceIdFromStorageKey(node.metadata.storageKey);
                let persistedNode = node;
                if (!resourceID) {
                    const uploaded = await uploadImage(node.metadata.content);
                    resourceID = resourceIdFromStorageKey(uploaded.storageKey);
                    if (!resourceID) throw new Error("图片未能保存到系统素材库，请检查对象存储配置后重试");
                    handleConfigNodeChange(node.id, imageMetadata(uploaded));
                    persistedNode = { ...node, metadata: { ...node.metadata, ...imageMetadata(uploaded) } };
                }
                const asset = await ensureMtdadaNodeAsset({ mtdadaId: projectId, domainProjectId: currentProject?.projectId, node: persistedNode, source: "mtdada-manual" });
                handleConfigNodeChange(node.id, { assetId: asset.assetId });
                await syncResourceToArkPrivateAsset(resourceID);
                message.success({ key: feedbackKey, content: "已同步到方舟素材库，Seedance 将自动复用该素材", duration: 4 });
            } catch (error) {
                message.error({ key: feedbackKey, content: error instanceof Error ? error.message : "上传到方舟素材库失败", duration: 5 });
            } finally {
                setArkPrivateAssetUploadNodeId((current) => (current === node.id ? null : current));
            }
        },
        [arkPrivateAssetUploadNodeId, currentProject?.projectId, handleConfigNodeChange, message, projectId],
    );

    const confirmUploadNodeImageToArkPrivateAsset = useCallback(
        (node: MtdadaNodeData) => {
            modal.confirm({
                title: "上传到方舟素材库",
                content: "仅可上传你拥有肖像、版权或其他合法使用权的图片。方舟审核通过后，Seedance 会使用受控素材标识生成视频。",
                okText: "确认拥有使用权并上传",
                cancelText: "取消",
                onOk: () => uploadNodeImageToArkPrivateAsset(node),
            });
        },
        [modal, uploadNodeImageToArkPrivateAsset],
    );

    const handleMtdadaContextMenu = useCallback(
        (event: ReactMouseEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (target?.closest("[data-node-id],[data-connection-id]")) return;

            event.preventDefault();
            event.stopPropagation();
            if (target?.closest("[data-mtdada-no-zoom],.ant-modal,.ant-popover,.ant-dropdown")) {
                setContextMenu(null);
                return;
            }

            closeConnectionCreateMenu();
            setContextMenu({ type: "mtdada", x: event.clientX, y: event.clientY, position: screenToMtdada(event.clientX, event.clientY) });
        },
        [closeConnectionCreateMenu, screenToMtdada],
    );

    const handleNodeContextMenu = useCallback(
        (event: ReactMouseEvent, id: string) => {
            event.preventDefault();
            event.stopPropagation();
            setSelectedNodeIds((current) => {
                if (current.has(id) && current.size > 1) return current;
                return new Set([id]);
            });
            setSelectedConnectionId(null);
            closeConnectionCreateMenu();
            setDialogNodeId(null);
            setContextMenu({ type: "node", x: event.clientX, y: event.clientY, nodeId: id });
        },
        [closeConnectionCreateMenu],
    );

    const handleGenerateNode = useMtdadaGenerationExecutor({
        projectId,
        domainProjectId: currentProject?.projectId,
        addedSkills,
        assets,
        nodesRef,
        connectionsRef,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setDialogNodeId,
        setRunningNodeId,
        startGenerationRequest,
        finishGenerationRequest,
        bindGenerationTask,
        applyGenerationTaskResult,
    });
    useEffect(() => {
        generateNodeRef.current = handleGenerateNode;
    }, [handleGenerateNode]);

    const { enqueueGenerationBatch, retryFailedBatchItems, stopRemainingBatchItems } = useMtdadaGenerationBatches({
        projectId,
        projectLoaded,
        nodes,
        nodesRef,
        connectionsRef,
        assets,
        setNodes,
        handleGenerateNode,
    });

    const {
        addReferenceColumn: addBatchReferenceColumn,
        addRow: addBatchRow,
        batchGenDialogConfig,
        batchGenDialogConcurrency,
        batchGenDialogOpen,
        batchGenDialogRowCount,
        closeBatchGenDialog,
        confirmBatchGenDialog,
        generateRows: generateBatchRows,
        patchTable: patchBatchTable,
        removeReferenceColumn: removeBatchReferenceColumn,
        removeRow: removeBatchRow,
        reorderReferenceColumns: reorderBatchReferenceColumns,
        updateRow: updateBatchRow,
    } = useMtdadaBatchTable({
        assets,
        nodesRef,
        connectionsRef,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        enqueueGenerationBatch,
    });

    useEffect(() => {
        if (!projectLoaded) return;
        setNodes((current) => {
            let changed = false;
            const next = current.map((node) => {
                const promoted = promoteLegacyBatchTableSize(node);
                if (promoted !== node) changed = true;
                return promoted;
            });
            return changed ? next : current;
        });
    }, [projectLoaded, setNodes]);

    const { addScriptRow, createAndGenerateScriptVideos, createScriptActionBoards, createScriptImageNodes, createScriptVideoNodes, generateScriptImages, generateScriptRows, generateScriptVideos, removeScriptRow, replaceScriptRows, updateScriptRow } =
        useMtdadaStoryboard({
            projectId,
            addedSkills,
            nodesRef,
            connectionsRef,
            setNodes,
            setConnections,
            setSelectedNodeIds,
            enqueueGenerationBatch,
        });

    const createStoryboardFromBatchTable = useCallback(
        async (tableNodeId: string) => {
            const tableNode = nodesRef.current.find((node) => node.id === tableNodeId && node.type === MtdadaNodeType.BatchTable);
            const table = tableNode?.metadata?.batchTable;
            if (!tableNode || !table || table.contentKind !== "storyboard") return;
            const rows = storyboardRowsFromBatchTable(table);
            if (!rows.length) return message.warning("当前表格没有可用的分镜行");
            const sourceIds = Array.from(
                new Set([...(table.storyboardSourceNodeIds || []), ...connectionsRef.current.filter((connection) => connection.toNodeId === tableNodeId && connection.relation !== "batch-output").map((connection) => connection.fromNodeId)]),
            ).filter((id) => nodesRef.current.some((node) => node.id === id));
            const sourceVideo = sourceIds.map((id) => nodesRef.current.find((node) => node.id === id)).find((node): node is MtdadaNodeData => node?.type === MtdadaNodeType.Video);
            const keyframeTimesMs = rows.map(storyboardKeyframeTime).filter((value): value is number => value !== undefined);
            const useKeyframes = Boolean(sourceVideo && keyframeTimesMs.length);
            const scriptSpec = getNodeSpec(MtdadaNodeType.Script);
            const scriptNode = createMtdadaNode(
                MtdadaNodeType.Script,
                {
                    x: tableNode.position.x + tableNode.width + 160 + scriptSpec.width / 2,
                    y: tableNode.position.y + Math.max(tableNode.height, scriptSpec.height) / 2,
                },
                {
                    storyboard: { rows, visibleColumns: cinematicStoryboardColumns(), referenceNodeIds: sourceIds },
                    storyboardVideoInputMode: useKeyframes ? "keyframe" : "direct",
                    workflowKind: "storyboard",
                    workflowTitle: table.storyboardTitle || "视频脚本",
                    composerContent: table.storyboardTitle || "来自多维表格的视频分镜脚本",
                    status: "idle",
                },
            );
            scriptNode.title = table.storyboardTitle || "视频脚本";
            const nextConnections = [...connectionsRef.current, ...sourceIds.map((sourceId) => ({ id: nanoid(), fromNodeId: sourceId, toNodeId: scriptNode.id, toHandleId: "storyboard:context", relation: "storyboard-asset-reference" as const }))];
            const nextNodes = [...nodesRef.current, scriptNode];
            nodesRef.current = nextNodes;
            connectionsRef.current = nextConnections;
            setNodes(nextNodes);
            setConnections(nextConnections);
            setSelectedNodeIds(new Set([scriptNode.id]));
            setDialogNodeId(null);
            if (sourceVideo && keyframeTimesMs.length) {
                const frameNodes = await extractVideoFrames(sourceVideo, { timesMs: keyframeTimesMs });
                if (frameNodes.length) {
                    const withFrames = nodesRef.current.map((node) =>
                        node.id === scriptNode.id
                            ? {
                                  ...node,
                                  metadata: {
                                      ...node.metadata,
                                      storyboard: {
                                          ...node.metadata?.storyboard,
                                          rows: bindStoryboardKeyframes(node.metadata?.storyboard?.rows || rows, frameNodes, sourceVideo.id),
                                          visibleColumns: cinematicStoryboardColumns(),
                                          referenceNodeIds: sourceIds,
                                      },
                                  },
                              }
                            : node,
                    );
                    nodesRef.current = withFrames;
                    setNodes(withFrames);
                    message.success(`已创建视频脚本并自动抽取 ${frameNodes.length} 个关键帧，点击“生成视频”继续`);
                } else {
                    message.warning("视频脚本已创建，但关键帧抽取失败；请检查视频是否已保存或允许跨域读取");
                }
            } else {
                message.success(`已创建视频脚本：${rows.length} 个镜头`);
            }
        },
        [connectionsRef, extractVideoFrames, message, nodesRef, setConnections, setDialogNodeId, setNodes, setSelectedNodeIds],
    );

    const handleRetryNode = useMtdadaGenerationRetry({
        projectId,
        domainProjectId: currentProject?.projectId,
        addedSkills,
        assets,
        nodesRef,
        connectionsRef,
        setNodes,
        setRunningNodeId,
        startGenerationRequest,
        finishGenerationRequest,
        bindGenerationTask,
        applyGenerationTaskResult,
    });
    // “重新获取结果”：只接回节点已绑定的原任务（轮询中断或结果回写失败），不重新提交生成。
    const reloadMtdadaNodeResource = useCallback(
        async (node: MtdadaNodeData) => {
            if (!mtdadaNodeCanResyncTask(node.metadata, node.type)) return;
            await resyncGenerationTaskNode(node);
        },
        [resyncGenerationTaskNode],
    );
    const reconcileImageBatchRootNode = useCallback(
        (rootId: string) => {
            setNodes((current) => {
                const root = current.find((item) => item.id === rootId);
                if (!root) return current;
                const reconciled = reconcileImageBatchRoot(root, current);
                return current.map((item) => (item.id === root.id ? reconciled : item));
            });
        },
        [setNodes],
    );
    const retryImageBatchChildren = useCallback(
        (rootId: string, children: MtdadaNodeData[]) => {
            const childIds = children.map((child) => child.id);
            setNodes((current) => markImageBatchRetrying(rootId, childIds, current));
            void Promise.allSettled(
                children.map(async (child) => {
                    await handleRetryNode(child);
                    setNodes((current) => current.map((item) => (item.id === child.id ? restoreUnsubmittedImageBatchChild(item, child) : item)));
                }),
            ).finally(() => reconcileImageBatchRootNode(rootId));
        },
        [handleRetryNode, reconcileImageBatchRootNode, setNodes],
    );

    const generateImageFromTextNode = useCallback(
        (node: MtdadaNodeData) => {
            if (workspaceTeamId) {
                message.info("团队空间当前仅支持文本生成，图片和视频模型暂不可用");
                return;
            }
            const prompt = (node.metadata?.content || node.metadata?.prompt || "").trim();
            if (!prompt) {
                message.warning("文本节点为空，无法生图");
                return;
            }
            const sourceNode = nodesRef.current.find((item) => item.id === node.id);
            if (!sourceNode) return;
            const nodeSize = getNodeSpec(MtdadaNodeType.Image);
            const imageNode = createMtdadaNode(
                MtdadaNodeType.Image,
                {
                    x: sourceNode.position.x + sourceNode.width + 96 + nodeSize.width / 2,
                    y: sourceNode.position.y + sourceNode.height / 2,
                },
                {
                    prompt: "@文本1",
                    composerContent: "@文本1",
                    model: effectiveConfig.imageModel || effectiveConfig.model,
                    size: effectiveConfig.size,
                    quality: effectiveConfig.quality,
                    transparentBackground: effectiveConfig.transparentBackground,
                    count: getGenerationCount(effectiveConfig.mtdadaImageCount || effectiveConfig.count),
                },
            );
            imageNode.title = "图片生成";
            const connection = { id: nanoid(), fromNodeId: sourceNode.id, toNodeId: imageNode.id };
            const nextNodes = nodesRef.current.map((item) => (item.id === sourceNode.id ? { ...item, metadata: { ...item.metadata, content: prompt, richText: undefined, prompt, status: NODE_STATUS_SUCCESS } } : item)).concat(imageNode);
            const nextConnections = [...connectionsRef.current, connection];
            nodesRef.current = nextNodes;
            connectionsRef.current = nextConnections;
            setNodes(nextNodes);
            setConnections(nextConnections);
            setSelectedNodeIds(new Set([imageNode.id]));
            setSelectedConnectionId(null);
            setDialogNodeId(imageNode.id);
        },
        [effectiveConfig, message],
    );

    const renderMtdadaNodePanel = useCallback(
        (panelNode: MtdadaNodeData) => {
            if (panelNode.type === MtdadaNodeType.Script || panelNode.type === MtdadaNodeType.Drawing) return null;
            const supportsMtdadaReference = [MtdadaNodeType.Text, MtdadaNodeType.Image, MtdadaNodeType.Video, MtdadaNodeType.Audio].some((type) => type === panelNode.type);
            const emptyRemakeImage = panelNode.metadata?.videoRemake
                ? connectionsRef.current
                      .filter((edge) => edge.toNodeId === panelNode.id)
                      .map((edge) => nodeById.get(edge.fromNodeId))
                      .find((node) => node?.type === MtdadaNodeType.Image && !node.metadata?.content && !node.metadata?.storageKey && !node.metadata?.locked && node.metadata?.fileUpload !== "uploading")
                : undefined;
            return panelNode.type === MtdadaNodeType.Config ? (
                <MtdadaConfigComposer
                    nodeId={panelNode.id}
                    mtdadaId={projectId}
                    value={panelNode.metadata?.composerContent ?? panelNode.metadata?.prompt ?? ""}
                    inputs={configInputsById.get(panelNode.id) || []}
                    skillReferences={skillMentionReferences}
                    generationMode={panelNode.metadata?.generationMode}
                    metadata={panelNode.metadata}
                    workspaceMode={workspaceMode}
                    onChange={(composerContent) => handleConfigNodeChange(panelNode.id, { composerContent })}
                    onMetadataChange={(patch) => handleConfigNodeChange(panelNode.id, patch)}
                    onClose={() => setDialogNodeId(null)}
                />
            ) : (
                <MtdadaNodePromptPanel
                    projectId={projectId}
                    node={panelNode}
                    isRunning={isMtdadaNodeGenerating(panelNode, runningNodeId)}
                    pickingMtdadaReference={referencePickTargetId === panelNode.id}
                    onToggleMtdadaReference={
                        supportsMtdadaReference
                            ? () => {
                                  if (referencePickTargetId === panelNode.id) {
                                      closeReferencePick();
                                      return;
                                  }
                                  cancelPendingConnectionCreate();
                                  setContextMenu(null);
                                  setHoveredNodeId(null);
                                  setReferencePickSession({ projectId, nodeId: panelNode.id });
                              }
                            : undefined
                    }
                    mentionReferences={[
                        ...(mentionReferencesByNodeId.get(panelNode.id) || EMPTY_RESOURCE_REFERENCES),
                        ...buildMtdadaResourceReferences(nodesRef.current, connectionsRef.current).filter(
                            (reference) => reference.nodeId !== panelNode.id && !(mentionReferencesByNodeId.get(panelNode.id) || []).some((active) => active.nodeId === reference.nodeId),
                        ),
                    ]}
                    onAddReference={async (nodeId, reference, isCurrent = () => true) => {
                        if (reference.active || reference.kind === "skill") return reference;
                        if (!isCurrent()) return undefined;
                        const scope = getActiveUserScope();
                        try {
                            let sourceId = reference.nodeId;
                            let preparedNode: MtdadaNodeData | undefined;
                            if (reference.assetId) {
                                const target = nodesRef.current.find((node) => node.id === nodeId);
                                if (!target || target.metadata?.locked) return undefined;
                                sourceId = nodesRef.current.find((node) => node.id !== nodeId && node.metadata?.assetId === reference.assetId)?.id || "";
                                if (!sourceId) {
                                    const asset = useAssetStore.getState().assets.find((item) => item.id === reference.assetId);
                                    if (!asset) throw new Error("素材已不存在，请重新选择");
                                    const [payload] = await assetPickerSelectionToInsertPayloads([asset.id], [{ id: asset.id, title: asset.title, category: asset.category || "other", kindLabel: reference.kind, asset }]);
                                    if (scope !== getActiveUserScope() || !isCurrent() || !nodesRef.current.some((node) => node.id === nodeId && !node.metadata?.locked)) return undefined;
                                    preparedNode = await createAssetPayloadNode(payload, { x: target.position.x - 360, y: target.position.y + target.height / 2 });
                                    if (!isCurrent()) return undefined;
                                    sourceId = preparedNode.id;
                                }
                            }
                            if (scope !== getActiveUserScope() || !isCurrent() || !sourceId || sourceId === nodeId) return undefined;
                            // 导入与连接一次提交，连接校验失败时不遗留孤立素材节点。
                            const currentNodes = nodesRef.current;
                            const existingSource = reference.assetId ? currentNodes.find((node) => node.id !== nodeId && node.metadata?.assetId === reference.assetId) : undefined;
                            const nextNodes = preparedNode && !existingSource ? [...currentNodes, preparedNode] : currentNodes;
                            if (!isCurrent()) return undefined;
                            return commitMtdadaReference(nodeId, existingSource?.id || sourceId, nextNodes);
                        } catch (cause) {
                            if (scope === getActiveUserScope()) message.warning(cause instanceof Error ? cause.message : "素材引用失败");
                            return undefined;
                        }
                    }}
                    onPromptChange={handleNodePromptChange}
                    onConfigChange={handleConfigNodeChange}
                    onGenerate={handleGenerateNode}
                    onRemoveReference={handleRemoveNodeReference}
                    onReorderReferences={handleReorderNodeReferences}
                    onReplaceReference={handleReplaceNodeReference}
                    onReplaceReferenceFiles={handleReplaceNodeReferenceFiles}
                    onUploadRemakeImage={emptyRemakeImage ? () => handleUploadRequest(emptyRemakeImage.id, undefined, { preserveSelection: true }) : undefined}
                    onClose={() => setDialogNodeId(null)}
                    onNodeMouseDown={handleNodeMouseDown}
                    workspaceMode={workspaceMode}
                    referenceImageSize={mtdadaReferenceImageDimensions(panelNode.id, nodesRef.current, connectionsRef.current)}
                    onImageSettingsOpenChange={setNodeImageSettingsOpen}
                    onListGenerate={(nodeId, listPrompt) => {
                        void handleListGenerate({
                            sourceNodeId: nodeId,
                            prompt: listPrompt,
                            nodes: nodesRef.current,
                            connections: connectionsRef.current,
                            config: effectiveConfig,
                            projectId,
                            setNodes,
                            setConnections,
                            setRunningNodeId,
                            setDialogNodeId,
                        });
                    }}
                />
            );
        },
        [
            cancelPendingConnectionCreate,
            closeReferencePick,
            commitMtdadaReference,
            configInputsById,
            createAssetPayloadNode,
            effectiveConfig,
            handleConfigNodeChange,
            handleGenerateNode,
            handleNodePromptChange,
            handleRemoveNodeReference,
            handleReorderNodeReferences,
            handleReplaceNodeReference,
            handleReplaceNodeReferenceFiles,
            handleUploadRequest,
            mentionReferencesByNodeId,
            message,
            nodeById,
            projectId,
            referencePickTargetId,
            runningNodeId,
            setConnections,
            setDialogNodeId,
            setNodes,
            setRunningNodeId,
            skillMentionReferences,
            workspaceMode,
        ],
    );

    const renderMtdadaNodeContent = useCallback(
        (contentNode: MtdadaNodeData) => {
            if (contentNode.metadata?.workflowKind === "character" && (contentNode.metadata.characterAssetId || contentNode.metadata.officialAssetId)) {
                return <MtdadaCharacterReferenceNodeContent node={contentNode} />;
            }
            if (contentNode.metadata?.workflowKind === "styleboard" && !contentNode.metadata.content) {
                return <MtdadaStylePlaceholderNodeContent onChoose={() => setStylePickerOpen(true)} />;
            }
            if (contentNode.metadata?.workflowKind === "story_input") {
                return <MtdadaStoryInputNodeContent node={contentNode} onEdit={() => openStoryInput(contentNode.id)} />;
            }
            if (contentNode.type === MtdadaNodeType.BatchTable) {
                return (
                    <MtdadaBatchTableNodeContent
                        node={contentNode}
                        nodes={nodesRef.current}
                        connections={connections}
                        batch={visibleGenerationBatch(contentNode)}
                        theme={theme}
                        onPatchTable={(patch) => patchBatchTable(contentNode.id, patch)}
                        onAddRow={(afterRowId) => addBatchRow(contentNode.id, afterRowId)}
                        onRemoveRow={(rowId) => removeBatchRow(contentNode.id, rowId)}
                        onUpdateRow={(rowId, patch) => updateBatchRow(contentNode.id, rowId, patch)}
                        onFillRows={() => void batchReferences.fillColumns(contentNode.id)}
                        onGenerate={(rowIds) => void generateBatchRows(contentNode.id, rowIds)}
                        onCreateStoryboard={() => createStoryboardFromBatchTable(contentNode.id)}
                        onRetryItem={(batchId, itemId) => retryFailedBatchItems(contentNode.id, batchId, itemId)}
                        onAddReferenceColumn={() => addBatchReferenceColumn(contentNode.id)}
                        onRemoveReferenceColumn={() => removeBatchReferenceColumn(contentNode.id)}
                        onFocusOutput={(nodeId) => focusMtdadaImageNode(nodeId)}
                        onReorderReferenceColumns={(fromColumnId, toColumnId) => reorderBatchReferenceColumns(contentNode.id, fromColumnId, toColumnId)}
                        readOnly={Boolean(contentNode.metadata?.locked)}
                        onPickReference={(rowId, columnIndex) => batchReferences.pick(contentNode.id, rowId, columnIndex)}
                        onRemoveReference={(rowId, columnIndex) => batchReferences.remove(contentNode.id, rowId, columnIndex)}
                        onScrollChange={(scroll) => setBatchScrollById((previous) => (previous[contentNode.id]?.top === scroll.top && previous[contentNode.id]?.left === scroll.left ? previous : { ...previous, [contentNode.id]: scroll }))}
                        onMoveReferenceCell={(sourceRowId, sourceColumnIndex, targetRowId, targetColumnIndex) => void batchReferences.move(contentNode.id, sourceRowId, sourceColumnIndex, targetRowId, targetColumnIndex)}
                        onUploadReference={(rowId, columnIndex, file) => {
                            batchReferences.upload(contentNode.id, rowId, columnIndex, file);
                        }}
                        onConnectStart={(event, handleId) => handleConnectStart(event, contentNode.id, "target", handleId)}
                        onConnectDrop={(event, handleId) => handleConnectDrop(event, contentNode.id, handleId)}
                    />
                );
            }
            if (contentNode.type === MtdadaNodeType.Script) {
                const pipeline = deriveStoryboardPipelineProgress(contentNode, nodesRef.current, connectionsRef.current);
                return (
                    <MtdadaScriptNodeContent
                        node={contentNode}
                        nodes={nodesRef.current}
                        batch={visibleGenerationBatch(contentNode)}
                        pipeline={pipeline}
                        mentionReferences={mentionReferencesByNodeId.get(contentNode.id) || EMPTY_RESOURCE_REFERENCES}
                        onOpen={() => setScriptEditorNodeId(contentNode.id)}
                        onCreateImageNodes={() => createScriptImageNodes(contentNode.id)}
                        onCreateVideoNodes={() => createScriptVideoNodes(contentNode.id)}
                        onGenerateImages={(rowIds) => void generateScriptImages(contentNode.id, rowIds)}
                        onGenerateVideos={(rowIds) => (contentNode.metadata?.storyboardVideoInputMode === "keyframe" ? void generateScriptVideos(contentNode.id, rowIds) : void createAndGenerateScriptVideos(contentNode.id, rowIds))}
                        onVideoInputModeChange={(storyboardVideoInputMode) => handleConfigNodeChange(contentNode.id, { storyboardVideoInputMode })}
                        onCreateActionBoards={() => void createScriptActionBoards(contentNode.id)}
                        onRetryBatch={(batchId) => retryFailedBatchItems(contentNode.id, batchId)}
                        onRetryBatchItem={(batchId, itemId) => retryFailedBatchItems(contentNode.id, batchId, itemId)}
                        onStopBatch={(batchId) => stopRemainingBatchItems(contentNode.id, batchId)}
                        onAddRow={() => addScriptRow(contentNode.id)}
                        onRemoveRow={(rowId) => removeScriptRow(contentNode.id, rowId)}
                        onUpdateRow={(rowId, patch) => updateScriptRow(contentNode.id, rowId, patch)}
                        onEditAssets={(rowId) => setStoryboardAssetTarget({ nodeId: contentNode.id, rowId })}
                        onPromptChange={(composerContent) => handleConfigNodeChange(contentNode.id, { composerContent })}
                        onGenerateScript={(prompt) => void generateScriptRows(contentNode.id, prompt)}
                        onModelChange={(model) => handleConfigNodeChange(contentNode.id, { model })}
                        onShotDurationChange={(duration: StoryboardShotDuration) => handleConfigNodeChange(contentNode.id, { storyboardShotDuration: duration })}
                        onShotCountChange={(count: StoryboardShotCount) => handleConfigNodeChange(contentNode.id, { storyboardShotCount: count })}
                        workspaceMode={workspaceMode}
                        onComposerHeightChange={(height) => {
                            if (contentNode.metadata?.storyboardComposerHeight === height) return;
                            handleConfigNodeChange(contentNode.id, { storyboardComposerHeight: height });
                            const minHeight = storyboardMinNodeHeight(height);
                            if (contentNode.height < minHeight) handleNodeResize(contentNode.id, contentNode.width, minHeight);
                        }}
                        onConnectStart={(event, rowId, handleType) => handleConnectStart(event, contentNode.id, handleType, rowId === "context" ? "storyboard:context" : `row:${rowId}`)}
                        onScrollTopChange={(scrollTop) => setScriptScrollTopById((current) => (current[contentNode.id] === scrollTop ? current : { ...current, [contentNode.id]: scrollTop }))}
                    />
                );
            }
            if (contentNode.metadata?.previsSceneId) {
                return (
                    <MtdadaPrevisNodePanel
                        node={contentNode}
                        scene={currentProject?.previsScenes?.find((scene) => scene.id === contentNode.metadata?.previsSceneId) || null}
                        readNodeContent={(nodeId) => {
                            const previewNode = nodeId ? nodesRef.current.find((item) => item.id === nodeId) : undefined;
                            return previewNode ? { content: previewNode.metadata?.content, storageKey: previewNode.metadata?.storageKey } : undefined;
                        }}
                        professional={workspaceMode === "professional"}
                        onOpen={() => openPrevisWorkbench(contentNode.id)}
                    />
                );
            }
            return (
                <MtdadaConfigNodePanel
                    node={contentNode}
                    isRunning={isMtdadaNodeGenerating(contentNode, runningNodeId)}
                    inputSummary={getInputSummary(configInputsById.get(contentNode.id) || [])}
                    onConfigChange={handleConfigNodeChange}
                    onComposerToggle={() => setDialogNodeId((current) => (current === contentNode.id ? null : contentNode.id))}
                    onGenerate={(nodeId) => {
                        const target = nodesRef.current.find((item) => item.id === nodeId);
                        void handleGenerateNode(nodeId, target?.metadata?.generationMode || "image", target?.metadata?.composerContent ?? target?.metadata?.prompt ?? "");
                    }}
                    workspaceMode={workspaceMode}
                />
            );
        },
        [
            addBatchReferenceColumn,
            addBatchRow,
            addScriptRow,
            configInputsById,
            connections,
            createAndGenerateScriptVideos,
            createScriptActionBoards,
            createStoryboardFromBatchTable,
            createScriptImageNodes,
            createScriptVideoNodes,
            currentProject?.previsScenes,
            batchReferences,
            focusMtdadaImageNode,
            generateBatchRows,
            generateScriptImages,
            generateScriptRows,
            generateScriptVideos,
            handleConfigNodeChange,
            handleConnectDrop,
            handleConnectStart,
            handleGenerateNode,
            handleNodeResize,
            mentionReferencesByNodeId,
            openPrevisWorkbench,
            openStoryInput,
            patchBatchTable,
            removeBatchReferenceColumn,
            removeBatchRow,
            reorderBatchReferenceColumns,
            replaceMtdadaNodeMedia,
            removeScriptRow,
            retryFailedBatchItems,
            runningNodeId,
            stopRemainingBatchItems,
            theme,
            updateBatchRow,
            updateScriptRow,
            viewport.k,
            workspaceMode,
        ],
    );

    // 世界层是 memo 组件；连线回调保持稳定，悬停等页面状态变化时不必重排整层节点和连线。
    const handleConnectionSelect = useCallback((connectionId: string) => {
        setSelectedConnectionId(connectionId);
        setSelectedNodeIds(new Set());
        setContextMenu(null);
    }, []);
    const handleConnectionContextMenu = useCallback(
        (event: ReactMouseEvent<SVGPathElement>, connectionId: string) => {
            setSelectedConnectionId(connectionId);
            setSelectedNodeIds(new Set());
            closeConnectionCreateMenu();
            setContextMenu({ type: "connection", x: event.clientX, y: event.clientY, connectionId });
        },
        [closeConnectionCreateMenu],
    );
    const handleMtdadaNodeHoverStart = useCallback(
        (nodeId: string) => {
            if (!hideNodeConnections || nodeDraggingRef.current || referencePickTargetId) return;
            setHoveredNodeId(nodeId);
        },
        [hideNodeConnections, referencePickTargetId],
    );
    const handleMtdadaNodeHoverEnd = useCallback(
        (nodeId: string) => {
            if (hideNodeConnections) setHoveredNodeId((current) => (current === nodeId ? null : current));
        },
        [hideNodeConnections],
    );
    const retryMtdadaNode = useCallback(
        (node: MtdadaNodeData) => {
            if (node.metadata?.imageLayerWorkflow && !node.metadata.experimentalLayerPlan && !node.metadata.layerDecomposition) {
                const source = nodesRef.current.find((item) => item.id === node.metadata!.imageLayerWorkflow!.sourceNodeId);
                if (source?.metadata?.content) setLayerDecompositionNodeId(source.id);
                else message.error("拆层源图片已不存在，请重新选择图片");
                return;
            }
            if (node.type === MtdadaNodeType.Script) {
                const prompt = (node.metadata?.composerContent || node.metadata?.prompt || "").trim();
                if (!prompt) {
                    message.warning("分镜脚本缺少剧情内容，无法重试");
                    return;
                }
                void generateScriptRows(node.id, prompt);
                return;
            }
            if (node.metadata?.experimentalLayerPlan || node.metadata?.layerExtraction) {
                void handleRetryNode(node);
                return;
            }
            if (node.type === MtdadaNodeType.Image && node.metadata?.isBatchRoot) {
                const failedChildren = failedImageBatchChildren(node, nodesRef.current);
                if (!failedChildren.length) {
                    message.info("当前批次没有需要重试的失败图片");
                    return;
                }
                message.info(`正在重试 ${failedChildren.length} 个失败图片`);
                retryImageBatchChildren(node.id, failedChildren);
                return;
            }
            if (node.type === MtdadaNodeType.Image && node.metadata?.batchRootId) {
                retryImageBatchChildren(node.metadata.batchRootId, [node]);
                return;
            }
            void handleRetryNode(node);
        },
        [generateScriptRows, handleRetryNode, message, nodesRef, retryImageBatchChildren, setLayerDecompositionNodeId],
    );
    const openMtdadaNodeTaskDetails = useCallback(
        (node: MtdadaNodeData) => {
            void openNodeTaskDetails(node);
        },
        [openNodeTaskDetails],
    );
    const viewMtdadaNodeImage = useCallback((node: MtdadaNodeData) => setPreviewNodeId(node.id), []);
    const editMtdadaPrevis = useCallback((node: MtdadaNodeData) => openPrevisWorkbench(node.id), [openPrevisWorkbench]);
    const storyboardAssetNode = nodes.find((node) => node.id === storyboardAssetTarget?.nodeId);
    const storyboardAssetRow = storyboardAssetNode?.metadata?.storyboard?.rows.find((row) => row.id === storyboardAssetTarget?.rowId);
    const storyboardAssetBindings =
        storyboardAssetNode && storyboardAssetRow
            ? normalizeStoryboardAssetBindings([
                  ...(storyboardAssetRow.assetBindings || []),
                  ...storyboardRowReferenceNodeIds(storyboardAssetNode, storyboardAssetRow, nodes, connections, false)
                      .filter((id) => !storyboardAssetNode.metadata?.storyboard?.referenceNodeIds.includes(id))
                      .flatMap((id) => {
                          const node = nodes.find((item) => item.id === id);
                          const binding = node && bindingForConnectedNode(node);
                          return binding ? [binding] : [];
                      }),
              ])
            : [];
    const freeformCreateCommands = useMtdadaCreateCommands({
        workspaceMode,
        isProjectLinked: Boolean(shortDramaEnabled && currentProject?.projectId),
        handlers: {
            onAddText: () => createNode(MtdadaNodeType.Text),
            onAddImage: () => createNode(MtdadaNodeType.Image),
            onAddVideo: () => createNode(MtdadaNodeType.Video),
            onAddAudio: () => createNode(MtdadaNodeType.Audio),
            onAddScript: () => createNode(MtdadaNodeType.Script),
            onAddFrame: () => createNode(MtdadaNodeType.Frame),
            onAddFolder: createFolder,
            onAddDrawing: () => createNode(MtdadaNodeType.Drawing),
            onAddWorkflow: () => createNode(MtdadaNodeType.Config),
            onAddExtensionNode: (type) => createNode(type),
            onChooseStyle: () => setStylePickerOpen(true),
            onOpenPrevis: () => createPrevisShot("empty"),
            onUpload: () => handleUploadRequest(),
            onOpenMyAssets: () => openAssetsAtPosition(),
            onOpenProjectCharacters: () => openCharacterLibrary(),
            onOpenPoseLibrary: () => openPoseLibrary(),
        },
    });
    const emptyStateKind = resolveMtdadaEmptyStateKind({
        nodeCount: nodes.length,
        shortDramaEnabled,
        isProjectLinked: Boolean(currentProject?.projectId),
        starterMode: currentProject?.starterMode,
    });
    // 短剧精修画布：左侧换成短剧侧栏，不再显示通用工作区轨道（主页/节点/素材库/任务/历史），底部工具条收紧。
    // 关联的不是短剧（404）时 loadFailed 为真，回到普通画布。
    const dramaMtdada = Boolean(drama.dramaId) && !drama.loadFailed;
    const dramaFirstEpisode = drama.summary?.episodes.find((episode) => episode.stats.segments > 0);
    const emptyMtdadaState =
        emptyStateKind === "freeform" ? (
            <MtdadaFreeformEmptyState commands={freeformCreateCommands} />
        ) : emptyStateKind === "linked" && drama.summary ? (
            <MtdadaDramaEmptyState
                dramaName={drama.summary.project.name}
                studioPath={`/projects/${encodeURIComponent(drama.summary.project.id)}`}
                episodeLabel={dramaFirstEpisode ? `第 ${dramaFirstEpisode.number} 集` : undefined}
                onProjectEpisode={dramaFirstEpisode ? () => void drama.projectEpisode(dramaFirstEpisode.id) : undefined}
                onAddText={() => createNode(MtdadaNodeType.Text)}
            />
        ) : emptyStateKind === "linked" && drama.dramaId && !drama.loadFailed ? null : emptyStateKind === "linked" ? (
            <MtdadaLinkedProjectEmptyState
                projectName={linkedProjectQuery.data?.project.name || currentProject?.title || "项目画布"}
                hasChapter={Boolean(linkedProjectQuery.data?.units.length)}
                onAddFirstChapter={() => {
                    const first = linkedProjectQuery.data?.units.slice().sort((left, right) => left.position - right.position)[0];
                    if (first) void handleProjectChapterInsert({ id: first.id, projectId: linkedProjectId, title: first.title, position: first.position });
                }}
                onOpenAssets={() => openProjectAssets()}
                onAddText={() => createNode(MtdadaNodeType.Text)}
            />
        ) : emptyStateKind === "guided" ? (
            <MtdadaShortDramaEmptyState
                onCreatePipeline={createShortDramaPipeline}
                onSubmitPrompt={(text) => {
                    setCinematicAgentEntry(true);
                    // 有输入时直接作为首条消息提交；空输入只打开面板。
                    if (text) setAgentPrefillRequest((current) => ({ id: (current?.id ?? 0) + 1, text, autoSubmit: true }));
                    openAgent();
                }}
                onStartFreeform={() => updateProject(projectId, { starterMode: "freeform" })}
                onUpload={() => handleUploadRequest()}
                onAddText={() => createNode(MtdadaNodeType.Text)}
                onAddScript={() => createNode(MtdadaNodeType.Script)}
            />
        ) : null;
    // Agent 面板体量很大且已 memo：传入稳定引用，避免画布每次提交视口/拖拽都带着它整棵重渲染。
    const agentSelectedNodeIds = useMemo(() => Array.from(selectedNodeIds), [selectedNodeIds]);
    const agentFocusNodeRef = useRef<(nodeId: string) => void>(() => {});
    agentFocusNodeRef.current = (nodeId: string) => {
        const currentNodes = nodesRef.current;
        const target = currentNodes.find((node) => node.id === nodeId);
        if (!target) {
            message.info("该节点已删除或尚未同步到画布");
            return;
        }
        const parent = target.parentId ? currentNodes.find((node) => node.id === target.parentId) : null;
        if (parent?.metadata?.frame?.collapsed) toggleFrameCollapsed(parent.id);
        const batchRootId = target.metadata?.batchRootId;
        const batchRoot = batchRootId ? currentNodes.find((node) => node.id === batchRootId) : null;
        if (batchRoot && isHiddenBatchChild(target, currentNodes) && !batchRoot.metadata?.imageBatchExpanded) toggleBatchExpanded(batchRoot.id);
        focusMtdadaNode(nodeId);
    };
    const handleAgentFocusNode = useCallback((nodeId: string) => agentFocusNodeRef.current(nodeId), []);
    const changeMtdadaView = useCallback(
        (view: MtdadaProjectView) => {
            setSearchParams(
                (current) => {
                    const next = new URLSearchParams(current);
                    if (view === "assets") next.set("view", "assets");
                    else next.delete("view");
                    return next;
                },
                { replace: true },
            );
            if (view !== "assets") return;
            // 资产视图覆盖画布，节点浮层和菜单不能悬在它上面。
            setContextMenu(null);
            setDialogNodeId(null);
            setHoveredNodeId(null);
        },
        [setDialogNodeId, setSearchParams],
    );
    const locateAssetNode = useCallback(
        (nodeId: string) => {
            changeMtdadaView("mtdada");
            const selection = new Set([nodeId]);
            selectedNodeIdsRef.current = selection;
            setSelectedNodeIds(selection);
            setSelectedConnectionId(null);
            agentFocusNodeRef.current(nodeId);
        },
        [changeMtdadaView],
    );
    const editAssetNode = useCallback(
        (nodeId: string) => {
            locateAssetNode(nodeId);
            setDialogNodeId(nodeId);
        },
        [locateAssetNode],
    );
    // 短剧投送或定位后：切回画布视图，选中这些节点并把视口移过去。
    dramaFocusRef.current = (nodeIds: string[]) => {
        const byId = new Map(nodesRef.current.map((node) => [node.id, node]));
        const ids = nodeIds.filter((id) => byId.has(id));
        if (!ids.length) return;
        for (const parentId of new Set(ids.map((id) => byId.get(id)?.parentId))) {
            if (parentId && byId.get(parentId)?.metadata?.frame?.collapsed) toggleFrameCollapsed(parentId);
        }
        if (mtdadaView === "assets") changeMtdadaView("mtdada");
        const selection = new Set(ids);
        selectedNodeIdsRef.current = selection;
        setSelectedNodeIds(selection);
        setSelectedConnectionId(null);
        setContextMenu(null);
        fitMtdadaSelection();
    };
    const createDramaFromStoryboard = useCallback(
        (node: MtdadaNodeData) => {
            const source = mtdadaStoryboardToDramaSource(node);
            if (!source) {
                message.warning("分镜脚本里还没有可转录的镜头");
                return;
            }
            // 未关联项目的画布在作品创建后关联到新短剧，成为它的精修画布；已关联的画布保持原关联。
            navigate("/projects/new", { state: { prefill: { name: node.title || currentProject?.title || "画布分镜", sourceFormat: "storyboard", text: source.text, mtdadaId: currentProject?.projectId ? undefined : projectId } } });
        },
        [currentProject?.projectId, currentProject?.title, message, navigate, projectId],
    );
    const renameAssetNodes = useCallback(
        (updates: Array<{ nodeId: string; title: string }>) => {
            updates.forEach(({ nodeId, title }) => handleNodeTitleChange(nodeId, title));
        },
        [handleNodeTitleChange],
    );
    const promoteAssetVersion = useCallback(
        (version: MtdadaAssetVersion) => {
            const node = nodesRef.current.find((item) => item.id === version.nodeId);
            if (!node) {
                message.info("该节点已删除或尚未同步到画布");
                return;
            }
            if (version.source === "batch") {
                setBatchPrimary(node);
                message.success(`已将${version.label}设为主图`);
                return;
            }
            if (version.mediaVersionId && !adoptNodeMediaVersion(node.id, version.mediaVersionId)) return;
            // 跨节点版本组里，节点内历史版本成为主版本时，承载节点也要成为组内主版本。
            if (node.metadata?.versionOfNodeId && !node.metadata.versionPrimary) setPrimaryVersion(node.id);
        },
        [adoptNodeMediaVersion, message, nodesRef, setBatchPrimary, setPrimaryVersion],
    );
    // Agent 输入框的附件放到画布中心附近（按 3 列网格排开），不改选区、不弹全局进度；上传状态写在节点上。
    const insertAgentFiles = useCallback(
        (files: File[], onError?: (nodeId: string, details: string) => void) => {
            const center = getMtdadaCenter();
            const columns = Math.min(files.length, 3);
            return files.map((file, index) => {
                const nodeId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                const position = { x: center.x + ((index % 3) - (columns - 1) / 2) * 380, y: center.y + Math.floor(index / 3) * 300 };
                void createFileNode(file, position, undefined, { quiet: { nodeId, onError: onError ? (details) => onError(nodeId, details) : undefined } });
                return nodeId;
            });
        },
        [createFileNode, getMtdadaCenter],
    );
    const insertAgentText = useCallback(
        (text: string, title: string) => {
            const node = { ...createMtdadaNode(MtdadaNodeType.Text, getMtdadaCenter(), { content: text, prompt: text, status: "success" }), title };
            setNodes((current) => [...current, node]);
            return node.id;
        },
        [getMtdadaCenter, setNodes],
    );
    const insertAgentMarkdown = useCallback(
        (markdown: string, title: string) => {
            const node = { ...createMtdadaNode(MtdadaNodeType.Text, getMtdadaCenter(), { content: markdown, textFormat: "markdown", status: "success" }), title, width: 420, height: 360 };
            setNodes((current) => [...current, node]);
            return node.id;
        },
        [getMtdadaCenter, setNodes],
    );
    const insertAgentAssets = useCallback(
        async (payloads: InsertAssetPayload[]): Promise<AgentInsertedNode[]> =>
            (await handleAssetsInsert(payloads)).map((node) => ({
                nodeId: node.id,
                title: node.title || "素材",
                kind: node.type === MtdadaNodeType.Image ? "image" : node.type === MtdadaNodeType.Video ? "video" : node.type === MtdadaNodeType.Audio ? "audio" : "text",
                previewUrl: node.type === MtdadaNodeType.Image ? node.metadata?.content : undefined,
            })),
        [handleAssetsInsert],
    );
    const insertAgentImageAsset = useCallback(
        async (assetId: string) => {
            const asset = useAssetStore.getState().assets.find((item): item is ImageAsset => item.kind === "image" && item.id === assetId);
            if (!asset) return null;
            return createImageAssetNode(asset, undefined, { quiet: true });
        },
        [createImageAssetNode],
    );
    // 只删除没有连线的节点：用户已经把它接到别的节点上，说明它不再只是这条消息的附件。
    const discardAgentNodes = useCallback(
        (nodeIds: string[]) => {
            const linked = new Set(connectionsRef.current.flatMap((connection) => [connection.fromNodeId, connection.toNodeId]));
            const removable = nodeIds.filter((id) => !linked.has(id) && nodesRef.current.some((node) => node.id === id));
            if (removable.length) deleteNodes(new Set(removable));
        },
        [deleteNodes, nodesRef],
    );
    // 草稿也需要绑定 Agent 的发送目标，服务端确认的画布版本从 1 开始。
    const publishAgentMtdada = useGlobalAgentStore((state) => state.setMtdada);
    const hasCloudRevision = (currentProject?.revision ?? 0) > 0;
    useEffect(() => {
        if (!projectLoaded || !projectId) return;
        publishAgentMtdada({
            mtdadaId: projectId,
            hasCloudRevision,
            domainProjectId: currentProject?.projectId,
            mtdadaNodes: nodes,
            runningNodeId,
            nodeCount: nodes.length,
            selectedNodeIds: agentSelectedNodeIds,
            references: agentMentionReferences,
            prefillRequest: agentPrefillRequest,
            onFocusNode: handleAgentFocusNode,
            insertAgentFiles,
            insertAgentText,
            insertAgentMarkdown,
            insertAgentAssets,
            insertAgentImageAsset,
            discardAgentNodes,
        });
    }, [
        projectLoaded,
        projectId,
        hasCloudRevision,
        currentProject?.projectId,
        nodes,
        runningNodeId,
        agentSelectedNodeIds,
        agentMentionReferences,
        agentPrefillRequest,
        handleAgentFocusNode,
        publishAgentMtdada,
        insertAgentFiles,
        insertAgentText,
        insertAgentMarkdown,
        insertAgentAssets,
        insertAgentImageAsset,
        discardAgentNodes,
    ]);
    // 离开画布（卸载或切换到另一个画布）时撤回上下文：之后的对话轮次不再绑定这个画布。
    useEffect(() => {
        return () => {
            const current = useGlobalAgentStore.getState().mtdada;
            if (current?.mtdadaId === projectId) useGlobalAgentStore.getState().setMtdada(null);
        };
    }, [projectId]);
    if (!projectLoaded && loadError)
        return (
            <main className="flex h-full flex-col items-center justify-center gap-4">
                <p role="alert">{loadError}</p>
                <Button onClick={retryLoad}>重新加载</Button>
                <Link to={workspacePath("/mtdada")}>返回画布库</Link>
            </main>
        );
    if (!projectLoaded) return <MtdadaRefreshShell />;

    const projectHeading = (
        <MtdadaProjectHeading
            view={mtdadaView}
            onViewChange={changeMtdadaView}
            title={currentProject?.title || "未命名画布"}
            titleDraft={titleDraft}
            isTitleEditing={titleEditing}
            onTitleDraftChange={setTitleDraft}
            onStartTitleEditing={startTitleEditing}
            onFinishTitleEditing={finishTitleEditing}
            onCancelTitleEditing={() => setTitleEditing(false)}
            canUndo={historyState.canUndo}
            canRedo={historyState.canRedo}
            onCreateProject={createAndOpenProject}
            onDeleteProject={deleteCurrentProject}
            onSave={() => void saveMtdadaProject()}
            onImportImage={() => handleUploadRequest()}
            onUndo={undoMtdada}
            onRedo={redoMtdada}
            syncIcon={<MtdadaSyncStatus projectId={projectId} />}
            onOpenSearch={() => setNodeSearchOpen(true)}
            projectContext={
                shortDramaEnabled && currentProject?.projectId
                    ? {
                          ...mtdadaContext,
                          projectId: currentProject.projectId,
                          projectName: drama.summary?.project.name || linkedProjectQuery.data?.project.name || currentProject.title,
                          ...(drama.active ? { kind: "drama" as const } : {}),
                      }
                    : undefined
            }
        />
    );

    return (
        <MtdadaNodeResizeMotionProvider key={projectId} nodes={candidateNodes}>
            <a
                href="#mtdada-main"
                className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[var(--z-toast)] focus:rounded-md focus:border focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
            >
                跳转到画布主内容
            </a>
            <main
                id="mtdada-main"
                data-project-sidebar={!focusMode && drama.summary ? "" : undefined}
                tabIndex={-1}
                className={`relative flex h-full min-h-0 overflow-clip outline-none ${!focusMode && !dramaMtdada ? `mtdada-main-with-workspace ${workspaceOpen ? "mtdada-workspace-expanded" : ""}` : ""}`}
                style={{ background: resolvedMtdadaAppearance.background, color: theme.node.text }}
            >
                {!focusMode && !dramaMtdada ? (
                    <MtdadaWorkspacePanel
                        key={projectId}
                        heading={projectHeading}
                        open={workspaceOpen}
                        onOpen={() => setWorkspaceOpen(true)}
                        onInsertAssets={handleProjectAssetsInsert}
                        projectId={projectId}
                        nodes={nodes}
                        selectedNodeIds={selectedNodeIds}
                        onClose={() => setWorkspaceOpen(false)}
                        onAssets={() => openAssetsAtPosition()}
                        onProjectAssets={currentProject?.projectId ? () => openProjectAssets() : undefined}
                        onCancelTask={cancelMtdadaTask}
                        onFocus={(nodeId) => {
                            if (mtdadaView === "assets") changeMtdadaView("mtdada");
                            const target = nodeById.get(nodeId);
                            const parent = target?.parentId ? nodeById.get(target.parentId) : null;
                            if (parent?.metadata?.frame?.collapsed) toggleFrameCollapsed(parent.id);
                            const batchRoot = target?.metadata?.batchRootId ? nodeById.get(target.metadata.batchRootId) : null;
                            if (batchRoot && !batchRoot.metadata?.imageBatchExpanded) toggleBatchExpanded(batchRoot.id);
                            const selection = new Set([nodeId]);
                            selectedNodeIdsRef.current = selection;
                            setSelectedNodeIds(selection);
                            setSelectedConnectionId(null);
                            focusMtdadaNode(nodeId);
                        }}
                    />
                ) : null}
                {!focusMode && drama.summary ? (
                    <MtdadaDramaSidebar
                        summary={drama.summary}
                        cast={drama.cast}
                        presence={drama.presence}
                        busyKey={drama.busyKey}
                        onProjectCast={drama.projectCast}
                        onProjectSegment={drama.projectSegment}
                        onProjectEpisode={drama.projectEpisode}
                        onProjectFinal={drama.projectFinal}
                    />
                ) : null}
                <MtdadaOverlayLayerProvider>
                    <div className="mtdada-editor-shell relative flex min-w-0 flex-1" data-previs-open={previsNodeId && activePrevisScene ? "" : undefined}>
                        <section data-mtdada-editor className="relative min-w-0 flex-1 flex flex-col min-h-0 overflow-clip">
                            {!focusMode ? (
                                <MtdadaTopBar
                                    projectHeading={dramaMtdada ? projectHeading : undefined}
                                    view={mtdadaView}
                                    onViewChange={changeMtdadaView}
                                    onImportLibTV={() => setLibTVImportOpen(true)}
                                    onImportTapNow={() => setTapNowImportOpen(true)}
                                    onImportJimeng={() => setJimengImportOpen(true)}
                                    onImportMtdada={
                                        !transferAccess.allowed
                                            ? undefined
                                            : () => {
                                                  commitHistoryNow();
                                                  useMtdadaTransferStore
                                                      .getState()
                                                      .openImport({ target: { mtdadaId: projectId, revision: currentProject?.revision, x: (size.width / 2 - viewport.x) / viewport.k, y: (size.height / 2 - viewport.y) / viewport.k } });
                                              }
                                    }
                                    onShare={workspaceTeamId ? undefined : () => setShareModalOpen(true)}
                                    shortcutRequestNonce={shortcutRequestNonce}
                                    onOpenSearch={() => setNodeSearchOpen(true)}
                                    onEnterFocusMode={enterFocusMode}
                                    shortDramaGuide={shortDramaGuide}
                                />
                            ) : null}

                            <MtdadaNodeSearchModal
                                open={nodeSearchOpen}
                                nodes={nodes}
                                onClose={() => setNodeSearchOpen(false)}
                                onFocus={(nodeId) => {
                                    const target = nodeById.get(nodeId);
                                    const parent = target?.parentId ? nodeById.get(target.parentId) : null;
                                    if (parent?.metadata?.frame?.collapsed) toggleFrameCollapsed(parent.id);
                                    const batchRoot = target?.metadata?.batchRootId ? nodeById.get(target.metadata.batchRootId) : null;
                                    if (batchRoot && !batchRoot.metadata?.imageBatchExpanded) toggleBatchExpanded(batchRoot.id);
                                    const selection = new Set([nodeId]);
                                    selectedNodeIdsRef.current = selection;
                                    setSelectedNodeIds(selection);
                                    setSelectedConnectionId(null);
                                    focusMtdadaNode(nodeId);
                                }}
                            />

                            {!focusMode && shortDramaGuide ? (
                                <MtdadaShortDramaGuide progress={shortDramaGuide.progress} collapsed={shortDramaGuide.collapsed} onToggle={shortDramaGuide.onToggle} onSkip={skipShortDramaGuide} onStepClick={activateShortDramaStep} />
                            ) : null}

                            {batchReferencePickerModal}
                            {!workspaceTeamId && <MtdadaShareModal projectId={projectId} open={shareModalOpen} onClose={() => setShareModalOpen(false)} beforeCreate={saveMtdadaProject} />}
                            {libTVImportOpen ? (
                                <Suspense fallback={null}>
                                    <LibTVImportDialog key={projectId} open projectId={projectId} viewport={viewport} viewportSize={size} onClose={() => setLibTVImportOpen(false)} onApply={applyImportedMtdada} />
                                </Suspense>
                            ) : null}
                            {tapNowImportOpen ? (
                                <Suspense fallback={null}>
                                    <TapNowImportDialog key={projectId} open projectId={projectId} viewport={viewport} viewportSize={size} onClose={() => setTapNowImportOpen(false)} onApply={applyImportedMtdada} />
                                </Suspense>
                            ) : null}
                            {jimengImportOpen ? (
                                <Suspense fallback={null}>
                                    <JimengImportDialog key={projectId} open projectId={projectId} viewport={viewport} viewportSize={size} onClose={() => setJimengImportOpen(false)} beforeImport={saveMtdadaProject} onApply={applyImportedMtdada} />
                                </Suspense>
                            ) : null}

                            <MtdadaStylePickerModal open={stylePickerOpen} value={activeStylePresetId} applying={styleApplying} onClose={() => setStylePickerOpen(false)} onSelect={selectMtdadaStyle} />

                            <div className="relative flex min-h-0 min-w-0 flex-1">
                                <div className="relative min-w-0 flex-1 overflow-clip">
                                    {referencePickTargetId ? (
                                        <MtdadaReferencePickerBar
                                            onReturn={() => {
                                                closeReferencePick();
                                                focusMtdadaNode(referencePickTargetId, { preserveScale: true });
                                            }}
                                            onClose={closeReferencePick}
                                        />
                                    ) : null}
                                    <MtdadaGestureRenderWindow containerRef={containerRef} viewport={viewport} size={size} query={queryGesturePreview} connections={displayConnections} filterConnections={filterSceneConnections}>
                                        {(gestureNodes, visibleDisplayConnections) => (
                                            <MtdadaViewport
                                                interactive
                                                containerRef={containerRef}
                                                viewport={viewport}
                                                appearance={mtdadaAppearance}
                                                backgroundMode={backgroundMode}
                                                referencePicking={Boolean(referencePickTargetId)}
                                                graphicsLayer={
                                                    <MtdadaLeaferGraphicsLayer
                                                        containerRef={containerRef}
                                                        viewport={viewport}
                                                        theme={theme}
                                                        displayConnections={visibleDisplayConnections}
                                                        scriptScrollTopById={scriptScrollTopById}
                                                        batchScrollById={batchScrollById}
                                                        connectingParams={connectingParams}
                                                        batchConnectionPreview={batchConnectionPreview}
                                                        mouseWorld={mouseWorld}
                                                        nodeById={nodeById}
                                                        selectionBox={selectionBox}
                                                        selectedNodeBounds={selectedNodeBounds}
                                                    />
                                                }
                                                onViewportChange={handleViewportChange}
                                                onViewportPreviewChange={handleViewportPreviewChange}
                                                onMtdadaMouseDown={handleMtdadaMouseDown}
                                                boxSelectEnabled={!referencePickTargetId && mtdadaTool === "box-select"}
                                                onMtdadaDoubleClick={referencePickTargetId ? undefined : handleMtdadaDoubleClick}
                                                onMtdadaDeselect={referencePickTargetId ? undefined : deselectMtdada}
                                                onContextMenu={referencePickTargetId ? undefined : handleMtdadaContextMenu}
                                                onDrop={handleDrop}
                                                onFileDragEnter={handleFileDragEnter}
                                                onFileDragLeave={handleFileDragLeave}
                                                onFileDragOver={handleFileDragOver}
                                            >
                                                <MtdadaNodeActionContext.Provider value={mtdadaNodeActions}>
                                                    <MtdadaNodeGraphContext.Provider value={nodeGraphContext}>
                                                        <MtdadaProjectWorldLayers
                                                            connectionApproach={connectionApproach}
                                                            isConnecting={Boolean(connectingParams || batchConnectionPreview)}
                                                            projectId={projectId}
                                                            viewportScale={viewport.k}
                                                            connectionLayerBounds={connectionLayerBounds}
                                                            displayConnections={visibleDisplayConnections}
                                                            selectedConnectionId={selectedConnectionId}
                                                            selectedConnectionIds={selectedConnectionIds}
                                                            relatedConnectionIds={relatedHighlight.connectionIds}
                                                            scriptScrollTopById={scriptScrollTopById}
                                                            batchScrollById={batchScrollById}
                                                            connectionTargetNodeId={connectionTargetNodeId}
                                                            nodeById={nodeById}
                                                            candidateNodes={candidateNodes}
                                                            gestureNodes={gestureNodes}
                                                            immediateRenderNodeIds={immediateRenderNodeIds}
                                                            renderViewBounds={renderViewBounds}
                                                            nodeRenderLODById={nodeRenderLODById}
                                                            nodeStackOrder={nodeStackOrder}
                                                            frameChildrenById={frameChildrenById}
                                                            linkedFolderPreviewNodesById={linkedFolderPreviewNodesById}
                                                            dragPreview={dragPreview}
                                                            selectedNodeIds={selectedNodeIds}
                                                            frameDropTargetId={frameDropTargetId}
                                                            relatedNodeIds={relatedHighlight.nodeIds}
                                                            activeNodeId={activeNodeId}
                                                            selectionBox={selectionBox}
                                                            batchChildCountById={batchChildCountById}
                                                            collapsingBatchIds={collapsingBatchIds}
                                                            openingBatchIds={openingBatchIds}
                                                            batchMotionById={batchMotionById}
                                                            showImageInfo={showImageInfo}
                                                            resourceReferenceByNodeId={resourceReferenceByNodeId}
                                                            referencePickStates={referencePickStates}
                                                            onPickReference={referencePickTargetId ? pickMtdadaReference : undefined}
                                                            mentionReferencesByNodeId={mentionReferencesByNodeId}
                                                            mediaEffectsDisabledNodeId={emotionNodeId}
                                                            selectedNodeBounds={batchConnectionBounds}
                                                            batchSourceNodeIds={batchSourceNodeIds}
                                                            batchConnectionPreview={batchConnectionPreview}
                                                            isNodeDragging={isNodeDragging}
                                                            selectionBoundsElementRef={selectionBoundsElementRef}
                                                            renderMtdadaNodeContent={renderMtdadaNodeContent}
                                                            onConnectionSelect={handleConnectionSelect}
                                                            onConnectionDelete={deleteConnection}
                                                            onConnectionContextMenu={handleConnectionContextMenu}
                                                            onNodeMouseDown={handleNodeMouseDown}
                                                            onNodeHoverStart={handleMtdadaNodeHoverStart}
                                                            onNodeHoverEnd={handleMtdadaNodeHoverEnd}
                                                            onConnectStart={handleConnectStart}
                                                            onNodeResize={handleNodeResize}
                                                            onToggleFrame={handleFrameToggle}
                                                            onFolderStyleChange={handleFolderStyleChange}
                                                            onFolderThemeChange={handleFolderThemeChange}
                                                            onNodeTitleChange={handleNodeTitleChange}
                                                            onNodeContextMenu={handleNodeContextMenu}
                                                            onNodeContentChange={handleNodeContentChange}
                                                            onToggleBatch={toggleBatchExpanded}
                                                            onSetBatchPrimary={setBatchPrimary}
                                                            onRetry={retryMtdadaNode}
                                                            onReloadResource={reloadMtdadaNodeResource}
                                                            onOpenTaskDetails={openMtdadaNodeTaskDetails}
                                                            onViewImage={viewMtdadaNodeImage}
                                                            onReplaceMedia={replaceMtdadaNodeMedia}
                                                            onOpenTextEditor={openTextNodeEditor}
                                                            onOpenPrevis={editMtdadaPrevis}
                                                            onOpenDrawing={openDrawingNode}
                                                            onStartBatchConnection={startBatchConnection}
                                                        />
                                                    </MtdadaNodeGraphContext.Provider>
                                                </MtdadaNodeActionContext.Provider>
                                            </MtdadaViewport>
                                        )}
                                    </MtdadaGestureRenderWindow>

                                    <MtdadaCollaborationLayer
                                        key={`${mtdadaStorageScope}:${projectId}`}
                                        mtdadaId={projectId}
                                        enabled={projectLoaded && savedProject && hasCloudRevision}
                                        containerRef={containerRef}
                                        nodesRef={nodesRef}
                                        viewportRef={viewportRef}
                                    />

                                    <MtdadaActiveTaskPanel tasks={activeTasks} onCancelTask={cancelMtdadaTask} topInset={focusMode ? "var(--space-3)" : "var(--mtdada-topbar-offset)"} />

                                    {focusMode ? (
                                        <MtdadaFocusModeBar
                                            syncIcon={<MtdadaSyncStatus projectId={projectId} />}
                                            dockRevealed={focusDockRevealed}
                                            zoomPercent={viewport.k}
                                            onToggleDock={() => setFocusDockRevealed((value) => !value)}
                                            onExit={exitFocusMode}
                                            onZoomIn={zoomMtdadaIn}
                                            onZoomOut={zoomMtdadaOut}
                                            onFit={fitMtdadaContent}
                                        />
                                    ) : null}

                                    <MtdadaFileDropOverlay active={fileDropActive} theme={theme} />

                                    {emptyMtdadaState}

                                    {!focusMode || focusDockRevealed ? (
                                        <MtdadaToolbar
                                            selectedCount={selectedNodeIds.size}
                                            workspaceMode={workspaceMode}
                                            mtdadaTool={mtdadaTool}
                                            onToolChange={setMtdadaTool}
                                            isProjectLinked={Boolean(shortDramaEnabled && currentProject?.projectId)}
                                            canUndo={historyState.canUndo}
                                            canRedo={historyState.canRedo}
                                            appearance={mtdadaAppearance}
                                            backgroundMode={backgroundMode}
                                            showImageInfo={showImageInfo}
                                            onAddImage={() => createNode(MtdadaNodeType.Image)}
                                            onAddVideo={() => createNode(MtdadaNodeType.Video)}
                                            onAddAudio={() => createNode(MtdadaNodeType.Audio)}
                                            onAddText={() => createNode(MtdadaNodeType.Text)}
                                            onChooseStyle={() => setStylePickerOpen(true)}
                                            onAddScript={() => createNode(MtdadaNodeType.Script)}
                                            onAddFrame={() => createNode(MtdadaNodeType.Frame)}
                                            onAddFolder={createFolder}
                                            onAddDrawing={() => createNode(MtdadaNodeType.Drawing)}
                                            onAddExtensionNode={(type) => createNode(type)}
                                            onAddWorkflow={() => createNode(MtdadaNodeType.Config)}
                                            onOpenPrevis={() => createPrevisShot("empty")}
                                            onUndo={undoMtdada}
                                            onRedo={redoMtdada}
                                            onUpload={() => handleUploadRequest()}
                                            onDelete={() => deleteNodes(new Set(selectedNodeIds))}
                                            onClear={() => setClearConfirmOpen(true)}
                                            onDeselect={deselectMtdada}
                                            onAppearanceChange={applyMtdadaAppearance}
                                            onSaveAppearanceDefault={saveMtdadaAppearanceDefault}
                                            onBackgroundModeChange={setBackgroundMode}
                                            onShowImageInfoChange={setShowImageInfo}
                                            onOpenWorkspace={() => setWorkspaceOpen((value) => !value)}
                                            onOpenMyAssets={() => {
                                                openAssetsAtPosition();
                                            }}
                                            onOpenProjectCharacters={() => openCharacterLibrary()}
                                            onOpenPoseLibrary={() => openPoseLibrary()}
                                            compact={dramaMtdada}
                                        />
                                    ) : null}
                                </div>
                            </div>

                            {angleNode?.metadata?.content ? (
                                <MtdadaNodePanelOverlay
                                    node={angleNode}
                                    viewport={viewport}
                                    containerRef={containerRef}
                                    panelWidth={640}
                                    panelHeight={540}
                                    allowOverflow
                                    dragOffset={dragPreview?.nodeIds.has(angleNode.id) ? { x: dragPreview.x, y: dragPreview.y } : null}
                                    isDragging={isNodeDragging && Boolean(dragPreview?.nodeIds.has(angleNode.id))}
                                >
                                    <MtdadaNodeAnglePanel
                                        dataUrl={angleNode.metadata.content}
                                        onClose={() => setAngleNodeId(null)}
                                        onConfirm={(params) => {
                                            void generateAngleNode(angleNode, params);
                                        }}
                                    />
                                </MtdadaNodePanelOverlay>
                            ) : null}

                            {lightingNode?.metadata?.content ? (
                                <AppModal flush open centered title={null} closable={false} footer={null} width={720} onCancel={() => setLightingNodeId(null)}>
                                    <MtdadaNodeLightingPanel
                                        dataUrl={lightingNode.metadata.content}
                                        onClose={() => setLightingNodeId(null)}
                                        onConfirm={(options, prompt) => {
                                            generateLightingNode(lightingNode, options, prompt);
                                        }}
                                    />
                                </AppModal>
                            ) : null}

                            {emotionNode?.metadata?.content && !isMtdadaNodeMoving ? (
                                <MtdadaEmotionWorkspace
                                    node={emotionNode}
                                    viewport={viewport}
                                    containerRef={containerRef}
                                    dragOffset={dragPreview?.nodeIds.has(emotionNode.id) ? { x: dragPreview.x, y: dragPreview.y } : null}
                                    isDragging={isNodeDragging && Boolean(dragPreview?.nodeIds.has(emotionNode.id))}
                                    onClose={() => setEmotionNodeId(null)}
                                    onConfirm={(payload: MtdadaImageEmotionPayload) => {
                                        void generateEmotionNode(emotionNode, payload);
                                    }}
                                />
                            ) : null}

                            {dialogNode &&
                            !dialogNode.metadata?.fileUpload &&
                            dialogNode.type !== MtdadaNodeType.Script &&
                            dialogNode.type !== MtdadaNodeType.BatchTable &&
                            dialogNode.type !== MtdadaNodeType.Drawing &&
                            dialogNode.type !== MtdadaNodeType.Panorama &&
                            !(dialogNode.metadata?.workflowKind === "character" && (dialogNode.metadata.characterAssetId || dialogNode.metadata.officialAssetId)) &&
                            !dialogNode.metadata?.previsSceneId &&
                            !selectionBox &&
                            !connectingParams &&
                            !batchConnectionPreview &&
                            !deferDragOverlays &&
                            !isMtdadaNodeMoving ? (
                                <MtdadaNodePanelOverlay
                                    node={dialogNode}
                                    viewport={viewport}
                                    containerRef={containerRef}
                                    panelWidth={showVideoDraftFinal ? 300 : undefined}
                                    allowOverflow={dialogNode.type !== MtdadaNodeType.Config}
                                    dragOffset={dragPreview?.nodeIds.has(dialogNode.id) ? { x: dragPreview.x, y: dragPreview.y } : null}
                                    isDragging={isNodeDragging && Boolean(dragPreview?.nodeIds.has(dialogNode.id))}
                                >
                                    {hasVideoDraftActions ? (
                                        <MtdadaVideoDraftActions
                                            key={dialogNode.metadata?.videoDraftSourceTaskId}
                                            open={showVideoDraftFinal}
                                            draftMode={Boolean(dialogNode.metadata?.videoDraftMode)}
                                            running={isMtdadaNodeGenerating(dialogNode, runningNodeId)}
                                            locked={Boolean(dialogNode.metadata?.locked) || dialogDraftStage !== "draft_ready"}
                                            error={dialogNode.metadata?.videoDraftError}
                                            resolutions={videoDraftFinalResolutions(effectiveConfig, dialogNode.metadata?.producedModel || dialogNode.metadata?.model || "")}
                                            onOpenChange={(open) => setVideoDraftFinalNodeId(open ? dialogNode.id : null)}
                                            onGenerate={(resolution) => void handleGenerateNode(dialogNode.id, "video", "", { videoDraftFinalResolution: resolution })}
                                        />
                                    ) : null}
                                    {showVideoDraftFinal ? null : renderMtdadaNodePanel(dialogNode)}
                                </MtdadaNodePanelOverlay>
                            ) : null}

                            {pendingConnectionCreate ? (
                                <MtdadaConnectionCreateMenu
                                    pending={pendingConnectionCreate}
                                    viewport={viewport}
                                    viewportSize={size}
                                    containerRef={containerRef}
                                    canCreateDrawing={canCreateDrawingFromConnection}
                                    getDisabledReason={(type) => getConnectionCreateDisabledReason(type, pendingConnectionCreate)}
                                    onCreate={(type) => void createConnectedNode(type, pendingConnectionCreate)}
                                    onClose={cancelPendingConnectionCreate}
                                />
                            ) : null}

                            {connectionReplaceHover ? (
                                <div
                                    className="pointer-events-none fixed z-[var(--z-dialog-popover)] flex select-none items-center gap-2 rounded-full border border-white/15 bg-black/60 px-2 py-1 text-[var(--fs-label)] font-medium text-white/90 shadow-[0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-md transition-opacity duration-150"
                                    style={{
                                        left: connectionReplaceHover.clientX + 14,
                                        top: connectionReplaceHover.clientY + 14,
                                        transform: "translateY(-50%)",
                                    }}
                                >
                                    <ArrowLeftRight className="size-3 text-blue-400" />
                                    <span>松开替换</span>
                                    <span className="rounded bg-white/15 px-2 py-0.5 text-[var(--fs-label)] font-semibold text-blue-200">@{connectionReplaceHover.referenceLabel}</span>
                                </div>
                            ) : null}

                            {!referencePickTargetId && selectedNodeBounds && !selectionBox && !connectingParams && !batchConnectionPreview && !isMtdadaNodeMoving ? (
                                <MtdadaProjectSelectionToolbar
                                    anchorRef={selectionBoundsElementRef}
                                    containerRef={containerRef}
                                    count={selectedNodeBounds.count}
                                    selectedVideoCount={selectedVideoNodes.length}
                                    mergingVideos={false}
                                    onAlign={alignSelectedNodes}
                                    onArrange={arrangeSelectedNodes}
                                    onCreateStoryboard={createStoryboardGroup}
                                    onCreateFrame={createFrameAroundSelection}
                                    onCreateReferenceGroup={createReferenceGroup}
                                    onBatchConnect={() => beginBatchConnectionMode(batchSourceNodeIds)}
                                    onCompareImages={selectedNodeIds.size === 2 && selectionImages.length === 2 ? () => setComparedImageIds(selectionImages.map((node) => node.id)) : undefined}
                                    onCreateImageCollage={canCreateImageCollage ? () => setCollageSources(selectionImages) : undefined}
                                    onSendSelectionToAgent={() => sendSelectionToAgent()}
                                />
                            ) : null}

                            {uploadStatus ? <MtdadaUploadStatusToast status={uploadStatus} theme={theme} /> : null}
                            {lastAgentChange ? (
                                <MtdadaOperationChangeToast
                                    change={lastAgentChange}
                                    theme={theme}
                                    onView={viewLastAgentChange}
                                    onUndo={() => {
                                        undoAgentOps();
                                    }}
                                    onClose={dismissLastAgentChange}
                                />
                            ) : null}

                            <MtdadaAudioStemDialog
                                open={Boolean(audioStem.nodeId)}
                                title={nodes.find((node) => node.id === audioStem.nodeId)?.title || "音频"}
                                error={audioStem.error}
                                onClose={audioStem.close}
                                onRun={(selection) => void audioStem.run(selection)}
                            />
                            {audioStem.task ? <MtdadaAudioStemTask task={audioStem.task} onCancel={audioStem.cancel} onRetry={audioStem.retry} onDismiss={audioStem.dismissTask} onView={focusMtdadaNode} /> : null}
                            <MtdadaNodeToolbar
                                onSeparateAudio={audioStem.open}
                                onRotateImage={(node, direction) => void rotateImageNode(node.id, direction)}
                                onCreateEditCopy={(node) => duplicateNode(node.id, "linked-copy")}
                                rotatingImage={rotatingNodeId !== null}
                                node={isMtdadaNodeMoving || deferDragOverlays || nodeImageSettingsOpen || emotionNodeId || angleNodeId || connectingParams || batchConnectionPreview ? null : toolbarNode}
                                workspaceMode={workspaceMode}
                                viewport={viewport}
                                containerRef={containerRef}
                                onInfo={(node) => (node.metadata?.workflowKind === "character" && (node.metadata.characterAssetId || node.metadata.officialAssetId) ? openTextNodeEditor(node) : setInfoNodeId(node.id))}
                                onEditText={openTextNodeEditor}
                                onDecreaseFont={(node) => handleFontSizeChange(node.id, Math.max(10, (node.metadata?.fontSize || 14) - 2))}
                                onIncreaseFont={(node) => handleFontSizeChange(node.id, Math.min(32, (node.metadata?.fontSize || 14) + 2))}
                                onToggleDialog={(node) => setDialogNodeId((current) => (current === node.id ? null : node.id))}
                                onGenerateImage={generateImageFromTextNode}
                                onUpload={(node) => handleUploadRequest(node.id)}
                                onDownload={downloadNodeImage}
                                onDownloadSubtitles={(node) => {
                                    const entries = node.metadata?.subtitleEntries;
                                    if (entries?.length) saveAs(new Blob([serializeSrtEntries(entries)], { type: "application/x-subrip;charset=utf-8" }), `${node.title || "字幕"}.srt`);
                                }}
                                onSaveAsset={(node) => void saveNodeAsset(node)}
                                onAnnotate={(node) => setAnnotationNodeId(node.id)}
                                onAnnotationEdit={openAnnotationEditNode}
                                onRegionEdit={(node) => setRegionEditNodeId(node.id)}
                                onRemoveBackground={openBackgroundRemoval}
                                onLayerDecomposition={openLayerDecomposition}
                                onTextEdit={openTextEditNode}
                                onEmotion={(node) => {
                                    setDialogNodeId(null);
                                    setEmotionNodeId((current) => (current === node.id ? null : node.id));
                                }}
                                onPortraitTexture={openPortraitTextureEditor}
                                onCrop={(node) => setCropNodeId(node.id)}
                                onSplit={(node, params) => void splitImageNode(node, params)}
                                onUpscale={(node) => setUpscaleNodeId(node.id)}
                                onSuperResolve={(node) => setSuperResolveNodeId(node.id)}
                                onAngle={(node) => {
                                    setDialogNodeId(null);
                                    setAngleNodeId((current) => (current === node.id ? null : node.id));
                                }}
                                onLighting={(node) => {
                                    setDialogNodeId(null);
                                    setLightingNodeId((current) => (current === node.id ? null : node.id));
                                }}
                                onPanorama={openPanoramaConfig}
                                onPrevis={sendImageToPrevisAgent}
                                onViewImage={(node) => setPreviewNodeId(node.id)}
                                onExtractVideoFrames={openVideoFrameExtractor}
                                onExtractAudioFromVideo={(node) => void extractAudioFromVideo(node)}
                                onUpgradeVideoDraft={(node) => {
                                    setDialogNodeId(node.id);
                                    setVideoDraftFinalNodeId(node.id);
                                }}
                                onRemakeVideo={remakeVideo}
                                onTrimVideoSegments={openVideoSegmentExtractor}
                                onEnhanceVideo={videoProcessingModels.enhance.length ? (node) => openVideoProcessing(node, "enhance") : undefined}
                                onDepthVideo={videoProcessingModels.depth.length ? (node) => openVideoProcessing(node, "depth") : undefined}
                                onVersions={(node) => setMediaVersionNodeId(node.id)}
                                onAdoptToDrama={drama.active ? drama.openAdopt : undefined}
                                onRefreshFromDrama={toolbarNode && drama.staleNodeIds.has(toolbarNode.id) ? drama.refreshNode : undefined}
                                extractingVideoFrames={toolbarNode?.id === extractingVideoFramesNodeId}
                                extractingAudio={segmentRunningMode === "audio"}
                                trimmingVideo={segmentRunningMode === "video"}
                                onNineGrid={(node, id, label, icon) => void generateNineGridNode(node, id, label, icon)}
                                onReversePrompt={createImageReversePromptNodes}
                                onRetry={retryMtdadaNode}
                                onToggleFreeResize={(node) => toggleNodeFreeResize(node.id)}
                                onToggleLocked={(node) => toggleNodeLocked(node.id)}
                                onDelete={(node) => deleteNodes(new Set([node.id]))}
                            />

                            {emptyViewportNotice.visible ? <MtdadaEmptyViewportNotice onReturnToNearestNode={emptyViewportNotice.returnToNearestNode} onDismiss={emptyViewportNotice.dismiss} /> : null}

                            {isMiniMapOpen && !focusMode ? <Minimap nodes={nodes} viewport={viewport} viewportSize={size} mtdadaContainerRef={containerRef} onViewportPreviewChange={previewViewport} onViewportChange={handleViewportChange} /> : null}

                            {!focusMode ? (
                                <MtdadaOverlayLayerContainer
                                    overlayId="asset-tray"
                                    fallbackZIndex="var(--z-panel)"
                                    className="mtdada-workspace-zoom-controls absolute bottom-[calc(var(--mtdada-inset-y)+var(--space-16))] left-[var(--mtdada-inset-x)] flex items-end gap-2 lg:bottom-[var(--mtdada-inset-y)]"
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onPointerDown={(event) => event.stopPropagation()}
                                    onWheel={(event) => event.stopPropagation()}
                                >
                                    <MtdadaZoomControls
                                        scale={viewport.k}
                                        containerRef={containerRef}
                                        onScaleChange={setZoomScale}
                                        onFitContent={fitMtdadaContent}
                                        onAutoArrange={autoArrangeMtdadaNodes}
                                        hideNodeConnections={hideNodeConnections}
                                        onHideNodeConnectionsChange={setHideNodeConnections}
                                        isMiniMapOpen={isMiniMapOpen}
                                        onToggleMiniMap={() => setIsMiniMapOpen((value) => !value)}
                                        onOpenShortcuts={() => setShortcutRequestNonce((value) => value + 1)}
                                    />
                                </MtdadaOverlayLayerContainer>
                            ) : null}

                            <MtdadaProjectContextMenu
                                menu={contextMenu}
                                node={contextMenuNode}
                                workspaceMode={workspaceMode}
                                isProjectLinked={Boolean(currentProject?.projectId)}
                                canUndo={historyState.canUndo}
                                canRedo={historyState.canRedo}
                                canPaste={hasCopiedNodes || Boolean(navigator.clipboard)}
                                selectedCount={selectedNodeIds.size}
                                screenToMtdada={screenToMtdada}
                                onClose={() => setContextMenu(null)}
                                onAddNode={(type, position) => createNode(type, position)}
                                onAddFolder={createFolder}
                                onChooseStyle={() => setStylePickerOpen(true)}
                                onOpenPrevis={(position) => createPrevisShot("empty", position)}
                                onUpload={(nodeId, position) => handleUploadRequest(nodeId, position)}
                                onOpenAssets={openAssetsAtPosition}
                                onOpenProjectCharacters={(position) => openCharacterLibrary(position)}
                                onOpenPoseLibrary={(position) => openPoseLibrary(position)}
                                onUndo={undoMtdada}
                                onRedo={redoMtdada}
                                onPaste={pasteAtPosition}
                                onCopyNode={(nodeId) => copyNodesToClipboard(new Set([nodeId]))}
                                onCreateGenerationCopy={(nodeId) => duplicateNode(nodeId, "copy")}
                                onDuplicate={duplicateNode}
                                onDeleteNode={(nodeId) => deleteNodes(new Set([nodeId]))}
                                onDeleteConnection={deleteConnection}
                                onSaveAsset={(node) => {
                                    void saveNodeAsset(node);
                                }}
                                onViewMedia={(node) => setPreviewNodeId(node.id)}
                                onOpenVersions={(node) => setMediaVersionNodeId(node.id)}
                                onEditText={openTextNodeEditor}
                                onOpenDrawing={openDrawingNode}
                                onGenerateImage={generateImageFromTextNode}
                                onCopyContent={(node) => {
                                    void copyNodeContentToClipboard(node);
                                }}
                                onCopyMediaUrl={(node) => {
                                    void copyNodeMediaUrlToClipboard(node);
                                }}
                                onUploadToArkPrivateAsset={confirmUploadNodeImageToArkPrivateAsset}
                                onSetAssetCategory={(nodeId, assetCategory) => handleConfigNodeChange(nodeId, { assetCategory })}
                                onSetFrameColor={(nodeId, color) => {
                                    const target = nodesRef.current.find((item) => item.id === nodeId);
                                    if (!target || target.type !== MtdadaNodeType.Frame || target.metadata?.folder) return;
                                    setNodes((current) => {
                                        const next = current.map((item) =>
                                            item.id === nodeId
                                                ? {
                                                      ...item,
                                                      metadata: {
                                                          ...item.metadata,
                                                          frame: {
                                                              ...item.metadata?.frame,
                                                              collapsed: Boolean(item.metadata?.frame?.collapsed),
                                                              expandedWidth: item.metadata?.frame?.expandedWidth || item.width,
                                                              expandedHeight: item.metadata?.frame?.expandedHeight || item.height,
                                                              color,
                                                          },
                                                      },
                                                  }
                                                : item,
                                        );
                                        nodesRef.current = next;
                                        return next;
                                    });
                                }}
                                onToggleFrame={(node) => handleFrameToggle(node.id)}
                                onSpreadSelection={spreadSelectedNodes}
                                onCopySelection={copySelectedNodes}
                                onDeleteSelection={() => deleteNodes(selectedNodeIds)}
                                onSendToAgent={() => sendSelectionToAgent(contextMenu?.type === "node" && selectedNodeIds.size <= 1 ? contextMenu.nodeId : undefined)}
                                downloadableSelectionCount={contextMenu && selectedNodeIds.size > 1 ? nodes.filter((node) => selectedNodeIds.has(node.id) && canDownloadMtdadaNodeMedia(node)).length : 0}
                                onDownloadSelection={() => void downloadNodesMedia(nodesRef.current.filter((node) => selectedNodeIds.has(node.id)))}
                                onAdoptToDrama={drama.active ? drama.openAdopt : undefined}
                                onCreateDramaFromStoryboard={shortDramaEnabled ? createDramaFromStoryboard : undefined}
                            />

                            <MtdadaUploadModal open={uploadModalOpen} onClose={closeUploadModal} onUpload={handleUploadFiles} />

                            <input ref={imageInputRef} type="file" accept="image/*,video/*,audio/mpeg,audio/wav,audio/x-wav,.mp3,.wav" className="hidden" onChange={handleImageInputChange} />

                            <MtdadaNodeInfoModal node={infoNode} open={Boolean(infoNode)} onClose={() => setInfoNodeId(null)} onMetadataChange={handleConfigNodeChange} />

                            {drama.summary && dramaAdoptNode ? <MtdadaDramaAdoptModal node={dramaAdoptNode} nodes={nodes} summary={drama.summary} cast={drama.cast} onClose={drama.closeAdopt} onAdopted={drama.markAdopted} /> : null}

                            <MtdadaMediaVersionModal
                                node={mediaVersionNode}
                                onClose={() => setMediaVersionNodeId(null)}
                                onAdopt={adoptNodeMediaVersion}
                                onDelete={deleteNodeMediaVersion}
                                onExtract={(nodeId, versionId) => {
                                    if (extractNodeMediaVersion(nodeId, versionId)) setMediaVersionNodeId(null);
                                }}
                            />

                            {frameNode ? <MtdadaVideoFrameDialog node={frameNode} open={Boolean(frameNode)} onClose={closeFrameDialog} onConfirm={(params) => void extractVideoFrames(frameNode, params)} /> : null}

                            {segmentNode && segmentDialogMode ? (
                                <MtdadaVideoSegmentDialog
                                    node={segmentNode}
                                    open={Boolean(segmentNode && segmentDialogMode)}
                                    mode={segmentDialogMode}
                                    config={effectiveConfig}
                                    onClose={closeSegmentDialog}
                                    onConfirm={(params) => void handleSegmentConfirm(segmentNode, params)}
                                />
                            ) : null}

                            {videoProcessingNode && videoProcessingDialog?.operation === "enhance" ? (
                                <MtdadaVideoEnhanceDialog
                                    node={videoProcessingNode}
                                    open
                                    config={effectiveConfig}
                                    onClose={() => setVideoProcessingDialog(null)}
                                    onConfirm={(params) => void processVideoNode(videoProcessingNode, { operation: "enhance", params })}
                                />
                            ) : null}
                            {videoProcessingNode && videoProcessingDialog?.operation === "depth" ? (
                                <MtdadaVideoDepthDialog
                                    node={videoProcessingNode}
                                    open
                                    config={effectiveConfig}
                                    onClose={() => setVideoProcessingDialog(null)}
                                    onConfirm={(params) => void processVideoNode(videoProcessingNode, { operation: "depth", params })}
                                />
                            ) : null}

                            <MtdadaCharacterReferenceModal
                                node={characterReferenceNode}
                                mtdadaNodes={nodes}
                                open={Boolean(characterReferenceNode)}
                                onClose={() => setCharacterReferenceNodeId(null)}
                                onUpdated={(detail) => setNodes((current) => refreshMtdadaCharacterReferenceNodes(current, [{ ...detail.asset, character: detail.character }]))}
                            />

                            {textEditorNode ? (
                                <Suspense fallback={null}>
                                    <MtdadaTextEditorModal
                                        node={textEditorNode}
                                        open={Boolean(textEditorNode)}
                                        onClose={() => setTextEditorNodeId(null)}
                                        onFormatChange={(nodeId, textFormat) =>
                                            setNodes((current) => current.map((node) => (node.id === nodeId && !node.metadata?.locked ? { ...node, type: MtdadaNodeType.Text, metadata: { ...node.metadata, textFormat } } : node)))
                                        }
                                        onChange={(nodeId, title, content, richText) => {
                                            setNodes((current) => {
                                                const next = current.map((node) => (node.id === nodeId ? { ...node, title, metadata: { ...node.metadata, ...(title !== node.title ? { manualTitle: true } : {}), content, richText } } : node));
                                                nodesRef.current = next;
                                                return next;
                                            });
                                        }}
                                    />
                                </Suspense>
                            ) : null}

                            {comparedImages.length === 2 ? (
                                <Suspense fallback={null}>
                                    <MtdadaImageCompareModal nodes={comparedImages as [MtdadaNodeData, MtdadaNodeData]} onClose={() => setComparedImageIds(null)} />
                                </Suspense>
                            ) : null}

                            {collageSources ? <MtdadaImageCollageDialog sources={collageSources} onSave={(blob, size) => saveImageCollage(collageSources, blob, size)} onClose={() => setCollageSources(null)} /> : null}

                            {drawingNode ? (
                                <Suspense
                                    fallback={
                                        <div className="fixed inset-0 z-[var(--z-toast)] grid place-items-center px-5" style={{ background: theme.mtdada.background, color: theme.node.text }}>
                                            <WorkspaceState icon="loading" title="正在加载绘图编辑器" description="正在准备绘图画布。" />
                                        </div>
                                    }
                                >
                                    <MtdadaDrawingEditorModal
                                        node={drawingNode}
                                        projectId={projectId}
                                        open={Boolean(drawingNode)}
                                        onClose={() => setDrawingNodeId(null)}
                                        onSaved={(nodeId, summary) => {
                                            setNodes((current) =>
                                                current.map((node) =>
                                                    node.id === nodeId
                                                        ? {
                                                              ...node,
                                                              metadata: {
                                                                  ...node.metadata,
                                                                  drawingEngine: summary.engine,
                                                                  drawingRevision: summary.revision,
                                                                  drawingUpdatedAt: summary.updatedAt,
                                                                  drawingShapeCount: summary.shapeCount,
                                                                  drawingPageCount: summary.pageCount,
                                                              },
                                                          }
                                                        : node,
                                                ),
                                            );
                                            message.success("绘图已保存");
                                        }}
                                    />
                                </Suspense>
                            ) : null}

                            <AiArtCritiqueModal
                                startRequestId={artCritiqueStartRequest && artCritiqueStartRequest.nodeId === artCritiqueNode?.id ? artCritiqueStartRequest.id : undefined}
                                restartRequested={artCritiqueStartRequest?.nodeId === artCritiqueNode?.id && artCritiqueStartRequest?.restart}
                                onRunningChange={(running) => {
                                    artCritiqueRunningRef.current = running;
                                }}
                                node={artCritiqueNode}
                                upstreamNodes={artCritiqueInputs}
                                open={Boolean(artCritiqueNode)}
                                onClose={() => setArtCritiqueNodeId(null)}
                                onUpdateState={(nodeId, state) => handleConfigNodeChange(nodeId, { artCritique: state })}
                            />

                            <MtdadaPanoramaConfigModal
                                open={Boolean(panoramaConfigNodeId)}
                                onCancel={() => setPanoramaConfigNodeId(null)}
                                onConfirm={(composedPrompt, config) => {
                                    const node = nodes.find((n) => n.id === panoramaConfigNodeId);
                                    if (node) {
                                        createPanoramaViewerWithConfig(node, composedPrompt, config);
                                    }
                                }}
                                onCopyPrompt={(prompt) => {
                                    void navigator.clipboard?.writeText(prompt).then(() => message.success("已复制全景提示词"));
                                }}
                                previewImageUrl={panoramaConfigNodeId ? nodes.find((n) => n.id === panoramaConfigNodeId)?.metadata?.content : undefined}
                                nodes={nodes}
                            />

                            {storyboardAssetNode && storyboardAssetRow ? (
                                <StoryboardAssetPickerModal
                                    key={`${storyboardAssetNode.id}:${storyboardAssetRow.id}`}
                                    nodes={nodes}
                                    bindings={storyboardAssetBindings}
                                    shotNumber={storyboardAssetRow.shotNumber}
                                    detail={linkedProjectQuery.data}
                                    onClose={() => setStoryboardAssetTarget(null)}
                                    onSave={(bindings) => {
                                        const result = replaceStoryboardRowAssets(nodesRef.current, connectionsRef.current, storyboardAssetNode.id, storyboardAssetRow.id, bindings);
                                        nodesRef.current = result.nodes;
                                        connectionsRef.current = result.connections;
                                        setNodes(result.nodes);
                                        setConnections(result.connections);
                                        setStoryboardAssetTarget(null);
                                    }}
                                    onImport={async (payloads) => {
                                        const existing: MtdadaNodeData[] = [];
                                        const pending = payloads.filter((payload) => {
                                            const node = payload.assetId ? nodesRef.current.find((item) => item.metadata?.assetId === payload.assetId || item.metadata?.characterAssetId === payload.assetId) : undefined;
                                            if (node) existing.push(node);
                                            return !node;
                                        });
                                        const imported = await Promise.all(
                                            pending.map(async (payload, index) => {
                                                const resourceId = payload.kind !== "text" && payload.kind !== "character" ? resourceIdFromStorageKey(payload.storageKey) : "";
                                                const resource = resourceId ? await getResource(resourceId) : undefined;
                                                const input =
                                                    resource && payload.kind !== "text" && payload.kind !== "character"
                                                        ? {
                                                              ...payload,
                                                              width: resource.width ?? ("width" in payload ? payload.width : undefined),
                                                              height: resource.height ?? ("height" in payload ? payload.height : undefined),
                                                              durationMs: resource.durationMs ?? ("durationMs" in payload ? payload.durationMs : undefined),
                                                              bytes: resource.size,
                                                              mimeType: resource.mimeType,
                                                          }
                                                        : payload;
                                                const node = await createAssetPayloadNode(input, { x: storyboardAssetNode.position.x - 440, y: storyboardAssetNode.position.y + index * 260 });
                                                const source = linkedProjectQuery.data?.assets.find((asset) => asset.id === payload.assetId);
                                                return source ? { ...node, metadata: { ...node.metadata, assetCategory: normalizeAssetCategory(source.category) } } : node;
                                            }),
                                        );
                                        if (!nodesRef.current.some((node) => node.id === storyboardAssetNode.id && node.metadata?.storyboard?.rows.some((row) => row.id === storyboardAssetRow.id))) throw new Error("镜头已不存在，请重新选择");
                                        if (imported.length) {
                                            nodesRef.current = [...nodesRef.current, ...imported];
                                            setNodes(nodesRef.current);
                                        }
                                        return [...existing, ...imported];
                                    }}
                                />
                            ) : null}

                            <MtdadaScriptEditor
                                node={activeScriptNode}
                                nodes={nodes}
                                connections={connections}
                                batch={activeScriptNode ? visibleGenerationBatch(activeScriptNode) : undefined}
                                open={Boolean(activeScriptNode)}
                                onClose={() => setScriptEditorNodeId(null)}
                                onFocusOutput={(nodeId) => {
                                    setScriptEditorNodeId(null);
                                    focusMtdadaNode(nodeId);
                                }}
                                onRetryBatchItem={(batchId, itemId) => activeScriptNode && retryFailedBatchItems(activeScriptNode.id, batchId, itemId)}
                                onStopBatch={(batchId) => activeScriptNode && stopRemainingBatchItems(activeScriptNode.id, batchId)}
                                onUpdateRows={(rows) => activeScriptNode && replaceScriptRows(activeScriptNode.id, rows)}
                                onEditAssets={(rowId) => activeScriptNode && setStoryboardAssetTarget({ nodeId: activeScriptNode.id, rowId })}
                                onVisibleColumnsChange={(visibleColumns: StoryboardColumn[]) => {
                                    if (!activeScriptNode || !visibleColumns.length) return;
                                    setNodes((prev) =>
                                        prev.map((node) =>
                                            node.id === activeScriptNode.id
                                                ? { ...node, metadata: { ...node.metadata, storyboard: { rows: node.metadata?.storyboard?.rows || [], visibleColumns, referenceNodeIds: node.metadata?.storyboard?.referenceNodeIds || [] } } }
                                                : node,
                                        ),
                                    );
                                }}
                                onGenerateImages={(rowIds) => activeScriptNode && void generateScriptImages(activeScriptNode.id, rowIds)}
                                onGenerateVideos={(rowIds) => {
                                    if (!activeScriptNode) return;
                                    if (activeScriptNode.metadata?.storyboardVideoInputMode === "keyframe") void generateScriptVideos(activeScriptNode.id, rowIds);
                                    else void createAndGenerateScriptVideos(activeScriptNode.id, rowIds);
                                }}
                                onVideoInputModeChange={(storyboardVideoInputMode) => activeScriptNode && handleConfigNodeChange(activeScriptNode.id, { storyboardVideoInputMode })}
                            />

                            <MtdadaProjectMediaDialogs
                                cropNode={cropNode}
                                annotationNode={annotationNode}
                                annotationEditNode={annotationEditNodeId ? nodeById.get(annotationEditNodeId) || null : null}
                                regionEditNode={regionEditNode}
                                imageEditNode={imageEditNode}
                                layerDecompositionNode={layerDecompositionNodeId ? nodeById.get(layerDecompositionNodeId) || null : null}
                                textEditNode={textEditNodeId ? nodeById.get(textEditNodeId) || null : null}
                                imageEditPreset={imageEditPreset}
                                upscaleNode={upscaleNode}
                                onCloseCrop={() => setCropNodeId(null)}
                                onCloseAnnotation={() => setAnnotationNodeId(null)}
                                onCloseAnnotationEdit={() => setAnnotationEditNodeId(null)}
                                onCloseRegionEdit={() => setRegionEditNodeId(null)}
                                onCloseImageEdit={() => {
                                    setImageEditNodeId(null);
                                    setImageEditPreset(null);
                                }}
                                onCloseLayerDecomposition={() => setLayerDecompositionNodeId(null)}
                                onCloseTextEdit={() => setTextEditNodeId(null)}
                                onCloseUpscale={() => setUpscaleNodeId(null)}
                                onCrop={(node, crop) => void cropImageNode(node, crop)}
                                onAnnotate={(node, dataUrl) => void saveAnnotatedImageNode(node, dataUrl)}
                                onAnnotationEdit={(node, payload) => void editAnnotatedImageNode(node, payload)}
                                onRegionEdit={(node, payload) => void regionEditImageNode(node, payload)}
                                onImageOperation={(node, payload) => void editImageNode(node, payload)}
                                onLayerDecomposition={(node, payload) => void decomposeImageLayers(node, payload)}
                                onDetectText={() => {
                                    const node = textEditNodeId ? nodeById.get(textEditNodeId) : null;
                                    return node ? detectImageText(node) : Promise.reject(new Error("图片节点已不存在"));
                                }}
                                onTextEdit={(node, payload) => void editTextImageNode(node, payload)}
                                onUpscale={(node, params) => void upscaleImageNode(node, params)}
                                config={effectiveConfig}
                            />

                            <MtdadaProjectStatusDialogs
                                theme={theme}
                                task={taskDetail}
                                taskLogs={taskDetailLogs}
                                taskLoading={taskDetailLoading}
                                onCloseTask={() => setTaskDetail(null)}
                                onCancelTask={cancelMtdadaTask}
                                superResolveNode={superResolveNode}
                                onCloseSuperResolve={() => setSuperResolveNodeId(null)}
                                previewNode={previewNode}
                                onClosePreview={() => setPreviewNodeId(null)}
                                clearConfirmOpen={clearConfirmOpen}
                                onCancelClear={() => setClearConfirmOpen(false)}
                                onConfirmClear={clearMtdada}
                            />

                            <BatchGenerationSettingsDialog open={batchGenDialogOpen} config={batchGenDialogConfig} rowCount={batchGenDialogRowCount} concurrency={batchGenDialogConcurrency} onClose={closeBatchGenDialog} onConfirm={confirmBatchGenDialog} />

                            <AssetPickerModal
                                open={assetPickerOpen}
                                multiple
                                onInsert={async (payloads) => {
                                    await handleAssetsInsert(payloads);
                                }}
                                onClose={closeAssetPicker}
                            />
                            <MtdadaPoseLibraryModal open={Boolean(poseLibraryRequest)} onClose={() => setPoseLibraryRequest(null)} onInsert={(payloads) => handleAssetsInsert(payloads, poseLibraryRequest?.position)} />
                            <MtdadaCharacterLibraryModal
                                open={characterLibraryOpen}
                                imageResourceId={resourceIdFromStorageKey(selectedCharacterImage?.metadata?.storageKey) || undefined}
                                audioResourceId={resourceIdFromStorageKey(selectedCharacterAudio?.metadata?.storageKey) || undefined}
                                imageTitle={selectedCharacterImage?.title}
                                audioTitle={selectedCharacterAudio?.title}
                                onClose={() => setCharacterLibraryOpen(false)}
                                onInsert={async (payloads) => {
                                    await handleProjectAssetsInsert(payloads, characterLibraryPosition);
                                }}
                            />
                            <MtdadaProjectAssetModal
                                open={projectAssetOpen}
                                detail={linkedProjectQuery.data}
                                initialCategory={projectAssetInitialCategory}
                                initialFolderId={projectAssetInitialFolderId}
                                onClose={closeProjectAssets}
                                onInsert={handleProjectAssetSelection}
                                onInsertFolder={handleProjectFolderInsert}
                            />

                            {mtdadaView === "assets" && typeof document !== "undefined"
                                ? createPortal(
                                      <div
                                          className="mtdada-asset-view-overlay fixed inset-0 z-[var(--z-panel-floating)] flex items-center justify-center bg-black/35 p-6 backdrop-blur-sm md:p-[100px]"
                                          onPointerDown={(event) => {
                                              if (event.target === event.currentTarget) changeMtdadaView("mtdada");
                                          }}
                                      >
                                          <div className="mtdada-asset-view-layer relative flex h-full w-full min-h-0 overflow-hidden rounded-[var(--r-xl)] border border-border bg-background shadow-2xl">
                                              <MtdadaAssetView
                                                  nodes={nodes}
                                                  onLocate={locateAssetNode}
                                                  onEdit={editAssetNode}
                                                  onRename={renameAssetNodes}
                                                  onPromoteVersion={promoteAssetVersion}
                                                  onDownloadMedia={downloadNodeImage}
                                                  onUpload={() => handleUploadRequest()}
                                              />
                                              <button
                                                  type="button"
                                                  className="absolute right-3 top-3 z-10 flex size-8 items-center justify-center rounded-full border border-border bg-background/90 text-muted-foreground shadow-sm transition hover:bg-foreground/5 hover:text-foreground"
                                                  aria-label="关闭资产视图"
                                                  onClick={() => changeMtdadaView("mtdada")}
                                              >
                                                  <X className="size-4" />
                                              </button>
                                          </div>
                                      </div>,
                                      document.body,
                                  )
                                : null}
                        </section>
                    </div>
                </MtdadaOverlayLayerProvider>
            </main>
        </MtdadaNodeResizeMotionProvider>
    );
}
