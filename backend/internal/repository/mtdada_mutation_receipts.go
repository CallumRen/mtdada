package repository

import (
	"errors"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"mtdada/backend/internal/model"
)

// LockMtdadaMutation serializes all operations for an existing mtdada, including
// deletion. On SQLite this first write also avoids a deferred read transaction
// trying to upgrade its stale snapshot to a write lock.
func (r *Repository) LockMtdadaMutation(userID, mtdadaID string) error {
	return r.db.Model(&model.MtdadaProject{}).Where("id = ? AND user_id = ?", mtdadaID, userID).
		UpdateColumn("revision", gorm.Expr("revision")).Error
}

func (r *Repository) MtdadaMutationReceiptForUser(userID, mtdadaID, mutationID string) (*model.MtdadaMutationReceipt, error) {
	var receipt model.MtdadaMutationReceipt
	err := r.db.First(&receipt, "user_id = ? AND mtdada_id = ? AND mutation_id = ?", userID, mtdadaID, mutationID).Error
	return &receipt, err
}

func (r *Repository) TryCreateMtdadaMutationReceipt(receipt *model.MtdadaMutationReceipt) (bool, error) {
	if receipt.CreatedAt.IsZero() {
		receipt.CreatedAt = time.Now().UTC()
	}
	result := r.db.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "user_id"}, {Name: "mtdada_id"}, {Name: "mutation_id"}}, DoNothing: true}).Create(receipt)
	return result.RowsAffected == 1, result.Error
}

func (r *Repository) FinalizeMtdadaMutationReceipt(receipt *model.MtdadaMutationReceipt) error {
	if receipt.ResultJSON == "" {
		return errors.New("mtdada mutation receipt requires a committed result")
	}
	result := r.db.Model(&model.MtdadaMutationReceipt{}).Where("id = ? AND payload_digest = ?", receipt.ID, receipt.PayloadDigest).
		Updates(map[string]any{"result_json": receipt.ResultJSON, "revision": receipt.Revision})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return errors.New("mtdada mutation receipt was not finalized")
	}
	return nil
}

// DeleteMtdadaMutationReceiptsBefore 分批删除过期回执，每批独立提交，避免首次清理积压数据时长时间持有锁。
// 回执只服务于响应丢失后的短期重放；过期后重放的请求按字段/对象基线校验，已生效的操作返回冲突或成为空操作。
func (r *Repository) DeleteMtdadaMutationReceiptsBefore(cutoff time.Time, batchSize int) (int64, error) {
	if batchSize <= 0 {
		batchSize = 1000
	}
	var total int64
	for {
		expired := r.db.Model(&model.MtdadaMutationReceipt{}).Select("id").Where("created_at < ?", cutoff).Order("created_at").Limit(batchSize)
		result := r.db.Where("id IN (?)", expired).Delete(&model.MtdadaMutationReceipt{})
		if result.Error != nil {
			return total, result.Error
		}
		total += result.RowsAffected
		if result.RowsAffected < int64(batchSize) {
			return total, nil
		}
	}
}
