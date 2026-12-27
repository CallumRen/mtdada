package repository

import (
	"mtdada/backend/internal/model"
	"strings"
)

type MtdadaDirectoryEntry struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

func (r *Repository) AgentMtdadaDirectory(userID, search string, offset, limit int) ([]MtdadaDirectoryEntry, int64, error) {
	query := r.db.Model(&model.MtdadaProject{}).Where("user_id = ?", userID)
	if search != "" {
		query = query.Where("lower(title) LIKE ?", "%"+strings.ToLower(search)+"%")
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	rows := []MtdadaDirectoryEntry{}
	err := query.Select("id", "title").Order("updated_at desc, id asc").Offset(offset).Limit(limit).Scan(&rows).Error
	return rows, total, err
}

// MtdadaProjectMetadataForUser reads only fields needed to validate a cached
// mtdada representation, avoiding the large JSON body when the caller's ETag
// is still current.
func (r *Repository) MtdadaProjectMetadataForUser(userID string, id string) (*model.MtdadaProject, error) {
	var project model.MtdadaProject
	if err := r.db.Select("id", "user_id", "project_id", "title", "revision", "created_at", "updated_at").
		First(&project, "id = ? AND user_id = ?", id, userID).Error; err != nil {
		return nil, err
	}
	return &project, nil
}
