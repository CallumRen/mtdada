package app

import (
	"encoding/json"
	"io"

	"mtdada/backend/internal/assets"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/mtdada"
	"mtdada/backend/internal/repository"
)

type (
	MtdadaShareRequest      = mtdada.MtdadaShareRequest
	MtdadaShareStatus       = mtdada.MtdadaShareStatus
	PublicMtdadaShare       = mtdada.PublicMtdadaShare
	AssetsSyncRequest       = mtdada.AssetsSyncRequest
	MtdadaHistoryList       = mtdada.MtdadaHistoryList
	UserDataSummary         = mtdada.UserDataSummary
	UserDataSnapshot        = mtdada.UserDataSnapshot
	MtdadaLibrarySummary    = mtdada.MtdadaLibrarySummary
	MtdadaLibraryPage       = mtdada.MtdadaLibraryPage
	MtdadaOperationsRequest = mtdada.MtdadaOperationsRequest
	MtdadaOperation         = mtdada.MtdadaOperation
	MtdadaEditLeaseRequest  = mtdada.MtdadaEditLeaseRequest
	MtdadaSyncStatus        = mtdada.MtdadaSyncStatus
)

type mtdadaHost struct {
	svc *Service
}

func (h mtdadaHost) EncryptSecret(value string) (string, error) {
	if h.svc == nil {
		return value, nil
	}
	return h.svc.encryptSettingSecret(value)
}

func (h mtdadaHost) DecryptSecret(value string) (string, error) {
	if h.svc == nil {
		return value, nil
	}
	return h.svc.decryptSettingSecret(value)
}

func (h mtdadaHost) OpenResourceRange(userID string, resource *model.Resource, rangeHeader string) (*assets.ResourceStream, error) {
	if h.svc == nil {
		return nil, nil
	}
	return h.svc.openResourceRange(userID, resource, rangeHeader)
}

func (h mtdadaHost) PrepareResourceDelivery(userID string, resource *model.Resource, options assets.AccessOptions, rangeHeader string) (*assets.ResourceDelivery, error) {
	if h.svc == nil {
		return nil, nil
	}
	return h.svc.prepareResourceDelivery(userID, resource, options, rangeHeader)
}

func (h mtdadaHost) WithStorageLock(fn func() error) error {
	if h.svc == nil {
		if fn == nil {
			return nil
		}
		return fn()
	}
	h.svc.storageMu.Lock()
	defer h.svc.storageMu.Unlock()
	return fn()
}

func (h mtdadaHost) MtdadaQuotaCheck(userID string) (func(*repository.Repository, bool, int64) error, error) {
	if h.svc == nil {
		return func(*repository.Repository, bool, int64) error { return nil }, nil
	}
	policy, err := h.svc.RuntimePolicy()
	if err != nil {
		return nil, err
	}
	return func(repo *repository.Repository, creating bool, deltaBytes int64) error {
		usage, err := repo.UserStructuredStorageUsage(userID)
		if err != nil {
			return err
		}
		return validateStructuredStorageQuotaWithPolicy(usage, "mtdada", creating, deltaBytes, policy.Resource)
	}, nil
}

func (h mtdadaHost) StructuredQuota(userID, kind string, creating bool, deltaBytes int64) error {
	if h.svc == nil {
		return nil
	}
	policy, err := h.svc.RuntimePolicy()
	if err != nil {
		return err
	}
	usage, err := h.svc.repo.UserStructuredStorageUsage(userID)
	if err != nil {
		return err
	}
	return validateStructuredStorageQuotaWithPolicy(usage, kind, creating, deltaBytes, policy.Resource)
}

func (h mtdadaHost) StructuredReplacementQuota(userID, kind string, count int, bytes int64) error {
	if h.svc == nil {
		return nil
	}
	policy, err := h.svc.RuntimePolicy()
	if err != nil {
		return err
	}
	usage, err := h.svc.repo.UserStructuredStorageUsage(userID)
	if err != nil {
		return err
	}
	return validateStructuredReplacementQuotaWithPolicy(usage, kind, count, bytes, policy.Resource)
}

func (h mtdadaHost) DeleteUserAssetWithResources(userID, assetID string, purge bool) error {
	if h.svc == nil {
		return nil
	}
	return h.svc.deleteUserAssetWithResources(userID, assetID, purge)
}

func (h mtdadaHost) PurgeUserAssetsWithResources(userID string, assetIDs []string) error {
	return h.svc.deleteUserAssetsWithResources(userID, assetIDs, true)
}

func (h mtdadaHost) RecordActivity(userID, event string, count int) {
	if h.svc == nil {
		return
	}
	h.svc.recordActivity(userID, event, count)
}

