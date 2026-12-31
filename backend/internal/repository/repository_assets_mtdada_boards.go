// 素材与画布项目的基础读写。
//
// 素材的彻底删除（含引用、Outbox）在 resource_reference.go 的 DeleteAssetsAndResources。

package repository

import (
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"mtdada/backend/internal/model"
	mtdadadoc "mtdada/backend/internal/mtdada/document"
)

func (r *Repository) Assets(userID string) ([]model.Asset, error) {
	var assets []model.Asset
	err := r.db.Order("updated_at desc").Find(&assets, "user_id = ?", userID).Error
	return assets, err
}

func (r *Repository) AssetSummaries(userID string) ([]model.Asset, error) {
	var assets []model.Asset
	err := r.db.Select("id", "folder_id", "kind", "category", "status", "primary_version_id", "title", "created_at", "updated_at").Order("updated_at desc").Find(&assets, "user_id = ?", userID).Error
	return assets, err
}

func (r *Repository) AssetForUser(userID string, id string) (*model.Asset, error) {
	var asset model.Asset
	if err := r.db.First(&asset, "id = ? AND user_id = ?", id, userID).Error; err != nil {
		return nil, err
	}
	return &asset, nil
}

func (r *Repository) AssetsForUserIDs(userID string, ids []string) ([]model.Asset, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var assets []model.Asset
	err := r.db.Find(&assets, "user_id = ? AND id IN ?", userID, ids).Error
	return assets, err
}

func (r *Repository) UpsertAsset(asset *model.Asset) error {
	result := r.db.Model(&model.Asset{}).
		Where("id = ? AND user_id = ?", asset.ID, asset.UserID).
		Updates(map[string]any{"folder_id": asset.FolderID, "kind": asset.Kind, "category": asset.Category, "status": asset.Status, "primary_version_id": asset.PrimaryVersionID, "title": asset.Title, "payload_json": asset.PayloadJSON, "updated_at": asset.UpdatedAt})
	if result.Error != nil || result.RowsAffected > 0 {
		return result.Error
	}
	return r.db.Create(asset).Error
}

func (r *Repository) DeleteAsset(userID string, id string) error {
	return r.DeleteAssetAndResources(userID, id, nil, nil, false)
}

func (r *Repository) FindExpiredArchivedAssets(cutoff time.Time, limit int) ([]model.Asset, error) {
	var assets []model.Asset
	if limit <= 0 {
		limit = 100
	}
	err := r.db.Where("status = ? AND updated_at <= ? AND user_id NOT LIKE ?", model.AssetVersionStatusArchived, cutoff, "t:%").
		Order("updated_at asc, id asc").
		Limit(limit).
		Find(&assets).Error
	return assets, err
}

func (r *Repository) ReplaceAssets(userID string, assets []model.Asset) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Delete(&model.Asset{}, "user_id = ?", userID).Error; err != nil {
			return err
		}
		if len(assets) == 0 {
			return nil
		}
		return tx.Create(&assets).Error
	})
}

func (r *Repository) MtdadaProjects(userID string) ([]model.MtdadaProject, error) {
	var projects []model.MtdadaProject
	err := r.db.Order("updated_at desc").Find(&projects, "user_id = ?", userID).Error
	return projects, err
}

func (r *Repository) MtdadaProjectSummaries(userID string) ([]model.MtdadaProject, error) {
	var projects []model.MtdadaProject
	err := r.db.Select("id", "title", "revision", "created_at", "updated_at").Order("updated_at desc").Find(&projects, "user_id = ?", userID).Error
	return projects, err
}

func (r *Repository) MtdadaProjectForUser(userID string, id string) (*model.MtdadaProject, error) {
	var project model.MtdadaProject
	if err := r.db.First(&project, "id = ? AND user_id = ?", id, userID).Error; err != nil {
		return nil, err
	}
	return &project, nil
}

func (r *Repository) UpsertMtdadaProject(project *model.MtdadaProject) error {
	canonical, changed, err := mtdadadoc.Canonicalize([]byte(project.PayloadJSON))
	if err != nil {
		return err
	}
	if changed {
		project.PayloadJSON = string(canonical)
	}
	return r.Transaction(func(tx *Repository) error {
		if project.Revision > 0 {
			if err := tx.LockMtdadaMutation(project.UserID, project.ID); err != nil {
				return err
			}
			before, err := tx.MtdadaProjectForUser(project.UserID, project.ID)
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrMtdadaRevisionConflict
			}
			if err != nil {
				return err
			}
			if err := tx.checkMtdadaEditLeases(before, project); err != nil {
				return err
			}
		}
		return tx.upsertMtdadaProject(project)
	})
}

