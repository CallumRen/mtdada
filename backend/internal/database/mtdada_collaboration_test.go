package database

import (
	"reflect"
	"testing"
	"time"

	"mtdada/backend/internal/model"
)

func TestMtdadaCollaborationUpgradeFrom56(t *testing.T) {
	db, err := Open(Config{Driver: "sqlite", DSN: "file:mtdada-collaboration-upgrade?mode=memory&cache=shared"})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&schemaMigration{}); err != nil {
		t.Fatal(err)
	}
	for _, item := range schemaMigrations {
		if item.version > 56 {
			break
		}
		if err := item.apply(db); err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&schemaMigration{Version: item.version, Name: item.name, Checksum: item.checksum, AppliedAt: time.Now()}).Error; err != nil {
			t.Fatal(err)
		}
	}
	// Initial schema creation uses current models; restore the real v56 boundary.
	if err := db.Migrator().DropTable(&model.MtdadaEditLease{}); err != nil {
		t.Fatal(err)
	}
	var before []schemaMigration
	if err := db.Order("version").Find(&before).Error; err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"existing-execution", "reservation", "other-owner"} {
		if err := db.Table("tasks").Create(map[string]any{"id": id, "user_id": "owner", "project_id": "mtdada", "operation": "text", "status": "text_replay", "prompt": "preserved"}).Error; err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		if err := MigrateSchema(db); err != nil {
			t.Fatal(err)
		}
	}
	var after []schemaMigration
	if err := db.Where("version <= ?", 56).Order("version").Find(&after).Error; err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(before, after) {
		t.Fatal("existing migration ledger changed")
	}
	if !db.Migrator().HasTable(&model.MtdadaEditLease{}) {
		t.Fatal("lease table missing")
	}
	var tasks []model.Task
	if err := db.Find(&tasks).Error; err != nil {
		t.Fatal(err)
	}
	if len(tasks) != 3 {
		t.Fatalf("lost tasks: %d", len(tasks))
	}
	for _, task := range tasks {
		if task.Status != "text_replay" || task.Prompt != "preserved" {
			t.Fatalf("task contents changed: %s", task.ID)
		}
	}
	status, err := ReadSchemaStatus(db)
	if err != nil || !status.Ready || status.Current != CurrentSchemaVersion {
		t.Fatalf("unexpected schema status: %+v %v", status, err)
	}
}
