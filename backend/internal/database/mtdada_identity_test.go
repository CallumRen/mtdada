package database

import (
	"os"
	"path/filepath"
	"testing"
)

func TestMtdadaEmptyDatabaseAndRestart(t *testing.T) {
	dir := t.TempDir()
	for pass := 1; pass <= 2; pass++ {
		db, err := Open(Config{DataDir: dir})
		if err != nil {
			t.Fatal(err)
		}
		sqlDB, err := db.DB()
		if err != nil {
			t.Fatal(err)
		}
		if err := MigrateSchema(db); err != nil {
			sqlDB.Close()
			t.Fatal(err)
		}
		if _, err := os.Stat(filepath.Join(dir, "mtdada.db")); err != nil {
			t.Fatal(err)
		}
		for _, table := range []string{"mtdada_projects", "mtdada_snapshots", "mtdada_snapshot_resources", "mtdada_edit_leases", "mtdada_schema_migrations", "tasks", "users", "resources"} {
			if !db.Migrator().HasTable(table) {
				t.Fatalf("missing table %s", table)
			}
		}
		if !db.Migrator().HasColumn("mtdada_snapshots", "mtdada_id") {
			t.Fatal("missing mtdada_id")
		}
		if pass == 1 {
			if err := db.Exec("INSERT INTO mtdada_projects (id,user_id,title,payload_json,revision) VALUES (?,?,?,?,?)", "board-1", "user-1", "马蹄哒哒", "{}", 1).Error; err != nil {
				t.Fatal(err)
			}
		} else {
			var name string
			if err := db.Raw("SELECT title FROM mtdada_projects WHERE id = ?", "board-1").Row().Scan(&name); err != nil || name != "马蹄哒哒" {
				t.Fatalf("restart title %q, %v", name, err)
			}
		}
		if err := sqlDB.Close(); err != nil {
			t.Fatal(err)
		}
	}
}
