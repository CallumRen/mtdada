package mtdada

import (
	"encoding/json"
	"errors"
	"fmt"
	"mtdada/backend/internal/kernel"
	mtdadadoc "mtdada/backend/internal/mtdada/document"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"

	"gorm.io/gorm"
)

type AssetsSyncRequest struct {
	Assets []json.RawMessage `json:"assets"`
}

type UserDataSummary struct {
	ID        string           `json:"id"`
	FolderID  string           `json:"folderId,omitempty"`
	Kind      string           `json:"kind,omitempty"`
	Category  string           `json:"category,omitempty"`
	Status    string           `json:"status,omitempty"`
	Title     string           `json:"title"`
	CreatedAt time.Time        `json:"createdAt"`
	UpdatedAt time.Time        `json:"updatedAt"`
	Revision  int64            `json:"revision,omitempty"`
	SaveAudit *MtdadaSaveAudit `json:"-"`
}

type MtdadaSaveAudit struct {
	NodesBefore int
	NodesAfter  int
}

func mtdadaNodeCount(payload string) int {
	var document struct {
		Nodes []json.RawMessage `json:"nodes"`
	}
	_ = json.Unmarshal([]byte(payload), &document)
	return len(document.Nodes)
}

type UserDataSnapshot struct {
	Assets   []json.RawMessage `json:"assets"`
	Projects []json.RawMessage `json:"projects"`
}

func (s *Service) UserDataSnapshot(userID string) (UserDataSnapshot, error) {
	assets, err := s.UserAssets(userID)
	if err != nil {
		return UserDataSnapshot{}, err
	}
	projects, err := s.UserMtdadaProjects(userID)
	if err != nil {
		return UserDataSnapshot{}, err
	}
	return UserDataSnapshot{Assets: assets, Projects: projects}, nil
}

func (s *Service) UserAssetSummaries(userID string) ([]UserDataSummary, error) {
	assets, err := s.repo.AssetSummaries(userID)
	if err != nil {
		return nil, err
	}
	result := make([]UserDataSummary, 0, len(assets))
	for _, asset := range assets {
		result = append(result, UserDataSummary{ID: asset.ID, FolderID: asset.FolderID, Kind: asset.Kind, Category: string(asset.Category), Status: string(asset.Status), Title: asset.Title, CreatedAt: asset.CreatedAt, UpdatedAt: asset.UpdatedAt})
	}
	return result, nil
}

func (s *Service) UserAsset(userID string, id string) (json.RawMessage, error) {
	asset, err := s.repo.AssetForUser(userID, id)
	if err != nil {
		return nil, err
	}
	return ClientAssetPayload(*asset), nil
}

func (s *Service) UpsertUserAsset(userID string, raw json.RawMessage) (UserDataSummary, error) {
	return s.UpsertAssetAs(userID, raw, userID, true)
}

