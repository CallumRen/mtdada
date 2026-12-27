package repository

import (
	"errors"
	"strings"
	"time"

	"mtdada/backend/internal/model"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type DiscoverMtdadaFilter struct {
	Category string
	Query    string
	Status   string
	Sort     string
}

func discoverMtdadaFilteredQuery(query *gorm.DB, filter DiscoverMtdadaFilter, publishedOnly bool) *gorm.DB {
	query = query.Where("deleted_at IS NULL")
	if publishedOnly {
		query = query.Where("status = ?", model.DiscoverMtdadaStatusPublished)
	} else if status := strings.TrimSpace(filter.Status); status != "" && status != "all" {
		query = query.Where("status = ?", status)
	}
	if category := strings.TrimSpace(filter.Category); category != "" && category != "all" && category != "全部" {
		query = query.Where("category = ?", category)
	}
	if value := strings.ToLower(strings.TrimSpace(filter.Query)); value != "" {
		pattern := "%" + escapeLikeValue(value) + "%"
		query = query.Where("LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\' OR LOWER(tags_json) LIKE ? ESCAPE '\\'", pattern, pattern, pattern)
	}
	return query
}

func discoverOrderClause(sortKey string, publishedOnly bool) string {
	switch strings.TrimSpace(sortKey) {
	case "clones":
		return "clone_count DESC, sort_order DESC, published_at DESC, created_at DESC"
	case "likes":
		return "like_count DESC, sort_order DESC, published_at DESC, created_at DESC"
	case "latest":
		if publishedOnly {
			return "published_at DESC, created_at DESC"
		}
		return "updated_at DESC, created_at DESC"
	default:
		if publishedOnly {
			return "sort_order DESC, published_at DESC, created_at DESC"
		}
		return "sort_order DESC, updated_at DESC, created_at DESC"
	}
}

func (r *Repository) DiscoverMtdadaBoardsPage(page int, pageSize int, filter DiscoverMtdadaFilter, publishedOnly bool) ([]model.DiscoverMtdada, int64, error) {
	var items []model.DiscoverMtdada
	var total int64
	query := discoverMtdadaFilteredQuery(r.db.Model(&model.DiscoverMtdada{}), filter, publishedOnly)
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := query.Order(discoverOrderClause(filter.Sort, publishedOnly)).
		Offset((page - 1) * pageSize).
		Limit(pageSize).
		Find(&items).Error
	return items, total, err
}

func (r *Repository) DiscoverMtdadaCategories(publishedOnly bool) ([]UserAssetFacetRow, error) {
	var rows []UserAssetFacetRow
	query := discoverMtdadaFilteredQuery(r.db.Model(&model.DiscoverMtdada{}), DiscoverMtdadaFilter{}, publishedOnly)
	err := query.Select("category AS key, COUNT(*) AS count").Group("category").Scan(&rows).Error
	return rows, err
}

func (r *Repository) DiscoverMtdadaByID(id string) (*model.DiscoverMtdada, error) {
	var item model.DiscoverMtdada
	if err := r.db.Where("id = ? AND deleted_at IS NULL", strings.TrimSpace(id)).First(&item).Error; err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *Repository) CreateDiscoverMtdada(item *model.DiscoverMtdada) error {
	return r.db.Create(item).Error
}

func (r *Repository) UpdateDiscoverMtdadaFields(id string, fields map[string]any) error {
	res := r.db.Model(&model.DiscoverMtdada{}).
		Where("id = ? AND deleted_at IS NULL", strings.TrimSpace(id)).
		Updates(fields)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func (r *Repository) SoftDeleteDiscoverMtdada(id string, deletedAt time.Time) error {
	res := r.db.Model(&model.DiscoverMtdada{}).
		Where("id = ? AND deleted_at IS NULL", strings.TrimSpace(id)).
		Updates(map[string]any{"deleted_at": &deletedAt, "updated_at": deletedAt})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func (r *Repository) IncrementDiscoverMtdadaViews(id string) error {
	return r.db.Model(&model.DiscoverMtdada{}).
		Where("id = ? AND deleted_at IS NULL", strings.TrimSpace(id)).
		UpdateColumn("view_count", gorm.Expr("view_count + 1")).Error
}

func (r *Repository) DiscoverLikedMap(userID string, discoverIDs []string) (map[string]bool, error) {
	result := make(map[string]bool, len(discoverIDs))
	if strings.TrimSpace(userID) == "" || len(discoverIDs) == 0 {
		return result, nil
	}
	var rows []model.DiscoverMtdadaLike
	if err := r.db.Select("discover_id").Where("user_id = ? AND discover_id IN ?", userID, discoverIDs).Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, row := range rows {
		result[row.DiscoverID] = true
	}
	return result, nil
}

func (r *Repository) ToggleDiscoverMtdadaLike(discoverID string, userID string, newLikeID string) (bool, int64, error) {
	var liked bool
	var likeCount int64
	err := r.db.Transaction(func(tx *gorm.DB) error {
		var item model.DiscoverMtdada
		if err := tx.Where("id = ? AND status = ? AND deleted_at IS NULL", discoverID, model.DiscoverMtdadaStatusPublished).First(&item).Error; err != nil {
			return err
		}
		var existing model.DiscoverMtdadaLike
		findErr := tx.Where("discover_id = ? AND user_id = ?", discoverID, userID).First(&existing).Error
		switch {
		case findErr == nil:
			if err := tx.Delete(&existing).Error; err != nil {
				return err
			}
			liked = false
			if err := tx.Model(&model.DiscoverMtdada{}).
				Where("id = ?", discoverID).
				UpdateColumn("like_count", gorm.Expr("CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END")).Error; err != nil {
				return err
			}
		case errors.Is(findErr, gorm.ErrRecordNotFound):
			like := &model.DiscoverMtdadaLike{
				ID:         newLikeID,
				DiscoverID: discoverID,
				UserID:     userID,
				CreatedAt:  time.Now().UTC(),
			}
			res := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "discover_id"}, {Name: "user_id"}}, DoNothing: true}).Create(like)
			if res.Error != nil {
				return res.Error
			}
			liked = true
			if res.RowsAffected > 0 {
				if err := tx.Model(&model.DiscoverMtdada{}).
					Where("id = ?", discoverID).
					UpdateColumn("like_count", gorm.Expr("like_count + 1")).Error; err != nil {
					return err
				}
			}
		default:
			return findErr
		}
		return tx.Model(&model.DiscoverMtdada{}).Select("like_count").Where("id = ?", discoverID).Scan(&likeCount).Error
	})
	return liked, likeCount, err
}