func (r *Repository) upsertMtdadaProject(project *model.MtdadaProject) error {
	expected := project.Revision
	if expected < 0 {
		return ErrMtdadaRevisionConflict
	}
	if expected == 0 {
		created := *project
		created.Revision = 1
		result := r.db.Clauses(clause.OnConflict{DoNothing: true}).Create(&created)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrMtdadaRevisionConflict
		}
		project.Revision = 1
		r.mtdadaChanged(project.UserID, project.ID)
		return nil
	}
	// The revision predicate and increment must be in the same SQL statement.
	// A missing row is a conflict, never an invitation to recreate a deleted mtdada.
	result := r.db.Model(&model.MtdadaProject{}).
		Where("id = ? AND user_id = ? AND revision = ?", project.ID, project.UserID, expected).
		Updates(map[string]any{"project_id": project.ProjectID, "title": project.Title, "payload_json": project.PayloadJSON, "updated_at": project.UpdatedAt, "revision": expected + 1})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrMtdadaRevisionConflict
	}
	project.Revision = expected + 1
	r.mtdadaChanged(project.UserID, project.ID)
	return nil
}

func (r *Repository) DeleteMtdadaProject(userID string, id string) error {
	return r.Transaction(func(repo *Repository) error {
		tx := repo.db
		// Serialize deletion with saves before reading the history IDs to remove.
		if err := tx.Model(&model.MtdadaProject{}).Where("user_id = ? AND id = ?", userID, id).UpdateColumn("revision", gorm.Expr("revision")).Error; err != nil {
			return err
		}
		var snapshotIDs []string
		before, err := New(tx).MtdadaProjectForUser(userID, id)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := New(tx).checkMtdadaEditLeases(before, nil); err != nil {
			return err
		}
		if err := tx.Where("user_id = ? AND mtdada_id = ?", userID, id).Delete(&model.MtdadaEditLease{}).Error; err != nil {
			return err
		}
		if err := tx.Model(&model.MtdadaSnapshot{}).Where("user_id = ? AND mtdada_id = ?", userID, id).Pluck("id", &snapshotIDs).Error; err != nil {
			return err
		}
		if err := deleteMtdadaSnapshots(tx, snapshotIDs); err != nil {
			return err
		}
		if err := tx.Where("user_id = ? AND project_id = ?", userID, id).Delete(&model.MtdadaShare{}).Error; err != nil {
			return err
		}
		if err := tx.Model(&model.Task{}).Where("user_id = ? AND project_id = ?", userID, id).Update("project_id", "").Error; err != nil {
			return err
		}
		if err := tx.Delete(&model.MtdadaProject{}, "id = ? AND user_id = ?", id, userID).Error; err != nil {
			return err
		}
		repo.mtdadaChanged(userID, id)
		return nil
	})
}

func (r *Repository) UserMtdadaProjectsPage(userID string, page int, pageSize int, projectID string, search string, sort string) ([]model.MtdadaProject, int64, error) {
	var projects []model.MtdadaProject
	var total int64
	query := r.db.Model(&model.MtdadaProject{}).Where("user_id = ?", userID)
	if projectID == "independent" {
		query = query.Where("project_id = '' OR project_id IS NULL")
	} else if projectID != "" && projectID != "all" {
		query = query.Where("project_id = ?", projectID)
	}
	if search = strings.TrimSpace(search); search != "" {
		query = query.Where("LOWER(title) LIKE ?", "%"+strings.ToLower(search)+"%")
	}
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	order := "updated_at desc, id asc"
	if sort == "name" {
		order = "title asc, id asc"
	} else if sort == "nodes" {
		order = "COALESCE(json_array_length(payload_json, '$.nodes'), 0) desc, id asc"
		if r.db.Dialector.Name() == "postgres" {
			order = "COALESCE(jsonb_array_length(payload_json::jsonb->'nodes'), 0) desc, id asc"
		}
	}
	err := query.Order(order).Offset((page - 1) * pageSize).Limit(pageSize).Find(&projects).Error
	return projects, total, err
}
