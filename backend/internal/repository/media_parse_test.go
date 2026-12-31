package repository

import (
	"errors"
	"testing"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"

	"mtdada/backend/internal/model"
)

func TestMediaParseAdmissionAndRollback(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })
	repo := New(db)
	if err := db.AutoMigrate(&model.User{}, &model.MediaParseLog{}); err != nil {
		t.Fatal(err)
	}
	user := model.User{ID: "parser-user", Username: "parser"}
	if err := repo.db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	makeLog := func() model.MediaParseLog {
		return model.MediaParseLog{ID: newRepositoryID(), UserID: user.ID, RequestKey: newRepositoryID(), Platform: "小红书", Status: "pending"}
	}
	first := makeLog()
	if err := repo.BeginMediaParse(&first, 1, 1); err != nil {
		t.Fatal(err)
	}
	duplicate := makeLog()
	duplicate.RequestKey = first.RequestKey
	if err := repo.BeginMediaParse(&duplicate, 1, 1); !errors.Is(err, ErrParseSubmitted) {
		t.Fatalf("duplicate: %v", err)
	}
	next := makeLog()
	if err := repo.BeginMediaParse(&next, 1, 5); !errors.Is(err, ErrParseConcurrency) {
		t.Fatal("concurrency", err)
	}
	if err := repo.FinishMediaParse(first); !errors.Is(err, ErrParseStateConflict) {
		t.Fatalf("pending finish: %v", err)
	}
	first.Status = "success"
	if err := repo.FinishMediaParse(first); err != nil {
		t.Fatal(err)
	}
	if err := repo.FinishMediaParse(first); !errors.Is(err, ErrParseStateConflict) {
		t.Fatal("completed request must stay final", err)
	}
	if err := repo.BeginMediaParse(&next, 1, 1); !errors.Is(err, ErrParseDaily) {
		t.Fatal("daily", err)
	}
	history, err := repo.MediaParseHistory(1, "parser", "小红书", "success")
	if err != nil || history.Today != 1 || history.Total != 1 || history.Succeeded != 1 || len(history.Items) != 1 || history.Items[0].Username != "parser" {
		t.Fatal(history, err)
	}
	if err := repo.BeginMediaParse(&next, 1, 2); err != nil {
		t.Fatalf("denied submissions must not consume quota: %v", err)
	}
}