func (s *Service) mtdadaDomain() *mtdada.Service {
	if s == nil {
		return mtdada.New(nil, nil)
	}
	if s.mtdada != nil {
		return s.mtdada
	}
	return mtdada.New(s.repo, mtdadaHost{svc: s})
}

func (s *Service) MtdadaShareStatus(userID string, projectID string) (MtdadaShareStatus, error) {
	return s.mtdadaDomain().MtdadaShareStatus(userID, projectID)
}

func (s *Service) CreateMtdadaShare(userID string, projectID string, req MtdadaShareRequest) (MtdadaShareStatus, error) {
	return s.mtdadaDomain().CreateMtdadaShare(userID, projectID, req)
}

func (s *Service) DeleteMtdadaShare(userID string, projectID string) error {
	return s.mtdadaDomain().DeleteMtdadaShare(userID, projectID)
}

func (s *Service) PublicMtdadaShare(token string) (PublicMtdadaShare, error) {
	return s.mtdadaDomain().PublicMtdadaShare(token)
}

func (s *Service) OpenSharedMtdadaResource(token string, resourceID string) (*model.Resource, io.ReadCloser, error) {
	return s.mtdadaDomain().OpenSharedMtdadaResource(token, resourceID)
}

func (s *Service) OpenSharedMtdadaResourceRange(token string, resourceID string, rangeHeader string) (*ResourceStream, error) {
	return s.mtdadaDomain().OpenSharedMtdadaResourceRange(token, resourceID, rangeHeader)
}

func (s *Service) PrepareSharedMtdadaResourceDelivery(token string, resourceID string, options ResourceAccessOptions, rangeHeader string) (*ResourceDelivery, error) {
	return s.mtdadaDomain().PrepareSharedMtdadaResourceDelivery(token, resourceID, options, rangeHeader)
}

func (s *Service) validateMtdadaMediaAssets(userID string, raw json.RawMessage) error {
	return s.mtdadaDomain().ValidateMtdadaMediaAssets(userID, raw)
}

func (s *Service) validateAssetMtdadaReferences(userID string, asset model.Asset) error {
	return s.mtdadaDomain().ValidateAssetMtdadaReferences(userID, asset)
}

func (s *Service) validateAssetReplacementMtdadaReferences(userID string, replacement []model.Asset) error {
	return s.mtdadaDomain().ValidateAssetReplacementMtdadaReferences(userID, replacement)
}

func (s *Service) UserDataSnapshot(userID string) (UserDataSnapshot, error) {
	return s.mtdadaDomain().UserDataSnapshot(userID)
}

func (s *Service) UserAssetSummaries(userID string) ([]UserDataSummary, error) {
	return s.mtdadaDomain().UserAssetSummaries(userID)
}

func (s *Service) UserAsset(userID string, id string) (json.RawMessage, error) {
	return s.mtdadaDomain().UserAsset(userID, id)
}

func (s *Service) UpsertUserAsset(userID string, raw json.RawMessage) (UserDataSummary, error) {
	return s.mtdadaDomain().UpsertUserAsset(userID, raw)
}

func (s *Service) DeleteUserAsset(userID string, id string) error {
	return s.mtdadaDomain().DeleteUserAsset(userID, id)
}

func (s *Service) PurgeUserAsset(userID string, id string) error {
	return s.mtdadaDomain().PurgeUserAsset(userID, id)
}

func (s *Service) PurgeUserAssets(userID string, ids []string) error {
	return s.mtdadaDomain().PurgeUserAssets(userID, ids)
}

func (s *Service) UserAssets(userID string) ([]json.RawMessage, error) {
	return s.mtdadaDomain().UserAssets(userID)
}

func (s *Service) ReplaceUserAssets(userID string, req AssetsSyncRequest) ([]json.RawMessage, error) {
	return s.mtdadaDomain().ReplaceUserAssets(userID, req)
}

func (s *Service) UserMtdadaProjects(userID string) ([]json.RawMessage, error) {
	return s.mtdadaDomain().UserMtdadaProjects(userID)
}

func (s *Service) UserMtdadaProjectSummaries(userID string) ([]UserDataSummary, error) {
	return s.mtdadaDomain().UserMtdadaProjectSummaries(userID)
}

func (s *Service) UserMtdadaProjectMetadata(userID string, id string) (*model.MtdadaProject, error) {
	return s.mtdadaDomain().UserMtdadaProjectMetadata(userID, id)
}

func (s *Service) UserMtdadaSyncStatus(userID, id string) (MtdadaSyncStatus, error) {
	return s.mtdadaDomain().UserMtdadaSyncStatus(userID, id)
}

