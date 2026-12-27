package repository

import (
	"errors"
	"fmt"
	"slices"
	"time"

	"mtdada/backend/internal/assets"
	"mtdada/backend/internal/model"
	mtdadadoc "mtdada/backend/internal/mtdada/document"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrMtdadaHistoryResourceMissing = errors.New("画布历史引用的资源不存在")
var ErrMtdadaHistoryResourceReferenced = errors.New("资源仍被画布历史引用，无法删除")

type MtdadaHistoryResourceMissingError struct {
	ResourceIDs []string
	References  []assets.DocumentResourceReference
}

func (e *MtdadaHistoryResourceMissingError) Error() string {
	return fmt.Sprintf("mtdada history resources missing: %v", e.ResourceIDs)
}

func (e *MtdadaHistoryResourceMissingError) Unwrap() error {
	return ErrMtdadaHistoryResourceMissing
}

const mtdadaSnapshotSummaryColumns = "id, mtdada_id, user_id, revision, title, node_count, connection_count, payload_bytes, reason, content_updated_at, created_at"

func (r *Repository) MtdadaProjectMetadata(userID, id string) (*model.MtdadaProject, error) {
	var project model.MtdadaProject
	err := r.db.Omit("payload_json").Where("id = ? AND user_id = ?", id, userID).First(&project).Error
	return &project, err
}

func (r *Repository) MtdadaSnapshots(userID, mtdadaID string, limit int) ([]model.MtdadaSnapshot, error) {
	items := []model.MtdadaSnapshot{}
	err := r.db.Select(mtdadaSnapshotSummaryColumns).Where("user_id = ? AND mtdada_id = ?", userID, mtdadaID).
		Order("revision DESC").Limit(limit).Find(&items).Error
	return items, err
}

func (r *Repository) MtdadaSnapshot(userID, mtdadaID, id string) (*model.MtdadaSnapshot, error) {
	var item model.MtdadaSnapshot
	err := r.db.Where("id = ? AND user_id = ? AND mtdada_id = ?", id, userID, mtdadaID).First(&item).Error
	return &item, err
}

// The successful CAS takes the mtdada row lock before inspecting the history.
// Snapshot creation, reference protection and retention commit with the content.
func (r *Repository) SaveMtdadaWithSnapshot(project *model.MtdadaProject, snapshot *model.MtdadaSnapshot, resourceIDs, currentResourceIDs []string, cutoff time.Time, limit int, force bool) error {
	next := *project
	if snapshot != nil {
		canonical, changed, err := mtdadadoc.Canonicalize([]byte(snapshot.PayloadJSON))
		if err != nil {
			return err
		}
		if changed {
			copy := *snapshot
			copy.PayloadJSON, copy.PayloadBytes = string(canonical), len(canonical)
			snapshot = &copy
		}
	}
	err := r.Transaction(func(repo *Repository) error {
		tx := repo.db
		retained := make(map[string]bool)
		candidates := append(slices.Clone(currentResourceIDs), resourceIDs...)
		owned, err := repo.ResourcesForUserIDs(project.UserID, candidates)
		if err != nil {
			return err
		}
		ownedIDs := make(map[string]bool, len(owned))
		for _, resource := range owned {
			ownedIDs[resource.ID] = true
		}
		for _, id := range candidates {
			if ownedIDs[id] {
				continue
			}
			if retained[id] {
				continue
			}
			allowed, err := repo.RetainedMtdadaOfficialResource(project.UserID, project.ID, id)
			if err != nil {
				return err
			}
			retained[id] = allowed
		}
		if err := repo.UpsertMtdadaProject(&next); err != nil {
			return err
		}
		capture := false
		if snapshot != nil {
			var last model.MtdadaSnapshot
			err := tx.Select("id", "revision", "created_at").Where("mtdada_id = ?", project.ID).Order("revision DESC").First(&last).Error
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			capture = err != nil || (last.Revision != snapshot.Revision && (force || !last.CreatedAt.After(cutoff)))
		}
		requiredIDs := append([]string{}, currentResourceIDs...)
		if capture {
			requiredIDs = append(requiredIDs, resourceIDs...)
		}
		slices.Sort(requiredIDs)
		requiredIDs = slices.Compact(requiredIDs)
		if len(requiredIDs) > 0 {
			var resources []model.Resource
			query := tx.Select("id").Where("id IN ? AND user_id = ? AND status = ?", requiredIDs, project.UserID, model.ResourceStatusReady).Order("id")
			if r.Dialect() == "postgres" {
				query = query.Clauses(clause.Locking{Strength: "UPDATE"})
			}
			if err := query.Find(&resources).Error; err != nil {
				return err
			}
			found := make(map[string]struct{}, len(resources))
			for _, resource := range resources {
				found[resource.ID] = struct{}{}
			}
			for _, id := range requiredIDs {
				if _, exists := found[id]; exists {
					continue
				}
				if retained[id] {
					found[id] = struct{}{}
					continue
				}
				published, err := repo.PublishedOfficialResource(id)
				if err != nil {
					return err
				}
				if published {
					found[id] = struct{}{}
				}
			}
			missingIDs := make([]string, 0)
			allowDamagedPreimage := snapshot != nil && (snapshot.Reason == "before_resource_repair" || snapshot.Reason == "before_restore")
			for _, id := range requiredIDs {
				if _, exists := found[id]; !exists {
					if allowDamagedPreimage && !slices.Contains(currentResourceIDs, id) {
						continue
					}
					missingIDs = append(missingIDs, id)
				}
			}
			if len(missingIDs) > 0 {
				missingSet := make(map[string]struct{}, len(missingIDs))
				for _, id := range missingIDs {
					missingSet[id] = struct{}{}
				}
				missingRefs := make([]assets.DocumentResourceReference, 0)
				documents := map[string]string{"current": project.PayloadJSON}
				if capture {
					documents["history"] = snapshot.PayloadJSON
				}
				for _, source := range []string{"current", "history"} {
					refs, collectErr := assets.CollectDocumentResourceReferences(documents[source])
					if collectErr != nil {
						return collectErr
					}
					for _, ref := range refs {
						if _, missing := missingSet[ref.ResourceID]; missing {
							ref.Source = source
							missingRefs = append(missingRefs, ref)
						}
					}
				}
				for _, id := range missingIDs {
					if !containsResourceReference(missingRefs, id) {
						missingRefs = append(missingRefs, assets.DocumentResourceReference{ResourceID: id, Path: "history", ReferenceType: "snapshot"})
					}
				}
				return &MtdadaHistoryResourceMissingError{ResourceIDs: missingIDs, References: missingRefs}
			}
			if allowDamagedPreimage {
				resourceIDs = slices.DeleteFunc(slices.Clone(resourceIDs), func(id string) bool {
					_, exists := found[id]
					return !exists
				})
			}
		}
		if !capture {
			return nil
		}
		if err := tx.Create(snapshot).Error; err != nil {
			return err
		}
		refs := make([]model.MtdadaSnapshotResource, 0, len(resourceIDs))
		for _, id := range resourceIDs {
			refs = append(refs, model.MtdadaSnapshotResource{SnapshotID: snapshot.ID, ResourceID: id})
		}
		if len(refs) > 0 {
			if err := tx.CreateInBatches(refs, 200).Error; err != nil {
				return err
			}
		}
		var expired []string
		if err := tx.Model(&model.MtdadaSnapshot{}).Where("mtdada_id = ?", project.ID).Order("revision DESC").Offset(limit).Limit(100).Pluck("id", &expired).Error; err != nil {
			return err
		}
		return deleteMtdadaSnapshots(tx, expired)
	})
	if err == nil {
		*project = next
	}
	return err
}

func (r *Repository) MtdadaHistoryReferencesObject(resource *model.Resource) (bool, error) {
	var count int64
	aliases := r.db.Model(&model.Resource{}).Select("id").Where("endpoint = ? AND bucket = ? AND object_key = ?", resource.Endpoint, resource.Bucket, resource.ObjectKey)
	err := r.db.Model(&model.MtdadaSnapshotResource{}).
		Where("resource_id = ? OR resource_id IN (?)", resource.ID, aliases).
		Count(&count).Error
	return count > 0, err
}

func containsResourceReference(references []assets.DocumentResourceReference, resourceID string) bool {
	for _, reference := range references {
		if reference.ResourceID == resourceID {
			return true
		}
	}
	return false
}

func deleteMtdadaSnapshots(tx *gorm.DB, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	if err := tx.Where("snapshot_id IN ?", ids).Delete(&model.MtdadaSnapshotResource{}).Error; err != nil {
		return err
	}
	return tx.Where("id IN ?", ids).Delete(&model.MtdadaSnapshot{}).Error
}

func (r *Repository) MtdadaHistoryResourceReferences(resourceIDs []string) ([]ResourceDirectReference, error) {
	refs := []ResourceDirectReference{}
	if len(resourceIDs) == 0 {
		return refs, nil
	}
	err := r.db.Table("mtdada_snapshot_resources AS refs").
		Select("'画布历史版本' AS kind, snapshots.mtdada_id AS id, snapshots.title, refs.resource_id").
		Joins("JOIN mtdada_snapshots AS snapshots ON snapshots.id = refs.snapshot_id").
		Where("refs.resource_id IN ?", resourceIDs).Distinct().Scan(&refs).Error
	return refs, err
}

func (r *Repository) RequireNoMtdadaHistoryReferences(resourceIDs []string) error {
	if len(resourceIDs) == 0 {
		return nil
	}
	var resources []model.Resource
	query := r.db.Select("id").Where("id IN ?", resourceIDs).Order("id")
	if r.Dialect() == "postgres" {
		query = query.Clauses(clause.Locking{Strength: "UPDATE"})
	}
	if err := query.Find(&resources).Error; err != nil {
		return err
	}
	refs, err := r.MtdadaHistoryResourceReferences(resourceIDs)
	if err != nil {
		return err
	}
	if len(refs) > 0 {
		return ErrMtdadaHistoryResourceReferenced
	}
	return nil
}
