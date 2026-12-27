package app

import (
	agenttool "mtdada/backend/internal/agent/tool"
	"mtdada/backend/internal/repository"
)

func cloudAgentToolHandlers() map[string]cloudAgentToolHandler {
	return map[string]cloudAgentToolHandler{
		agenttool.AgentProfileRead: {Read: cloudAgentHandleAgentProfileRead},
		agenttool.MemorySearch:     {Read: cloudAgentHandleMemorySearch},
		agenttool.MCPListTools:     {Read: cloudAgentHandleMCPListTools},
		// MCP is a write-policy tool whose network work must happen outside the
		// checkpoint transaction. Read is the outside-transaction executor; the
		// non-nil Write adapter keeps the registry's write/preview contract
		// explicit, while advanceCloudAgentTool routes OutsideTransaction first.
		agenttool.MCPCallTool:            {Read: cloudAgentHandleMCPCall, Write: cloudAgentMCPWriteAdapter, Preview: cloudAgentPreviewMCPCall},
		agenttool.BridgeListDevices:      {Read: cloudAgentHandleBridgeListDevices},
		agenttool.BridgeListCapabilities: {Read: cloudAgentHandleBridgeListCapabilities},
		agenttool.BridgeSubmitJob:        {Read: cloudAgentHandleBridgeSubmitJob, Write: cloudAgentBridgeWriteAdapter, Preview: cloudAgentPreviewBridgeSubmitJob},
		agenttool.BridgeGetJob:           {Read: cloudAgentHandleBridgeGetJob},
		agenttool.BridgeCancelJob:        {Read: cloudAgentHandleBridgeCancelJob, Write: cloudAgentBridgeWriteAdapter, Preview: cloudAgentPreviewBridgeCancelJob},
		agenttool.PlanUpdate:             {Read: cloudAgentHandlePlanUpdate},
		agenttool.AskUser:                {Read: cloudAgentHandleAskUser},
		agenttool.PrevisSceneRead:        {Read: cloudAgentHandlePrevisSceneRead},
		agenttool.PrevisPreview:          {Read: cloudAgentHandlePrevisPreview},
		agenttool.PrevisSceneCreate:      {Write: applyCloudAgentPrevisMutation, Preview: cloudAgentPreviewPrevisCreate},
		agenttool.PrevisApplyPatch:       {Write: applyCloudAgentPrevisMutation, Preview: cloudAgentPreviewPrevisPatch},
		agenttool.MtdadaListNodeTypes:    {Read: cloudAgentHandleMtdadaListNodeTypes},
		agenttool.MtdadaGetState:         {Read: cloudAgentHandleMtdadaGetState},
		agenttool.MtdadaReadText:         {Read: cloudAgentHandleMtdadaReadText},
		agenttool.MtdadaReadBatchTable:   {Read: cloudAgentHandleMtdadaReadBatchTable},
		agenttool.MtdadaReadStoryboard:   {Read: cloudAgentHandleMtdadaReadStoryboard},
		agenttool.ImageTextDetect:        {Read: cloudAgentHandleImageTextDetect},
		agenttool.ImageAnnotationRender:  {Read: cloudAgentHandleImageAnnotationRender},
		agenttool.SkillReadFile:          {Read: cloudAgentHandleSkillReadFile},
		agenttool.SkillSearch:            {Read: cloudAgentHandleSkillSearch},
		agenttool.SkillMarketSearch:      {Read: cloudAgentHandleSkillMarketSearch},
		agenttool.SkillRecommend:         {Read: cloudAgentHandleSkillRecommend},
		agenttool.TaskGet:                {Read: cloudAgentHandleTaskGet},
		agenttool.MtdadaInspectImage:     {Pipeline: cloudAgentToolVision},
		agenttool.MemoryUpdate:           {Read: cloudAgentHandleMemoryUpdate},
		agenttool.ImageLayerSplit:        {Pipeline: cloudAgentToolMedia},
		agenttool.ModelList:              {Read: cloudAgentHandleModelList},
		agenttool.MtdadaCreateStoryboard: {Write: applyCloudAgentStoryboardMutation, Preview: cloudAgentPreviewStoryboardCreate},
		agenttool.MtdadaEditStoryboard:   {Write: applyCloudAgentStoryboardMutation, Preview: cloudAgentPreviewStoryboardEdit},
		agenttool.MtdadaCreateCharacter:  {Write: applyCloudAgentCharacterCreate, Preview: cloudAgentPreviewCharacterCreate},
		agenttool.MtdadaEditBatchTable:   {Write: applyCloudAgentBatchTableMutation, Preview: cloudAgentPreviewBatchTable},
		agenttool.MtdadaApplyOps:         {Write: applyCloudAgentMtdada, Preview: cloudAgentPreviewMtdada},
		agenttool.MtdadaArrangeNodes:     {Write: applyCloudAgentArrangeNodes, Preview: cloudAgentPreviewArrange},
		agenttool.GenerateMedia:          {Pipeline: cloudAgentToolMedia},
		agenttool.GenerateMediaBatch:     {Pipeline: cloudAgentToolMedia},
		agenttool.MediaBatchControl:      {Read: cloudAgentHandleMediaBatchControlFallback},
		agenttool.MtdadaBuildBoard:       {Write: applyCloudAgentBuildBoard, Preview: cloudAgentPreviewBuildBoard},
		agenttool.MtdadaPreflight:        {Read: cloudAgentHandleMtdadaPreflight},
		agenttool.DramaGetContext:        {Read: cloudAgentHandleDramaGetContext},
		agenttool.DramaAdoptMtdadaMedia:  {Write: applyCloudAgentDramaAdopt, Preview: cloudAgentPreviewDramaAdopt},
		agenttool.DramaShotRead:          {Read: cloudAgentHandleDramaShotRead},
		agenttool.DramaShotUpdate:        {PageWrite: applyCloudAgentDramaShotUpdate, PagePreview: cloudAgentPreviewDramaShotUpdate},
		agenttool.DramaStudioRead:        {Read: cloudAgentReadDramaStudio},
		agenttool.DramaSettingsUpdate:    {PageWrite: applyCloudAgentDramaSettings, PagePreview: previewCloudAgentDramaSettings},
		agenttool.DramaOpenView:          {Read: cloudAgentOpenDramaView},
		agenttool.DramaModelList:         {Read: cloudAgentDramaModels},
		agenttool.DramaProjectCreate:     {PagePreview: previewCloudAgentDramaProjectCreate, PageWrite: applyCloudAgentDramaProjectCreate},
		agenttool.DramaEpisodeCreate:     {PagePreview: previewCloudAgentDramaEpisodeCreate, PageWrite: applyCloudAgentDramaEpisodeCreate},
		agenttool.DramaChapterRead:       {Read: cloudAgentHandleDramaChapterRead},
		agenttool.DramaChapterUpdate:     {PagePreview: previewCloudAgentDramaChapterUpdate, PageWrite: applyCloudAgentDramaChapterUpdate},
		agenttool.WorkspaceRead:          {Read: cloudAgentWorkspaceRead},
		agenttool.WorkspaceOpen:          {Read: cloudAgentWorkspaceOpen},
		agenttool.WorkspaceControl:       {Read: cloudAgentWorkspaceControl},
		agenttool.WorkspaceFormAction:    {PagePreview: previewAgentFormAction, PageWrite: applyAgentFormAction},
		agenttool.WorkspaceMtdadaCreate:  {PagePreview: previewAgentMtdadaCreate, PageWrite: applyAgentMtdadaCreate},
		agenttool.AdminChannelRead:       {Read: cloudAgentAdminChannelRead},
		agenttool.AdminChannelUpdate:     {PagePreview: previewAgentChannelUpdate, PageWrite: applyAgentChannelUpdate},
	}
}

func cloudAgentMCPWriteAdapter(_ *repository.Repository, _ string, _ string, _ cloudAgentCall, _ RuntimePolicySetting, _ ...cloudAgentMutationRecorder) (any, error) {
	return nil, BadAuthRequest("MCP 外部调用必须在检查点事务外执行")
}

func cloudAgentPreviewMtdada(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentMtdadaMutation(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}

func cloudAgentPreviewArrange(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentArrangeNodes(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}

func cloudAgentPreviewStoryboardCreate(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentStoryboardCreate(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}

func cloudAgentPreviewStoryboardEdit(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentStoryboardEdit(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}

func cloudAgentPreviewCharacterCreate(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentCharacterCreate(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}

func cloudAgentPreviewBatchTable(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentBatchTableEdit(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}

func cloudAgentPreviewPrevisCreate(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentPrevisSceneCreate(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}

func cloudAgentPreviewPrevisPatch(repo *repository.Repository, userID, mtdadaID string, call cloudAgentCall) (cloudAgentApprovalPreview, error) {
	plan, err := prepareCloudAgentPrevisApplyPatch(repo, userID, mtdadaID, call)
	if err != nil {
		return cloudAgentApprovalPreview{}, err
	}
	return plan.Preview, nil
}