func (s *Service) UpsertAssetAs(userID string, raw json.RawMessage, actorID string, manageAll bool) (UserDataSummary, error) {
	asset, err := AssetFromJSON(userID, raw)
	if err != nil {
		return UserDataSummary{}, err
	}
	err = s.host.WithStorageLock(func() error {
		asset.CreatedBy = actorID
		if asset.FolderID != "" {
			if _, err := s.repo.AssetFolderForUser(userID, asset.FolderID); err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return kernel.BadAuthRequest("素材分类不存在")
				}
				return err
			}
		}
		existing, existingErr := s.repo.AssetForUser(userID, asset.ID)
		if existingErr != nil && !errors.Is(existingErr, gorm.ErrRecordNotFound) {
			return existingErr
		}
		if !manageAll && existing != nil && existing.CreatedBy != actorID && (existing.Status == model.AssetVersionStatusArchived) != (asset.Status == model.AssetVersionStatusArchived) {
			return kernel.Forbidden("仅素材贡献者或空间所有者可以归档和恢复此素材")
		}
		// 方舟认证分类只由服务端写入认证结果时设置；客户端只能保留已在该分类的素材。
		if asset.Category == model.AssetCategoryArk && (existing == nil || existing.Category != model.AssetCategoryArk) {
			return kernel.BadAuthRequest("方舟认证分类由认证结果自动设置，不能手动选择")
		}
		if existing != nil && existing.PayloadJSON != asset.PayloadJSON {
			if err := s.ValidateAssetMtdadaReferences(userID, asset); err != nil {
				return err
			}
		}
		existingBytes := int64(0)
		if existing != nil {
			existingBytes = int64(len([]byte(existing.PayloadJSON)))
		}
		if err := s.host.StructuredQuota(userID, "asset", errors.Is(existingErr, gorm.ErrRecordNotFound), int64(len(raw))-existingBytes); err != nil {
			return err
		}
		if err := s.repo.UpsertAsset(&asset); err != nil {
			return err
		}
		if existingErr != nil {
			s.host.RecordActivity(userID, "asset", 1)
		}
		return nil
	})
	if err != nil {
		return UserDataSummary{}, err
	}
	return UserDataSummary{ID: asset.ID, FolderID: asset.FolderID, Kind: asset.Kind, Category: string(asset.Category), Status: string(asset.Status), Title: asset.Title, CreatedAt: asset.CreatedAt, UpdatedAt: asset.UpdatedAt}, nil
}

func (s *Service) DeleteUserAsset(userID string, id string) error {
	return s.host.WithStorageLock(func() error {
		return s.host.DeleteUserAssetWithResources(userID, id, false)
	})
}

func (s *Service) PurgeUserAsset(userID string, id string) error {
	return s.PurgeUserAssets(userID, []string{id})
}

func (s *Service) PurgeUserAssets(userID string, ids []string) error {
	return s.host.WithStorageLock(func() error {
		return s.host.PurgeUserAssetsWithResources(userID, ids)
	})
}

func (s *Service) UserAssets(userID string) ([]json.RawMessage, error) {
	assets, err := s.repo.Assets(userID)
	if err != nil {
		return nil, err
	}
	result := make([]json.RawMessage, 0, len(assets))
	for _, asset := range assets {
		if payload := ClientAssetPayload(asset); len(payload) > 0 {
			result = append(result, payload)
		}
	}
	return result, nil
}

