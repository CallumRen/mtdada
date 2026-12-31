package database

import (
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
	return nil
}

func migrateMtdadaNodeScope(tx *gorm.DB, userID, mtdadaID string) error {
	normalize := func(raw string) (string, bool, error) {
		next, changed, err := mtdadadoc.Canonicalize([]byte(raw))
		if err != nil {
			return "", false, err
		}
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
	return nil
}