func (s *Service) ChangeUserMtdadaEditLease(userID, id string, req MtdadaEditLeaseRequest) (map[string]any, error) {
	return s.mtdadaDomain().ChangeUserMtdadaEditLease(userID, id, req)
}

func (s *Service) UserMtdadaProject(userID string, id string) (json.RawMessage, error) {
	return s.mtdadaDomain().UserMtdadaProject(userID, id)
}

func (s *Service) UpsertUserMtdadaProject(userID string, raw json.RawMessage) (UserDataSummary, error) {
	return s.mtdadaDomain().UpsertUserMtdadaProject(userID, raw)
}

func (s *Service) ApplyUserMtdadaOperations(userID, mtdadaID string, req MtdadaOperationsRequest) (UserDataSummary, error) {
	return s.mtdadaDomain().ApplyUserMtdadaOperations(userID, mtdadaID, req)
}

func (s *Service) RepairUserMtdadaProject(userID string, raw json.RawMessage) (UserDataSummary, error) {
	return s.mtdadaDomain().RepairUserMtdadaProject(userID, raw)
}

func (s *Service) DeleteUserMtdadaProject(userID string, id string) error {
	return s.mtdadaDomain().DeleteUserMtdadaProject(userID, id)
}

func (s *Service) MtdadaHistory(userID, mtdadaID string) (MtdadaHistoryList, error) {
	return s.mtdadaDomain().MtdadaHistory(userID, mtdadaID)
}

func (s *Service) MtdadaHistorySnapshot(userID, mtdadaID, snapshotID string) (*model.MtdadaSnapshot, error) {
	return s.mtdadaDomain().MtdadaHistorySnapshot(userID, mtdadaID, snapshotID)
}

func (s *Service) RestoreMtdadaHistory(userID, mtdadaID, snapshotID string, revision *int64) (UserDataSummary, error) {
	return s.mtdadaDomain().RestoreMtdadaHistory(userID, mtdadaID, snapshotID, revision)
}

func saveCreationMtdadaWithHistory(repo *repository.Repository, project *model.MtdadaProject, previous string) error {
	before, err := repo.MtdadaProjectForUser(project.UserID, project.ID)
	if err != nil {
		return err
	}
	if before.PayloadJSON != previous || before.Revision != project.Revision {
		return repository.ErrCreationConflict
	}
	beforeDoc, err := creationDocument(before.PayloadJSON)
	if err != nil {
		return err
	}
	desiredDoc, err := creationDocument(project.PayloadJSON)
	if err != nil {
		return err
	}
	operations := mtdada.DiffMtdadaDocuments(beforeDoc, desiredDoc)
	if len(operations) == 0 {
		return nil
	}
	baseRevision := project.Revision
	request := mtdada.MtdadaOperationsRequest{BaseRevision: &baseRevision, Operations: operations, TrustedServerMutation: true}
	request.MutationID = "creation-mtdada:" + project.ID + ":" + mtdada.MtdadaOperationsDigest(request)
	result, err := mtdada.New(repo, nil).ApplyUserMtdadaOperations(project.UserID, project.ID, request)
	if err != nil {
		return err
	}
	project.Revision = result.Revision
	project.UpdatedAt = result.UpdatedAt
	return nil
}

func (s *Service) UserAssetsByIDs(userID string, ids []string) ([]json.RawMessage, error) {
	return s.mtdadaDomain().UserAssetsByIDs(userID, ids)
}

func (s *Service) UserMtdadaProjectsPage(userID string, page int, pageSize int, projectID string, search string, sort string) (MtdadaLibraryPage, error) {
	return s.mtdadaDomain().UserMtdadaProjectsPage(userID, page, pageSize, projectID, search, sort)
}

func clientAssetPayload(asset model.Asset) json.RawMessage {
	return mtdada.ClientAssetPayload(asset)
}

func clientAssetListPayload(asset model.Asset) json.RawMessage {
	return mtdada.ClientAssetListPayload(asset)
}

func validateSyncedPayload(raw json.RawMessage, label string) error {
	return mtdada.ValidateSyncedPayload(raw, label)
}

func containsInlineMediaDataURL(value interface{}) bool {
	return mtdada.ContainsInlineMediaDataURL(value)
}

func assetFromJSON(userID string, raw json.RawMessage) (model.Asset, error) {
	return mtdada.AssetFromJSON(userID, raw)
}

func creationDocument(raw string) (map[string]any, error) {
	var doc map[string]any
	err := json.Unmarshal([]byte(raw), &doc)
	if doc == nil && err == nil {
		return nil, BadAuthRequest("画布文档格式无效")
	}
	return doc, err
}
