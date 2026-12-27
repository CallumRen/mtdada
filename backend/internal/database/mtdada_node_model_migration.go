package database

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"mtdada/backend/internal/model"
	mtdadadoc "mtdada/backend/internal/mtdada/document"

	"gorm.io/gorm"
)

const mtdadaNodeModelChecksum = "sha256:mtdada-unified-text-nodes-v96"
const mtdadaMigrationBatch = 100

// Shares reference the live mtdada row. Only these explicit document columns
// can restore a mtdada; event journals and billed request identities are audit
// records, and must never be recursively rewritten as arbitrary JSON.
func migrateMtdadaNodeModel(tx *gorm.DB) error {
	tables := []string{}
	if tx.Migrator().HasTable(&model.MtdadaProject{}) {
		tables = append(tables, "SELECT user_id, id AS mtdada_id FROM mtdada_projects")
	}
	if tx.Migrator().HasTable(&model.MtdadaSnapshot{}) {
		tables = append(tables, "SELECT user_id, mtdada_id FROM mtdada_snapshots")
	}
	if tx.Migrator().HasTable(&model.CloudAgentMtdadaMutation{}) {
		tables = append(tables, "SELECT user_id, mtdada_id FROM cloud_agent_mtdada_mutations")
	}
	if len(tables) > 0 {
		lastUser, lastMtdada := "", ""
		first := true
		for {
			var scopes []struct{ UserID, MtdadaID string }
			query := tx.Table("(" + strings.Join(tables, " UNION ") + ") AS mtdada_scopes").Order("user_id, mtdada_id").Limit(mtdadaMigrationBatch)
			if !first {
				query = query.Where("user_id > ? OR (user_id = ? AND mtdada_id > ?)", lastUser, lastUser, lastMtdada)
			}
			if err := query.Find(&scopes).Error; err != nil {
				return err
			}
			if len(scopes) == 0 {
				break
			}
			for _, scope := range scopes {
				if err := migrateMtdadaNodeScope(tx, scope.UserID, scope.MtdadaID); err != nil {
					return fmt.Errorf("画布 %q 统一节点迁移失败：%w", scope.MtdadaID, err)
				}
			}
			last := scopes[len(scopes)-1]
			lastUser, lastMtdada, first = last.UserID, last.MtdadaID, false
		}
	}
	return migrateCreationMtdadaBaselines(tx)
}

func migrateMtdadaNodeScope(tx *gorm.DB, userID, mtdadaID string) error {
	// Hash mappings are scoped to one mtdada, so undo cannot borrow proof from a
	// different owner/document. No full documents remain in this map.
	hashes := map[string]string{}
	changedBefore := map[string]bool{}
	changedScope := false
	normalize := func(raw string) (string, bool, error) {
		next, changed, err := mtdadadoc.Canonicalize([]byte(raw))
		if err != nil {
			return "", false, err
		}
		if strings.TrimSpace(raw) != "" {
			var before, after map[string]any
			if err := json.Unmarshal([]byte(raw), &before); err != nil {
				return "", false, err
			}
			if err := json.Unmarshal(next, &after); err != nil {
				return "", false, err
			}
			nextHash := mtdadadoc.SnapshotHash(after)
			for _, oldHash := range mtdadaMigrationSnapshotHashes(before) {
				if existing, ok := hashes[oldHash]; ok && existing != nextHash {
					return "", false, fmt.Errorf("同一原始快照哈希对应不同迁移结果，拒绝推断撤销授权")
				}
				hashes[oldHash] = nextHash
			}
		}
		changedScope = changedScope || changed
		return string(next), changed, nil
	}
	if tx.Migrator().HasTable(&model.MtdadaProject{}) {
		var rows []model.MtdadaProject
		if err := tx.Where("user_id = ? AND id = ?", userID, mtdadaID).Find(&rows).Error; err != nil {
			return err
		}
		for _, row := range rows {
			next, changed, err := normalize(row.PayloadJSON)
			if err != nil {
				return fmt.Errorf("mtdada_projects.payload_json: %w", err)
			}
			if !changed {
				continue
			}
			if row.Revision >= 9007199254740990 || row.Revision < 0 {
				return fmt.Errorf("画布版本超出安全递增范围")
			}
			var payload map[string]json.RawMessage
			if err := json.Unmarshal([]byte(next), &payload); err != nil {
				return err
			}
			// Rows are authoritative; clients must re-read after the structural edit.
			delete(payload, "revision")
			now := time.Now().UTC()
			payload["updatedAt"], _ = json.Marshal(now)
			encoded, err := json.Marshal(payload)
			if err != nil {
				return err
			}
			result := tx.Model(&model.MtdadaProject{}).Where("id = ? AND user_id = ? AND revision = ?", row.ID, userID, row.Revision).
				Updates(map[string]any{"payload_json": string(encoded), "revision": row.Revision + 1, "updated_at": now})
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				return fmt.Errorf("画布迁移期间发生并发写入")
			}
		}
	}
	if tx.Migrator().HasTable(&model.MtdadaSnapshot{}) {
		var rows []model.MtdadaSnapshot
		if err := tx.Where("user_id = ? AND mtdada_id = ?", userID, mtdadaID).FindInBatches(&rows, mtdadaMigrationBatch, func(batch *gorm.DB, _ int) error {
			for _, row := range rows {
				next, changed, err := normalize(row.PayloadJSON)
				if err != nil {
					return fmt.Errorf("mtdada_snapshots %q: %w", row.ID, err)
				}
				if changed {
					// Historical revision/creation times and resource protection rows
					// retain their identity; only representation and byte count change.
					if err := tx.Model(&model.MtdadaSnapshot{}).Where("id = ?", row.ID).UpdateColumns(map[string]any{"payload_json": next, "payload_bytes": len([]byte(next))}).Error; err != nil {
						return err
					}
				}
			}
			return nil
		}).Error; err != nil {
			return err
		}
	}
	if tx.Migrator().HasTable(&model.CloudAgentMtdadaMutation{}) {
		var rows []model.CloudAgentMtdadaMutation
		if err := tx.Where("user_id = ? AND mtdada_id = ?", userID, mtdadaID).FindInBatches(&rows, mtdadaMigrationBatch, func(batch *gorm.DB, _ int) error {
			for _, row := range rows {
				if strings.TrimSpace(row.BeforeJSON) == "" {
					continue
				}
				next, changed, err := normalize(row.BeforeJSON)
				if err != nil {
					return fmt.Errorf("cloud_agent_mtdada_mutations %q: %w", row.ID, err)
				}
				var before map[string]any
				if err := json.Unmarshal([]byte(row.BeforeJSON), &before); err != nil {
					return err
				}
				if !changed && row.BeforeSnapshotHash == mtdadadoc.SnapshotHash(before) {
					continue
				}
				verified := false
				for _, oldHash := range mtdadaMigrationSnapshotHashes(before) {
					verified = verified || row.BeforeSnapshotHash == oldHash
				}
				if !verified {
					return fmt.Errorf("Agent 撤销快照 %q 的原始哈希不匹配，未迁移任何内容", row.ID)
				}
				changedBefore[row.ID], changedScope = true, true
				updates := map[string]any{"before_snapshot_hash": hashes[row.BeforeSnapshotHash]}
				if changed {
					updates["before_json"] = next
				}
				if err := tx.Model(&model.CloudAgentMtdadaMutation{}).Where("id = ?", row.ID).UpdateColumns(updates).Error; err != nil {
					return err
				}
			}
			return nil
		}).Error; err != nil {
			return err
		}
		if changedScope {
			rows = nil
			if err := tx.Where("user_id = ? AND mtdada_id = ?", userID, mtdadaID).FindInBatches(&rows, mtdadaMigrationBatch, func(batch *gorm.DB, _ int) error {
				for _, row := range rows {
					if mapped, exists := hashes[row.AfterSnapshotHash]; exists {
						if mapped != row.AfterSnapshotHash {
							if err := tx.Model(&model.CloudAgentMtdadaMutation{}).Where("id = ?", row.ID).UpdateColumn("after_snapshot_hash", mapped).Error; err != nil {
								return err
							}
						}
					} else if row.Status == "applied" && changedBefore[row.ID] {
						// There is no after-document to prove a new hash. Preserve the
						// snapshot for audit, but never fabricate undo authorization.
						if err := tx.Model(&model.CloudAgentMtdadaMutation{}).Where("id = ?", row.ID).UpdateColumn("status", "not_undoable").Error; err != nil {
							return err
						}
					}
				}
				return nil
			}).Error; err != nil {
				return err
			}
		}
	}
	return nil
}