func (r *Repository) DiscoverProtectedResourceIDs() (map[string]struct{}, error) {
	var rows []model.DiscoverMtdada
	if err := r.db.Select("cover_resource_id", "snapshot_resource_ids_json").Where("deleted_at IS NULL").Find(&rows).Error; err != nil {
		return nil, err
	}
	ids := make(map[string]struct{})
	for _, row := range rows {
		if id := strings.TrimSpace(row.CoverResourceID); id != "" {
			ids[id] = struct{}{}
		}
		for _, id := range model.DecodeDiscoverStringSlice(row.SnapshotResourceIDsJSON) {
			if id != "" {
				ids[id] = struct{}{}
			}
		}
	}
	return ids, nil
}

func (r *Repository) CreateDiscoverMtdadaClone(clone *model.DiscoverMtdadaClone) error {
	return r.db.Create(clone).Error
}

func (r *Repository) UpdateDiscoverMtdadaCloneFields(id string, fields map[string]any) error {
	return r.db.Model(&model.DiscoverMtdadaClone{}).Where("id = ?", strings.TrimSpace(id)).Updates(fields).Error
}

func (r *Repository) DiscoverMtdadaCloneForUser(userID string, cloneID string) (*model.DiscoverMtdadaClone, error) {
	var clone model.DiscoverMtdadaClone
	if err := r.db.Where("id = ? AND user_id = ?", strings.TrimSpace(cloneID), strings.TrimSpace(userID)).First(&clone).Error; err != nil {
		return nil, err
	}
	return &clone, nil
}

func (r *Repository) MtdadaProjectByID(id string) (*model.MtdadaProject, error) {
	var project model.MtdadaProject
	if err := r.db.Where("id = ?", strings.TrimSpace(id)).First(&project).Error; err != nil {
		return nil, err
	}
	return &project, nil
}

func (r *Repository) AdminListSourceMtdadaProjects(queryText string, limit int) ([]model.MtdadaProject, error) {
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	query := r.db.Model(&model.MtdadaProject{}).Select("id", "user_id", "title", "revision", "created_at", "updated_at")
	if value := strings.ToLower(strings.TrimSpace(queryText)); value != "" {
		pattern := "%" + escapeLikeValue(value) + "%"
		query = query.Where("LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(id) LIKE ? ESCAPE '\\'", pattern, pattern)
	}
	var projects []model.MtdadaProject
	err := query.Order("updated_at DESC").Limit(limit).Find(&projects).Error
	return projects, err
}

func (r *Repository) CommitDiscoverCloneSuccess(
	discoverID string,
	cloneID string,
	newMtdadaID string,
	assetsToCreate []*model.Asset,
	versionsToCreate []*model.AssetVersion,
	repsToCreate []*model.AssetRepresentation,
	project *model.MtdadaProject,
	copiedBytes int64,
	copiedAssetIDsJSON string,
	validateFn func(*Repository) error,
) error {
	return r.Transaction(func(tx *Repository) error {
		for _, asset := range assetsToCreate {
			if err := tx.db.Create(asset).Error; err != nil {
				return err
			}
		}
		for _, version := range versionsToCreate {
			if err := tx.db.Create(version).Error; err != nil {
				return err
			}
		}
		for _, rep := range repsToCreate {
			if err := tx.db.Create(rep).Error; err != nil {
				return err
			}
		}
		if validateFn != nil {
			if err := validateFn(tx); err != nil {
				return err
			}
		}
		if err := tx.upsertMtdadaProject(project); err != nil {
			return err
		}
		if err := tx.db.Model(&model.DiscoverMtdada{}).
			Where("id = ? AND deleted_at IS NULL", discoverID).
			UpdateColumn("clone_count", gorm.Expr("clone_count + 1")).Error; err != nil {
			return err
		}
		return tx.db.Model(&model.DiscoverMtdadaClone{}).
			Where("id = ?", cloneID).
			Updates(map[string]any{
				"status":                model.DiscoverCloneStatusSucceeded,
				"progress":              100,
				"stage":                 "画布与素材已复刻完成",
				"new_mtdada_id":         newMtdadaID,
				"copied_asset_count":    len(assetsToCreate),
				"copied_bytes":          copiedBytes,
				"copied_asset_ids_json": copiedAssetIDsJSON,
				"updated_at":            time.Now().UTC(),
			}).Error
	})
}
