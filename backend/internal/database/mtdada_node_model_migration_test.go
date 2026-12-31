package database

import (
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"mtdada/backend/internal/model"

	"gorm.io/gorm"
)

func mtdadaNodeMigrationDB(t *testing.T, driver string) *gorm.DB {
	t.Helper()
	dsn := filepath.Join(t.TempDir(), "mtdada-nodes.db")
	if driver == "postgres" {
		dsn = strings.TrimSpace(os.Getenv("MTDADA_TEST_POSTGRES_DSN"))
		if dsn == "" {
			t.Skip("set MTDADA_TEST_POSTGRES_DSN to an isolated test database")
		}
		admin, err := Open(Config{Driver: driver, DSN: dsn})
		if err != nil {
			t.Fatal(err)
		}
		schema := fmt.Sprintf("mtdada_node_migration_%d", time.Now().UnixNano())
		if err := admin.Exec(`CREATE SCHEMA "` + schema + `"`).Error; err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if err := admin.Exec(`DROP SCHEMA "` + schema + `" CASCADE`).Error; err != nil {
				t.Error(err)
			}
			if sqlDB, err := admin.DB(); err == nil {
				sqlDB.Close()
			}
		})
		if strings.Contains(dsn, "://") {
			parsed, err := url.Parse(dsn)
			if err != nil {
				t.Fatal(err)
			}
			query := parsed.Query()
			query.Set("search_path", schema)
			parsed.RawQuery = query.Encode()
			dsn = parsed.String()
		} else {
			dsn += " search_path=" + schema
		}
	}
	db, err := Open(Config{Driver: driver, DSN: dsn})
	if err != nil {
		t.Fatal(err)
	}
	if sqlDB, err := db.DB(); err == nil {
		t.Cleanup(func() { sqlDB.Close() })
	}
	if err := db.AutoMigrate(&model.MtdadaProject{}, &model.MtdadaSnapshot{}, &model.MtdadaSnapshotResource{}, &model.MtdadaShare{}, &model.MtdadaMutationReceipt{}); err != nil {
		t.Fatal(err)
	}
	return db
}

