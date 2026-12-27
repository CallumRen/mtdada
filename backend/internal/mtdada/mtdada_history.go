package mtdada

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"mtdada/backend/internal/assets"
	"mtdada/backend/internal/kernel"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"

	"gorm.io/gorm"
)

const mtdadaHistoryLimit = 20
const mtdadaHistoryInterval = 5 * time.Minute

// 浏览器、云端 Agent 和创作任务共用此入口；外层事务仍负责任务和画布的一致性。
func SaveDocumentWithHistory(repo *repository.Repository, before *model.MtdadaProject, after *model.MtdadaProject, reason string) error {
	snapshot, resourceIDs, err := buildMtdadaSnapshot(before, *after, reason)
	if err != nil {
		return err
	}
	refs := map[string]struct{}{}
	if err := assets.CollectOwnedDocumentReferences(after.PayloadJSON, refs); err != nil {
		return err
	}
	if len(resourceIDs) > 0 {
		resources, err := repo.ResourcesForUserIDs(after.UserID, resourceIDs)
		if err != nil {
			return err
		}
		ready := make(map[string]struct{}, len(resources))
		for _, resource := range resources {
			if resource.Status == model.ResourceStatusReady {
				ready[resource.ID] = struct{}{}
			}
		}
		retained := resourceIDs[:0]
		for _, id := range resourceIDs {
			if _, exists := ready[id]; exists {
				retained = append(retained, id)
			}
		}
		resourceIDs = retained
	}
	return repo.SaveMtdadaWithSnapshot(after, snapshot, resourceIDs, assets.SortedIDs(refs), after.UpdatedAt.Add(-mtdadaHistoryInterval), mtdadaHistoryLimit, reason == "before_restore" || reason == "before_resource_repair")
}

// Explicit repair keeps the damaged preimage for audit/undo, but only protects
// resources that still exist. The incoming document remains strictly validated.
func (s *Service) RepairUserMtdadaProject(userID string, raw json.RawMessage) (UserDataSummary, error) {
	return s.upsertUserMtdadaProjectWithHistory(userID, raw, "before_resource_repair")
}

func mtdadaRevisionConflict() error {
	return kernel.NewAppError(http.StatusConflict, "云端画布已有更新，未确认操作会保留并按原请求自动重放")
}

type MtdadaHistoryList struct {
	Snapshots       []model.MtdadaSnapshot `json:"snapshots"`
	CurrentRevision int64                  `json:"currentRevision"`
}

func (s *Service) scopedMtdadaHistoryProject(userID string, mtdadaID string) (*model.MtdadaProject, error) {
	project, err := s.repo.MtdadaProjectMetadata(userID, strings.TrimSpace(mtdadaID))
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, kernel.NewAppError(http.StatusNotFound, "画布不存在或无权访问")
	}
	if err != nil {
		return nil, err
	}
	return project, nil
}

func (s *Service) MtdadaHistory(userID string, mtdadaID string) (MtdadaHistoryList, error) {
	project, err := s.scopedMtdadaHistoryProject(userID, mtdadaID)
	if err != nil {
		return MtdadaHistoryList{}, err
	}
	items, err := s.repo.MtdadaSnapshots(project.UserID, project.ID, mtdadaHistoryLimit)
	return MtdadaHistoryList{Snapshots: items, CurrentRevision: project.Revision}, err
}

func (s *Service) MtdadaHistorySnapshot(userID string, mtdadaID, snapshotID string) (*model.MtdadaSnapshot, error) {
	project, err := s.scopedMtdadaHistoryProject(userID, mtdadaID)
	if err != nil {
		return nil, err
	}
	item, err := s.repo.MtdadaSnapshot(project.UserID, project.ID, snapshotID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, kernel.NewAppError(http.StatusNotFound, "历史版本不存在或已过期，请刷新历史列表")
	}
	return item, err
}

func (s *Service) RestoreMtdadaHistory(userID string, mtdadaID, snapshotID string, revision *int64) (UserDataSummary, error) {
	if revision == nil {
		return UserDataSummary{}, kernel.NewAppError(http.StatusPreconditionRequired, "请先刷新画布版本再恢复")
	}
	current, err := s.scopedMtdadaHistoryProject(userID, mtdadaID)
	if err != nil {
		return UserDataSummary{}, err
	}
	if current.Revision != *revision {
		return UserDataSummary{}, mtdadaRevisionConflict()
	}
	item, err := s.MtdadaHistorySnapshot(userID, mtdadaID, snapshotID)
	if err != nil {
		return UserDataSummary{}, err
	}
	var payload map[string]json.RawMessage
	if err := json.Unmarshal([]byte(item.PayloadJSON), &payload); err != nil {
		return UserDataSummary{}, err
	}
	// Restore document content while retaining its present ownership and business association.
	for key, value := range map[string]any{
		"id": current.ID, "revision": *revision, "createdAt": current.CreatedAt,
		"projectId": current.ProjectID,
	} {
		payload[key], _ = json.Marshal(value)
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return UserDataSummary{}, err
	}
	return s.upsertUserMtdadaProjectWithHistory(userID, raw, "before_restore")
}

