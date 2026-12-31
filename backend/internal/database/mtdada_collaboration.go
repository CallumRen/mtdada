package database

import (
	"gorm.io/gorm"
	"mtdada/backend/internal/model"
)

func migrateMtdadaCollaboration(tx *gorm.DB) error {
	return tx.AutoMigrate(&model.MtdadaEditLease{})
}