func migrationMtdada(t *testing.T, content string) string {
	t.Helper()
	doc := map[string]any{
		"id": "mtdada", "title": "作品", "revision": 7, "remoteContentHash": "stale-browser-hash",
		"nodes": []any{
			map[string]any{"id": "a", "type": "markdown", "title": "参考", "position": map[string]any{"x": 2, "y": 3}, "metadata": map[string]any{"content": content, "assetId": "asset-keep", "storageKey": "resource:res-keep"}},
			map[string]any{"id": "b", "type": "compare", "width": 420, "height": 320},
			map[string]any{"id": "p", "type": "plugin:chart", "metadata": map[string]any{"chartKind": "custom", "payload": map[string]any{"type": "html"}}},
		},
		"connections":  []any{map[string]any{"id": "edge", "fromNodeId": "a", "toNodeId": "b"}},
		"previsScenes": []any{map[string]any{"type": "compare"}},
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}
func TestMtdadaUnifiedNodeMigration(t *testing.T) {
	for _, driver := range []string{"sqlite", "postgres"} {
		t.Run(driver, func(t *testing.T) {
			db := mtdadaNodeMigrationDB(t, driver)
			at := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
			current, history := migrationMtdada(t, "# 最新原文"), migrationMtdada(t, "# 历史原文")
			project := model.MtdadaProject{ID: "mtdada", UserID: "owner", Title: "作品", Revision: 7, PayloadJSON: current, CreatedAt: at, UpdatedAt: at}
			snapshot := model.MtdadaSnapshot{ID: "snap", UserID: "owner", MtdadaID: "mtdada", Revision: 4, PayloadJSON: history, PayloadBytes: len([]byte(history)), NodeCount: 3, ConnectionCount: 1, Reason: "automatic", CreatedAt: at, ContentUpdatedAt: at}
			unrelatedAt := at.Add(123456789 * time.Nanosecond)
			share := model.MtdadaShare{ID: "share", UserID: "owner", ProjectID: "mtdada", TokenHash: "kept-token-hash", TokenCipher: "kept-cipher", Enabled: true, CreatedAt: unrelatedAt, UpdatedAt: unrelatedAt}
			receipt := model.MtdadaMutationReceipt{ID: "receipt", UserID: "owner", MtdadaID: "mtdada", MutationID: "original-request", PayloadDigest: "immutable-digest", ResultJSON: `{"summary":{"id":"mtdada","revision":7},"document":{"nodes":[{"type":"markdown"}]}}`, Revision: 7, CreatedAt: at}
			unchanged := model.MtdadaProject{ID: "unchanged", UserID: "owner", Revision: 3, PayloadJSON: `{"nodes":[{"id":"t","type":"text","metadata":{"content":"same"}}]}`, CreatedAt: at, UpdatedAt: at}
			resource := model.Resource{ID: "res-keep", UserID: "owner", Status: model.ResourceStatusReady}
			ref := model.MtdadaSnapshotResource{SnapshotID: "snap", ResourceID: resource.ID}
			for _, row := range []any{&project, &snapshot, &share, &receipt, &unchanged, &resource, &ref} {
				if err := db.Create(row).Error; err != nil {
					t.Fatal(err)
				}
			}
			loadUnrelated := func() []any {
				rows := []any{&model.MtdadaShare{}, &model.MtdadaMutationReceipt{}, &model.MtdadaProject{}, &model.MtdadaSnapshotResource{}}
				for _, row := range rows {
					var result *gorm.DB
					switch row := row.(type) {
					case *model.MtdadaShare:
						result = db.First(row, "id = ?", "share")
					case *model.MtdadaMutationReceipt:
						result = db.First(row, "id = ?", "receipt")
					case *model.MtdadaProject:
						result = db.First(row, "id = ?", "unchanged")
					case *model.MtdadaSnapshotResource:
						result = db.First(row, "snapshot_id = ?", "snap")
					}
					if result.Error != nil {
						t.Fatalf("load unrelated record %T: %v", row, result.Error)
					}
				}
				return rows
			}
			// Compare database round trips so driver time zones and timestamp precision
			// are consistent, including fields deliberately excluded from JSON.
			unrelatedBefore := loadUnrelated()
			if err := db.Transaction(migrateMtdadaNodeModel); err != nil {
				t.Fatal(err)
			}
			var got model.MtdadaProject
			db.First(&got, "id = ?", "mtdada")
			if got.Revision != 8 || !got.UpdatedAt.After(at) || !got.CreatedAt.Equal(at) {
				t.Fatalf("project metadata = %+v", got)
			}
			var body map[string]any
			json.Unmarshal([]byte(got.PayloadJSON), &body)
			if body["revision"] != nil || body["remoteContentHash"] != nil {
				t.Fatal("stale row projection/hash retained")
			}
			nodes := body["nodes"].([]any)
			if nodes[0].(map[string]any)["type"] != "text" || nodes[1].(map[string]any)["metadata"].(map[string]any)["content"] != "对比参考：\n参考 @[node:a]" {
				t.Fatalf("bad migration: %s", got.PayloadJSON)
			}
			if nodes[2].(map[string]any)["type"] != "plugin:chart" {
				t.Fatal("plugin was modified")
			}
			var saved model.MtdadaSnapshot
			db.First(&saved, "id = ?", "snap")
			if saved.Revision != 4 || saved.PayloadBytes != len([]byte(saved.PayloadJSON)) || !saved.CreatedAt.Equal(at) || !saved.ContentUpdatedAt.Equal(at) || saved.NodeCount != 3 || saved.ConnectionCount != 1 {
				t.Fatalf("history identity changed: %+v", saved)
			}
			for i, loaded := range loadUnrelated() {
				if !reflect.DeepEqual(unrelatedBefore[i], loaded) {
					t.Fatalf("unrelated record changed: %T\nbefore: %+v\nafter: %+v", loaded, unrelatedBefore[i], loaded)
				}
			}
			if err := db.Transaction(migrateMtdadaNodeModel); err != nil {
				t.Fatal(err)
			}
			var repeated model.MtdadaProject
			db.First(&repeated, "id = ?", "mtdada")
			if !reflect.DeepEqual(got, repeated) {
				t.Fatal("second migration changed document or revision")
			}
		})
	}
}

func TestMtdadaUnifiedNodeMigrationRollsBackOnInvalidSnapshot(t *testing.T) {
	for _, stage := range []string{"project", "history"} {
		t.Run(stage, func(t *testing.T) {
			db := mtdadaNodeMigrationDB(t, "sqlite")
			raw := migrationMtdada(t, "original")
			project := model.MtdadaProject{ID: "a", UserID: "owner", Revision: 6, PayloadJSON: raw}
			if err := db.Create(&project).Error; err != nil {
				t.Fatal(err)
			}
			switch stage {
			case "project":
				db.Create(&model.MtdadaProject{ID: "z", UserID: "owner", Revision: 2, PayloadJSON: `{"nodes":[{"type":"html","metadata":{"content":55}}]}`})
			case "history":
				db.Create(&model.MtdadaSnapshot{ID: "bad", MtdadaID: "z", UserID: "owner", Revision: 2, PayloadJSON: `{"nodes":broken}`})
			}
			if err := db.Transaction(migrateMtdadaNodeModel); err == nil {
				t.Fatal("migration silently accepted bad data")
			}
			var got model.MtdadaProject
			db.First(&got, "id = ?", "a")
			if got.PayloadJSON != project.PayloadJSON || got.Revision != project.Revision || !got.UpdatedAt.Equal(project.UpdatedAt) {
				t.Fatal("failed migration partially committed")
			}
		})
	}
}

func TestMtdadaUnifiedNodeMigrationPagesAllDocuments(t *testing.T) {
	db := mtdadaNodeMigrationDB(t, "sqlite")
	for i := 0; i < mtdadaMigrationBatch+3; i++ {
		if err := db.Create(&model.MtdadaProject{ID: fmt.Sprintf("mtdada-%03d", i), UserID: "owner", Revision: 2, PayloadJSON: `{"nodes":[{"id":"n","type":"svg","metadata":{"content":"<svg/>"}}]}`}).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Transaction(migrateMtdadaNodeModel); err != nil {
		t.Fatal(err)
	}
	var rows []model.MtdadaProject
	db.Find(&rows)
	if len(rows) != mtdadaMigrationBatch+3 {
		t.Fatal("lost documents")
	}
	for _, row := range rows {
		if row.Revision != 3 || !strings.Contains(row.PayloadJSON, `"textFormat":"plain"`) {
			t.Fatalf("page skipped %s", row.ID)
		}
	}
}
