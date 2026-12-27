package database

import (
	"gorm.io/gorm"
	"mtdada/backend/internal/model"
)

func migrateMtdadaTransfer(tx *gorm.DB) error {
	return tx.AutoMigrate(&model.MtdadaTransferExport{}, &model.MtdadaTransferImport{})
}
