package repository

import (
	"mtdada/backend/internal/model"
)

type ProjectAssetImageReference struct {
	AssetID    string
	ResourceID string
}

// ProjectAssetImageReferences returns only server-owned historical image bindings.
func (r *Repository) ProjectAssetImageReferences(userID string, assetIDs []string) ([]ProjectAssetImageReference, error) {
	references := []ProjectAssetImageReference{}
	if len(assetIDs) == 0 {
		return references, nil
	}
	err := r.db.Table("asset_representations").
		Select("asset_versions.asset_id, asset_representations.resource_id").
		Joins("JOIN asset_versions ON asset_versions.id = asset_representations.asset_version_id").
		Joins("JOIN assets ON assets.id = asset_versions.asset_id").
		Where("assets.user_id = ? AND assets.id IN ? AND assets.category IN ? AND asset_representations.media_type = ?", userID, assetIDs, []model.AssetCategory{model.AssetCategoryEnvironment, model.AssetCategoryProp}, "image").
		Scan(&references).Error
	return references, err
}