func (s *Service) ReplaceUserAssets(userID string, req AssetsSyncRequest) ([]json.RawMessage, error) {
	assets := make([]model.Asset, 0, len(req.Assets))
	var totalBytes int64
	for _, raw := range req.Assets {
		item, err := AssetFromJSON(userID, raw)
		if err != nil {
			return nil, err
		}
		assets = append(assets, item)
		totalBytes += int64(len(raw))
	}
	err := s.host.WithStorageLock(func() error {
		if err := s.ValidateAssetReplacementMtdadaReferences(userID, assets); err != nil {
			return err
		}
		if err := s.host.StructuredReplacementQuota(userID, "asset", len(assets), totalBytes); err != nil {
			return err
		}
		if err := s.repo.ReplaceAssets(userID, assets); err != nil {
			return err
		}
		if len(assets) > 0 {
			s.host.RecordActivity(userID, "asset", len(assets))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.UserAssets(userID)
}

func (s *Service) UserMtdadaProjects(userID string) ([]json.RawMessage, error) {
	projects, err := s.repo.MtdadaProjects(userID)
	if err != nil {
		return nil, err
	}
	result := make([]json.RawMessage, 0, len(projects))
	for _, project := range projects {
		if strings.TrimSpace(project.PayloadJSON) != "" {
			payload, err := mtdadaProjectPayload(project)
			if err != nil {
				return nil, err
			}
			result = append(result, payload)
		}
	}
	return result, nil
}

func (s *Service) UserMtdadaProjectSummaries(userID string) ([]UserDataSummary, error) {
	projects, err := s.repo.MtdadaProjectSummaries(userID)
	if err != nil {
		return nil, err
	}
	result := make([]UserDataSummary, 0, len(projects))
	for _, project := range projects {
		result = append(result, UserDataSummary{ID: project.ID, Title: project.Title, CreatedAt: project.CreatedAt, UpdatedAt: project.UpdatedAt, Revision: project.Revision})
	}
	return result, nil
}

func (s *Service) UserMtdadaProjectMetadata(userID string, id string) (*model.MtdadaProject, error) {
	return s.repo.MtdadaProjectMetadataForUser(userID, id)
}

func (s *Service) UserMtdadaProject(userID string, id string) (json.RawMessage, error) {
	project, err := s.repo.MtdadaProjectForUser(userID, id)
	if err != nil {
		return nil, err
	}
	return mtdadaProjectPayload(*project)
}

func (s *Service) UpsertUserMtdadaProject(userID string, raw json.RawMessage) (UserDataSummary, error) {
	return s.upsertUserMtdadaProjectWithHistory(userID, raw, "automatic")
}

// 回执只保存重放需要的摘要。每次 operations 都会写一条回执，写入整份画布会让表随编辑次数线性膨胀；
// 早期回执里残留的 document 字段在解码时被忽略，并随保留期过期清理。
type mtdadaMutationReceiptResult struct {
	Summary UserDataSummary `json:"summary"`
}

func decodeMtdadaMutationReceipt(raw string, result *UserDataSummary) error {
	var stored mtdadaMutationReceiptResult
	if err := json.Unmarshal([]byte(raw), &stored); err == nil && stored.Summary.ID != "" {
		*result = stored.Summary
		return nil
	}
	return json.Unmarshal([]byte(raw), result)
}

// ApplyUserMtdadaOperations applies only the objects changed by the caller to the
// latest server document. The request is idempotent by mutation ID and commits
// the mtdada row plus its receipt in one database transaction.
func (s *Service) ApplyUserMtdadaOperations(userID, mtdadaID string, req MtdadaOperationsRequest) (UserDataSummary, error) {
	if mtdadaID == "" || len(mtdadaID) > 80 || req.MutationID == "" || len(req.MutationID) > 160 || len(req.Operations) == 0 || len(req.Operations) > 500 {
		return UserDataSummary{}, kernel.BadAuthRequest("画布操作请求 ID、操作内容或批次大小无效")
	}
	if req.BaseRevision != nil && (*req.BaseRevision < 0 || *req.BaseRevision >= 9007199254740991) {
		return UserDataSummary{}, kernel.BadAuthRequest("画布基线版本无效")
	}
	if len(req.EditProofs) > 500 {
		return UserDataSummary{}, kernel.BadAuthRequest("画布编辑凭据数量超出限制")
	}
	seenProofs := make(map[string]bool, len(req.EditProofs))
	for _, proof := range req.EditProofs {
		if proof.NodeID == "" || len(proof.NodeID) > 160 || proof.SessionID == "" || len(proof.SessionID) > 160 || proof.Token == "" || len(proof.Token) > 80 || seenProofs[proof.NodeID] {
			return UserDataSummary{}, kernel.BadAuthRequest("画布编辑凭据无效或重复")
		}
		seenProofs[proof.NodeID] = true
	}
	quota, err := s.host.MtdadaQuotaCheck(userID)
	if err != nil {
		return UserDataSummary{}, err
	}
	digest := MtdadaOperationsDigest(req)
	var result UserDataSummary
	err = s.host.WithStorageLock(func() error {
		return s.repo.Transaction(func(tx *repository.Repository) error {
			tx = tx.WithMtdadaEditProofs(req.EditProofs)
			if err := tx.LockMtdadaMutation(userID, mtdadaID); err != nil {
				return err
			}
			candidate := &model.MtdadaMutationReceipt{ID: kernel.NewID(), UserID: userID, MtdadaID: mtdadaID, MutationID: req.MutationID, PayloadDigest: digest}
			created, err := tx.TryCreateMtdadaMutationReceipt(candidate)
			if err != nil {
				return err
			}
			if !created {
				receipt, err := tx.MtdadaMutationReceiptForUser(userID, mtdadaID, req.MutationID)
				if err != nil {
					return err
				}
				if receipt.PayloadDigest != digest {
					return mtdadaMutationError("mtdada_mutation_id_reused", "同一画布请求 ID 对应的操作内容不一致")
				}
				return decodeMtdadaMutationReceipt(receipt.ResultJSON, &result)
			}
			existing, err := tx.MtdadaProjectForUser(userID, mtdadaID)
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if errors.Is(err, gorm.ErrRecordNotFound) {
				existing = nil
			}
			isCreate := existing == nil
			if isCreate && (len(req.Operations) == 0 || req.Operations[0].Type != "create_mtdada") {
				return kernel.NotFound("画布不存在或已删除")
			}
			if !isCreate {
				for _, operation := range req.Operations {
					if operation.Type == "create_mtdada" {
						return mtdadaOperationConflict("画布 %q 已存在，不能重复创建", mtdadaID)
					}
				}
			}
			if req.BaseRevision != nil && *req.BaseRevision > 0 && isCreate {
				return mtdadaMutationError("mtdada_invalid_base", "新画布不能使用已有版本作为基线")
			}
			now := time.Now().UTC()
			var payload map[string]json.RawMessage
			var operations []MtdadaOperation
			if isCreate {
				create := req.Operations[0]
				if create.ID != "" && create.ID != mtdadaID {
					return kernel.BadAuthRequest("画布创建操作的 ID 与请求路径不一致")
				}
				payload = map[string]json.RawMessage{
					"id":          jsonRawValue(mtdadaID),
					"nodes":       json.RawMessage(`[]`),
					"connections": json.RawMessage(`[]`),
				}
				for field, value := range create.Patch {
					if !allowedMtdadaOperationField(field) {
						return kernel.BadAuthRequest(fmt.Sprintf("不支持的新画布字段: 字段 %q", field))
					}
					payload[field] = append(json.RawMessage(nil), value...)
				}
				operations = req.Operations[1:]
			} else {
				// 客户端的 beforeValue 来自 GET 返回的投影（title/projectId 等以数据库列为准），
				// 字段基线校验必须对同一份投影进行，否则 projectId 列为 "" 而 payload 缺省时会误判冲突。
				base, err := mtdadaProjectPayload(*existing)
				if err != nil {
					return err
				}
				if err := json.Unmarshal(base, &payload); err != nil {
					return err
				}
				operations = req.Operations
			}
			if err := applyMtdadaOperations(payload, operations); err != nil {
				if errors.Is(err, ErrMtdadaObjectMissing) || errors.Is(err, ErrMtdadaOperationConflict) {
					return err
				}
				return kernel.BadAuthRequest(err.Error())
			}
			delete(payload, "revision")
			delete(payload, "remoteContentHash")
			payload["id"] = jsonRawValue(mtdadaID)
			payload["updatedAt"] = jsonRawValue(now)
			raw, err := json.Marshal(payload)
			if err != nil {
				return err
			}
			if !req.TrustedServerMutation {
				if existing != nil {
					raw, err = New(tx, nil).repairPurgedMtdadaMediaReferences(userID, json.RawMessage(existing.PayloadJSON), raw)
					if err != nil {
						return err
					}
				}
				guard := New(tx, nil)
				if err := guard.validateNewWorkspaceBindings(userID, existing, raw); err != nil {
					return err
				}
				if err := guard.ValidateMtdadaMediaAssets(userID, raw); err != nil {
					return err
				}
			}
			project, err := mtdadaProjectFromJSONWithValidation(userID, raw, !req.TrustedServerMutation)
			if err != nil {
				return err
			}
			if project.ID != mtdadaID {
				return kernel.BadAuthRequest("画布 ID 与请求路径不一致")
			}
			if existing != nil {
				project.ID, project.CreatedAt, project.Revision, project.UpdatedAt = existing.ID, existing.CreatedAt, existing.Revision, now
			} else {
				project.CreatedAt, project.Revision, project.UpdatedAt = now, 0, now
			}
			var existingPayload string
			if existing != nil {
				existingPayload = existing.PayloadJSON
			}
			if err := quota(tx, existing == nil, int64(len(project.PayloadJSON)-len(existingPayload))); err != nil {
				return err
			}
			if err := tx.UpsertMtdadaProject(&project); err != nil {
				return err
			}
			result = UserDataSummary{ID: project.ID, Title: project.Title, CreatedAt: project.CreatedAt, UpdatedAt: project.UpdatedAt, Revision: project.Revision,
				SaveAudit: &MtdadaSaveAudit{NodesBefore: mtdadaNodeCount(existingPayload), NodesAfter: mtdadaNodeCount(project.PayloadJSON)}}
			encoded, err := json.Marshal(mtdadaMutationReceiptResult{Summary: result})
			if err != nil {
				return err
			}
			candidate.ResultJSON, candidate.Revision = string(encoded), project.Revision
			return tx.FinalizeMtdadaMutationReceipt(candidate)
		})
	})
	if errors.Is(err, ErrMtdadaObjectMissing) {
		return UserDataSummary{}, mtdadaMutationError("mtdada_object_missing", err.Error())
	}
	if errors.Is(err, ErrMtdadaOperationConflict) {
		return UserDataSummary{}, mtdadaMutationError("mtdada_field_conflict", err.Error())
	}
	if errors.Is(err, repository.ErrMtdadaRevisionConflict) {
		retry := mtdadaMutationError("mtdada_concurrent_write", "画布正在更新，将自动重放原请求")
		retry.Retryable = true
		return UserDataSummary{}, retry
	}
	if errors.Is(err, repository.ErrMtdadaEditLease) {
		return UserDataSummary{}, mtdadaMutationError("mtdada_edit_lease_conflict", err.Error())
	}
	return result, err
}

func mtdadaMutationError(reason kernel.ErrorReason, message string) *kernel.AppError {
	err := kernel.NewAppError(http.StatusConflict, message)
	err.Reason = reason
	return err
}

func (s *Service) upsertUserMtdadaProjectWithHistory(userID string, raw json.RawMessage, reason string) (UserDataSummary, error) {
	var version struct {
		Revision *int64 `json:"revision"`
	}
	if err := json.Unmarshal(raw, &version); err != nil {
		return UserDataSummary{}, kernel.BadAuthRequest("画布版本格式错误")
	}
	if version.Revision == nil {
		return UserDataSummary{}, kernel.NewAppError(http.StatusPreconditionRequired, "缺少画布版本，请保留本地草稿后重新加载画布")
	}
	if *version.Revision < 0 || *version.Revision >= 9007199254740991 {
		return UserDataSummary{}, kernel.BadAuthRequest("画布版本无效")
	}
	project, err := mtdadaProjectFromJSON(userID, raw)
	if err != nil {
		return UserDataSummary{}, err
	}
	raw = json.RawMessage(project.PayloadJSON)
	var audit MtdadaSaveAudit
	err = s.host.WithStorageLock(func() error {
		if err := s.ValidateMtdadaMediaAssets(userID, raw); err != nil {
			return err
		}
		existing, existingErr := s.repo.MtdadaProjectForUser(userID, project.ID)
		if existingErr != nil && !errors.Is(existingErr, gorm.ErrRecordNotFound) {
			return existingErr
		}
		if err := s.validateNewWorkspaceBindings(userID, existing, raw); err != nil {
			return err
		}
		existingBytes := int64(0)
		project.Revision = *version.Revision
		project.UpdatedAt = time.Now().UTC()
		if existing != nil {
			existingBytes = int64(len([]byte(existing.PayloadJSON)))
			project.CreatedAt = existing.CreatedAt
		}
		if (existing == nil && project.Revision != 0) || (existing != nil && project.Revision != existing.Revision) {
			return mtdadaRevisionConflict()
		}
		var payload map[string]json.RawMessage
		if err := json.Unmarshal(raw, &payload); err != nil {
			return err
		}
		delete(payload, "revision")
		delete(payload, "remoteContentHash")
		payload["viewport"] = json.RawMessage(`{"x":0,"y":0,"k":1}`)
		if existing != nil {
			var previous map[string]json.RawMessage
			if json.Unmarshal([]byte(existing.PayloadJSON), &previous) == nil && previous["viewport"] != nil {
				payload["viewport"] = previous["viewport"]
			}
		}
		payload["createdAt"], _ = json.Marshal(project.CreatedAt)
		payload["updatedAt"], _ = json.Marshal(project.UpdatedAt)
		cleaned, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		project.PayloadJSON = string(cleaned)
		if err := s.host.StructuredQuota(userID, "mtdada", errors.Is(existingErr, gorm.ErrRecordNotFound), int64(len(cleaned))-existingBytes); err != nil {
			return err
		}
		if err := SaveDocumentWithHistory(s.repo, existing, &project, reason); err != nil {
			if errors.Is(err, repository.ErrMtdadaEditLease) {
				return mtdadaMutationError("mtdada_edit_lease_conflict", err.Error())
			}
			if errors.Is(err, repository.ErrMtdadaRevisionConflict) {
				return mtdadaRevisionConflict()
			}
			var missing *repository.MtdadaHistoryResourceMissingError
			if errors.As(err, &missing) {
				return mtdadaResourcesMissingError(missing.References)
			}
			return err
		}
		audit.NodesAfter = mtdadaNodeCount(project.PayloadJSON)
		if existing != nil {
			audit.NodesBefore = mtdadaNodeCount(existing.PayloadJSON)
		}
		if existingErr != nil || existing.PayloadJSON != project.PayloadJSON || existing.Title != project.Title {
			s.host.RecordActivity(userID, "mtdada", 1)
		}
		return nil
	})
	if err != nil {
		return UserDataSummary{}, err
	}
	return UserDataSummary{ID: project.ID, Title: project.Title, CreatedAt: project.CreatedAt, UpdatedAt: project.UpdatedAt, Revision: project.Revision, SaveAudit: &audit}, nil
}

func (s *Service) DeleteUserMtdadaProject(userID string, id string) error {
	err := s.repo.DeleteMtdadaProject(userID, id)
	var busy *repository.MtdadaAgentBusyError
	if errors.As(err, &busy) {
		return &kernel.AppError{Status: 409, Code: 409, Reason: "mtdada_agent_busy", Message: "画布 Agent 仍在执行或收尾，请先停止并等待任务完成后再删除",
			Details: map[string]any{"mtdadaId": id, "agent": busy.Activity}}
	}
	if errors.Is(err, repository.ErrMtdadaEditLease) {
		return mtdadaMutationError("mtdada_edit_lease_conflict", err.Error())
	}
	return err
}

func AssetFromJSON(userID string, raw json.RawMessage) (model.Asset, error) {
	if len(raw) > 4<<20 {
		return model.Asset{}, kernel.BadAuthRequest("素材数据超过 4MB，请先把媒体文件保存到资源存储")
	}
	if err := ValidateSyncedPayload(raw, "素材"); err != nil {
		return model.Asset{}, err
	}
	var payload struct {
		ID               string `json:"id"`
		FolderID         string `json:"folderId"`
		Kind             string `json:"kind"`
		Category         string `json:"category"`
		Status           string `json:"status"`
		PrimaryVersionID string `json:"primaryVersionId"`
		Title            string `json:"title"`
		CreatedAt        string `json:"createdAt"`
		UpdatedAt        string `json:"updatedAt"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return model.Asset{}, kernel.BadAuthRequest("素材数据格式错误")
	}
	now := time.Now()
	createdAt := parseClientTime(payload.CreatedAt, now)
	updatedAt := parseClientTime(payload.UpdatedAt, createdAt)
	id := strings.TrimSpace(payload.ID)
	if id == "" {
		id = kernel.NewID()
	}
	if utf8.RuneCountInString(id) > model.AssetIDMaxLength {
		return model.Asset{}, kernel.BadAuthRequest("素材 ID 不能超过 80 个字符")
	}
	primaryVersionID := strings.TrimSpace(payload.PrimaryVersionID)
	if utf8.RuneCountInString(primaryVersionID) > 36 {
		return model.Asset{}, kernel.BadAuthRequest("素材主版本 ID 不能超过 36 个字符")
	}
	if err := validateUserAssetDocument(raw); err != nil {
		return model.Asset{}, err
	}
	category := model.NormalizeAssetCategory(model.AssetCategory(payload.Category), payload.Kind)
	status := model.AssetVersionStatus(strings.TrimSpace(payload.Status))
	if status == "" {
		status = model.AssetVersionStatusConfirmed
	}
	return model.Asset{
		ID:               id,
		UserID:           userID,
		FolderID:         strings.TrimSpace(payload.FolderID),
		Kind:             strings.TrimSpace(payload.Kind),
		Category:         category,
		Status:           status,
		PrimaryVersionID: primaryVersionID,
		Title:            strings.TrimSpace(payload.Title),
		PayloadJSON:      string(raw),
		CreatedAt:        createdAt,
		UpdatedAt:        updatedAt,
	}, nil
}

func mtdadaProjectFromJSON(userID string, raw json.RawMessage) (model.MtdadaProject, error) {
	return mtdadaProjectFromJSONWithValidation(userID, raw, true)
}

func mtdadaProjectFromJSONWithValidation(userID string, raw json.RawMessage, validate bool) (model.MtdadaProject, error) {
	canonical, _, err := mtdadadoc.Canonicalize(raw)
	if err != nil {
		return model.MtdadaProject{}, kernel.BadAuthRequest(err.Error())
	}
	raw = canonical
	if validate {
		if err := ValidateSyncedPayload(raw, "画布"); err != nil {
			return model.MtdadaProject{}, err
		}
	}
	var payload struct {
		ID        string `json:"id"`
		Title     string `json:"title"`
		ProjectID string `json:"projectId"`
		CreatedAt string `json:"createdAt"`
		UpdatedAt string `json:"updatedAt"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return model.MtdadaProject{}, kernel.WrapAppError(http.StatusBadRequest, "画布数据格式错误", err)
	}
	if _, team := model.TeamIDFromContentKey(userID); team && strings.TrimSpace(payload.ProjectID) != "" {
		return model.MtdadaProject{}, kernel.BadAuthRequest("团队空间不能关联个人项目")
	}
	now := time.Now()
	createdAt := parseClientTime(payload.CreatedAt, now)
	updatedAt := parseClientTime(payload.UpdatedAt, createdAt)
	id := strings.TrimSpace(payload.ID)
	if id == "" {
		id = kernel.NewID()
	}
	return model.MtdadaProject{
		ID:          id,
		UserID:      userID,
		ProjectID:   strings.TrimSpace(payload.ProjectID),
		Title:       strings.TrimSpace(payload.Title),
		PayloadJSON: string(raw),
		CreatedAt:   createdAt,
		UpdatedAt:   updatedAt,
	}, nil
}

func ValidateSyncedPayload(raw json.RawMessage, label string) error {
	var payload interface{}
	if err := json.Unmarshal(raw, &payload); err == nil && ContainsInlineMediaDataURL(payload) {
		return kernel.BadAuthRequest(label + "数据包含内嵌媒体，请先上传到资源存储")
	}
	return nil
}

// 同步数据只禁止作为字段值存在的媒体 Data URL；提示词和上游错误文案可能合法提到相同字符串。
func ContainsInlineMediaDataURL(value interface{}) bool {
	switch item := value.(type) {
	case string:
		text := strings.ToLower(strings.TrimSpace(item))
		return strings.HasPrefix(text, "data:image/") || strings.HasPrefix(text, "data:video/") || strings.HasPrefix(text, "data:audio/")
	case []interface{}:
		for _, child := range item {
			if ContainsInlineMediaDataURL(child) {
				return true
			}
		}
	case map[string]interface{}:
		for _, child := range item {
			if ContainsInlineMediaDataURL(child) {
				return true
			}
		}
	}
	return false
}

func parseClientTime(value string, fallback time.Time) time.Time {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	if parsed, err := time.Parse(time.RFC3339Nano, value); err == nil {
		return parsed
	}
	return fallback
}
