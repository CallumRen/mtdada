package repository

import (
	"testing"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	_ "modernc.org/sqlite"
	"mtdada/backend/internal/model"
)

func setupBillingPoolTestRepo(t *testing.T) *Repository {
	t.Helper()
	db, err := gorm.Open(sqlite.New(sqlite.Config{DriverName: "sqlite", DSN: "file:" + newRepositoryID() + "?mode=memory&cache=shared"}), &gorm.Config{})
	if err != nil {
		t.Fatalf("gorm.Open() error = %v", err)
	}
	if err := db.AutoMigrate(
		&model.User{},
		&model.CreditAccount{},
		&model.CreditLedgerEntry{},
		&model.BillingOrder{},
		&model.Task{},
		&model.ApiCallLog{},
	); err != nil {
		t.Fatalf("AutoMigrate() error = %v", err)
	}
	return New(db)
}