// Old mutation rows have no hash-version column. Recompute only the two actual
// historical contracts: 5f359f2b normalized top-level presentation fields, then
// 8e8d78a5 excluded node timestamps. Each accepted hash still proves this exact
// preimage; these aliases must remain scoped to its owner and mtdada.
func mtdadaMigrationSnapshotHashes(doc map[string]any) []string {
	withNodeTimestamps := make(map[string]any, len(doc))
	original := make(map[string]any, len(doc))
	for key, value := range doc {
		if key != "viewport" && key != "updatedAt" {
			original[key] = value
		}
		switch key {
		case "id", "viewport", "updatedAt", "revision", "createdAt":
			continue
		case "title", "projectId":
			if text, ok := value.(string); ok && strings.TrimSpace(text) == "" {
				continue
			}
		}
		withNodeTimestamps[key] = value
	}
	for _, key := range []string{"nodes", "connections"} {
		if value, exists := withNodeTimestamps[key]; !exists || value == nil {
			withNodeTimestamps[key] = []any{}
		}
	}
	hashes := []string{mtdadadoc.SnapshotHash(doc)}
	for _, content := range []map[string]any{withNodeTimestamps, original} {
		// These maps contain only values decoded from valid JSON; this matches
		// the historical creationHash encoding, including its numeric contract.
		encoded, _ := json.Marshal(content)
		digest := sha256.Sum256(encoded)
		hashes = append(hashes, hex.EncodeToString(digest[:]))
	}
	return hashes
}

func migrateCreationMtdadaBaselines(tx *gorm.DB) error {
	if !tx.Migrator().HasTable(&model.CreationRun{}) {
		return nil
	}
	var rows []model.CreationRun
	return tx.Where("approved_mtdada_json IS NOT NULL AND approved_mtdada_json <> ?", "").FindInBatches(&rows, mtdadaMigrationBatch, func(batch *gorm.DB, _ int) error {
		for _, row := range rows {
			next, changed, err := mtdadadoc.Canonicalize([]byte(row.ApprovedMtdadaJSON))
			if err != nil {
				return fmt.Errorf("creation_runs %q 的画布批准基线无效：%w", row.ID, err)
			}
			if changed {
				if row.Revision >= 9007199254740990 || row.Revision < 0 {
					return fmt.Errorf("创作记录 %q 的版本超出安全递增范围", row.ID)
				}
				// Proposal/request digests are immutable authority, not mtdada hashes.
				if err := tx.Model(&model.CreationRun{}).Where("id = ?", row.ID).UpdateColumns(map[string]any{"approved_mtdada_json": string(next), "revision": row.Revision + 1}).Error; err != nil {
					return err
				}
			}
		}
		return nil
	}).Error
}