func mtdadaHistoryContent(project model.MtdadaProject) ([]byte, error) {
	raw, err := mtdadaProjectPayload(project)
	if err != nil {
		return nil, err
	}
	var payload map[string]any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if err := decoder.Decode(&payload); err != nil {
		return nil, err
	}
	for _, key := range []string{"revision", "updatedAt", "createdAt", "viewport", "remoteContentHash"} {
		delete(payload, key)
	}
	return json.Marshal(payload)
}

func buildMtdadaSnapshot(before *model.MtdadaProject, after model.MtdadaProject, reason string) (*model.MtdadaSnapshot, []string, error) {
	if before == nil {
		return nil, nil, nil
	}
	oldContent, err := mtdadaHistoryContent(*before)
	if err != nil {
		return nil, nil, err
	}
	newContent, err := mtdadaHistoryContent(after)
	if err != nil {
		return nil, nil, err
	}
	if reason != "before_restore" && bytes.Equal(oldContent, newContent) {
		return nil, nil, nil
	}
	raw, err := mtdadaProjectPayload(*before)
	if err != nil {
		return nil, nil, err
	}
	var counts struct {
		Nodes       []json.RawMessage
		Connections []json.RawMessage
	}
	if err := json.Unmarshal(raw, &counts); err != nil {
		return nil, nil, err
	}
	resources := map[string]struct{}{}
	if err := assets.CollectOwnedDocumentReferences(string(raw), resources); err != nil {
		return nil, nil, err
	}
	return &model.MtdadaSnapshot{
		ID: kernel.NewID(), MtdadaID: before.ID, UserID: before.UserID, Revision: before.Revision,
		Title: before.Title, NodeCount: len(counts.Nodes), ConnectionCount: len(counts.Connections),
		PayloadJSON: string(raw), PayloadBytes: len(raw), Reason: reason,
		ContentUpdatedAt: before.UpdatedAt, CreatedAt: after.UpdatedAt,
	}, assets.SortedIDs(resources), nil
}

// Row metadata is authoritative, including changes made by project association operations.
func mtdadaProjectPayload(project model.MtdadaProject) (json.RawMessage, error) {
	metadata := []struct {
		key   string
		value any
	}{
		{key: "id", value: project.ID},
		{key: "title", value: project.Title},
		{key: "projectId", value: project.ProjectID},
		{key: "revision", value: project.Revision},
		{key: "createdAt", value: project.CreatedAt},
		{key: "updatedAt", value: project.UpdatedAt},
	}
	replacements := make(map[string]json.RawMessage, len(metadata))
	for _, item := range metadata {
		encoded, err := json.Marshal(item.value)
		if err != nil {
			return nil, err
		}
		replacements[item.key] = encoded
	}

	decoder := json.NewDecoder(strings.NewReader(project.PayloadJSON))
	opening, err := decoder.Token()
	if err != nil {
		return nil, err
	}
	if opening != json.Delim('{') {
		return nil, kernel.BadAuthRequest("画布数据格式错误")
	}

	result := make([]byte, 0, len(project.PayloadJSON)+128)
	result = append(result, '{')
	written := make(map[string]struct{}, len(replacements))
	first := true
	appendField := func(key string, value json.RawMessage) error {
		if !first {
			result = append(result, ',')
		}
		first = false
		encodedKey, err := json.Marshal(key)
		if err != nil {
			return err
		}
		result = append(result, encodedKey...)
		result = append(result, ':')
		result = append(result, value...)
		return nil
	}
	for decoder.More() {
		token, err := decoder.Token()
		if err != nil {
			return nil, err
		}
		key, ok := token.(string)
		if !ok {
			return nil, kernel.BadAuthRequest("画布数据格式错误")
		}
		var value json.RawMessage
		if err := decoder.Decode(&value); err != nil {
			return nil, err
		}
		if replacement, exists := replacements[key]; exists {
			if _, duplicate := written[key]; duplicate {
				continue
			}
			value = replacement
			written[key] = struct{}{}
		}
		if err := appendField(key, value); err != nil {
			return nil, err
		}
	}
	closing, err := decoder.Token()
	if err != nil {
		return nil, err
	}
	if closing != json.Delim('}') {
		return nil, kernel.BadAuthRequest("画布数据格式错误")
	}
	var trailing json.RawMessage
	if err := decoder.Decode(&trailing); err != io.EOF {
		if err == nil {
			return nil, kernel.BadAuthRequest("画布数据格式错误")
		}
		return nil, err
	}
	for _, item := range metadata {
		if _, exists := written[item.key]; exists {
			continue
		}
		if err := appendField(item.key, replacements[item.key]); err != nil {
			return nil, err
		}
	}
	result = append(result, '}')
	return json.RawMessage(result), nil
}
