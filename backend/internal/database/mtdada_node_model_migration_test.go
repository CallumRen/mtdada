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
	mtdadadoc "mtdada/backend/internal/mtdada/document"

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
	if err := db.AutoMigrate(&model.MtdadaProject{}, &model.MtdadaSnapshot{}, &model.MtdadaSnapshotResource{}, &model.MtdadaShare{}, &model.CloudAgentMtdadaMutation{}, &model.CreationRun{}, &model.MtdadaMutationReceipt{}, &model.CloudAgentEventRecord{}); err != nil {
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
func migrationHash(t *testing.T, raw string) string {
	t.Helper()
	var doc map[string]any
	if err := json.Unmarshal([]byte(raw), &doc); err != nil {
		t.Fatal(err)
	}
	return mtdadadoc.SnapshotHash(doc)
}

const legacyUndoBeforeJSON = `{"id":"mtdada","revision":7,"createdAt":"2026-10-20T00:00:00Z","updatedAt":"2026-10-20T01:00:00Z","title":"作品","nodes":[{"id":"n","type":"markdown","createdAt":"2026-10-20T00:00:00Z","updatedAt":"2026-10-20T01:00:00Z","metadata":{"content":"before"}}],"connections":[]}`

func TestMtdadaMigrationHistoricalHashContracts(t *testing.T) {
	var doc map[string]any
	if err := json.Unmarshal([]byte(legacyUndoBeforeJSON), &doc); err != nil {
		t.Fatal(err)
	}
	before, _ := json.Marshal(doc)
	got := mtdadaMigrationSnapshotHashes(doc)
	// Fixed historical vectors include both node timestamps and top-level
	// bookkeeping, rather than generating the expected proof with the migrator.
	if got[1] != "553c6893d27c6920fa6e18f1f07e0d9f2583e2fa50c607b1fd4d2190070da5e1" || got[2] != "6550e64d2058d1a258995b4c536b3606fe5d852c943c253d0dc01974daa177fd" {
		t.Fatalf("historical hashes = %v", got)
	}
	if got[0] == got[1] || got[1] == got[2] {
		t.Fatal("fixture did not distinguish historical contracts")
	}
	after, _ := json.Marshal(doc)
	if string(before) != string(after) {
		t.Fatal("hash compatibility mutated its preimage")
	}
}

func TestMtdadaUnifiedNodeMigrationPreservesHistoricalUndoProofs(t *testing.T) {
	for _, driver := range []string{"sqlite", "postgres"} {
		for _, kind := range []string{"markdown", "text"} {
			for _, version := range []int{1, 2} {
				t.Run(fmt.Sprintf("%s/%s/hash-%d", driver, kind, version), func(t *testing.T) {
					db := mtdadaNodeMigrationDB(t, driver)
					before := strings.Replace(legacyUndoBeforeJSON, `"markdown"`, `"`+kind+`"`, 1)
					after := strings.Replace(before, `"before"`, `"after"`, 1)
					var beforeDoc, afterDoc map[string]any
					if err := json.Unmarshal([]byte(before), &beforeDoc); err != nil {
						t.Fatal(err)
					}
					if err := json.Unmarshal([]byte(after), &afterDoc); err != nil {
						t.Fatal(err)
					}
					beforeHash, afterHash := mtdadaMigrationSnapshotHashes(beforeDoc)[version], mtdadaMigrationSnapshotHashes(afterDoc)[version]
					at := time.Date(2026, 10, 20, 22, 37, 29, 0, time.UTC)
					project := model.MtdadaProject{ID: "mtdada", UserID: "owner", Revision: 7, PayloadJSON: after, CreatedAt: at, UpdatedAt: at}
					if err := db.Create(&project).Error; err != nil {
						t.Fatal(err)
					}
					cases := []struct {
						id, status string
						submitted  bool
					}{{"applied", "applied", false}, {"submitted", "applied", true}, {"undone", "undone", false}, {"blocked", "not_undoable", false}, {"unprovable", "applied", false}}
					for _, item := range cases {
						row := model.CloudAgentMtdadaMutation{ID: item.id, UserID: "owner", MtdadaID: "mtdada", RunID: "run", StepID: item.id, Operation: "generate_media_submit", Status: item.status, HasSubmittedTask: item.submitted, BeforeJSON: before, BeforeSnapshotHash: beforeHash, AfterSnapshotHash: afterHash, CreatedAt: at}
						if item.id == "unprovable" {
							row.AfterSnapshotHash = strings.Repeat("f", 64)
						}
						if err := db.Create(&row).Error; err != nil {
							t.Fatal(err)
						}
					}
					if err := db.Transaction(migrateMtdadaNodeModel); err != nil {
						t.Fatal(err)
					}
					var migrated model.MtdadaProject
					if err := db.First(&migrated, "id = ?", project.ID).Error; err != nil {
						t.Fatal(err)
					}
					if kind == "text" && (migrated.PayloadJSON != after || migrated.Revision != 7) {
						t.Fatal("hash-only repair rewrote the live document or revision")
					}
					for _, item := range cases {
						var row model.CloudAgentMtdadaMutation
						if err := db.First(&row, "id = ?", item.id).Error; err != nil {
							t.Fatal(err)
						}
						wantStatus := item.status
						if item.id == "unprovable" {
							wantStatus = "not_undoable"
						} else if row.AfterSnapshotHash != migrationHash(t, migrated.PayloadJSON) {
							t.Fatalf("%s lost its proven historical after hash", item.id)
						}
						if row.BeforeSnapshotHash != migrationHash(t, row.BeforeJSON) || row.Status != wantStatus || row.HasSubmittedTask != item.submitted || !row.CreatedAt.Equal(at) {
							t.Fatalf("%s altered undo authority or failed to rehash: %+v", item.id, row)
						}
						if kind == "text" && row.BeforeJSON != before {
							t.Fatal("hash-only repair changed historical JSON bytes")
						}
						if item.id == "unprovable" && row.AfterSnapshotHash != strings.Repeat("f", 64) {
							t.Fatal("unknown postimage was invented")
						}
					}
					var first, repeated []model.CloudAgentMtdadaMutation
					db.Order("id").Find(&first)
					if err := db.Transaction(migrateMtdadaNodeModel); err != nil {
						t.Fatal(err)
					}
					db.Order("id").Find(&repeated)
					if !reflect.DeepEqual(first, repeated) {
						t.Fatal("second migration changed undo records")
					}
				})
			}
		}
	}
}

func TestMtdadaUnifiedNodeMigrationRejectsBorrowedHistoricalProof(t *testing.T) {
	for _, driver := range []string{"sqlite", "postgres"} {
		for _, kind := range []string{"markdown", "text"} {
			t.Run(driver+"/"+kind, func(t *testing.T) {
				db := mtdadaNodeMigrationDB(t, driver)
				before := strings.Replace(legacyUndoBeforeJSON, `"markdown"`, `"`+kind+`"`, 1)
				after := strings.Replace(before, `"before"`, `"after"`, 1)
				var afterDoc map[string]any
				json.Unmarshal([]byte(after), &afterDoc)
				project := model.MtdadaProject{ID: "mtdada", UserID: "owner", Revision: 7, PayloadJSON: after}
				if err := db.Create(&project).Error; err != nil {
					t.Fatal(err)
				}
				// This hash is known in the same mtdada, but does not prove this
				// row's preimage. An alias lookup alone would incorrectly accept it.
				row := model.CloudAgentMtdadaMutation{ID: "forged", UserID: "owner", MtdadaID: "mtdada", Status: "undone", BeforeJSON: before, BeforeSnapshotHash: mtdadaMigrationSnapshotHashes(afterDoc)[1]}
				if err := db.Create(&row).Error; err != nil {
					t.Fatal(err)
				}
				if err := db.Transaction(migrateMtdadaNodeModel); err == nil {
					t.Fatal("migration accepted another preimage's historical proof")
				}
				var got model.MtdadaProject
				db.First(&got, "id = ?", project.ID)
				if got.PayloadJSON != after || got.Revision != 7 {
					t.Fatal("invalid proof committed part of the migration")
				}
			})
		}
	}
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
			undo := model.CloudAgentMtdadaMutation{ID: "undo", UserID: "owner", MtdadaID: "mtdada", RunID: "run", StepID: "step", Status: "applied", BeforeJSON: history, BeforeSnapshotHash: migrationHash(t, history), AfterSnapshotHash: migrationHash(t, current), CreatedAt: at}
			unknownAfter := undo
			unknownAfter.ID = "unprovable"
			unknownAfter.AfterSnapshotHash = strings.Repeat("f", 64)
			baseline := model.CreationRun{ID: "creation", UserID: "owner", ClientKey: "key", CreateHash: "immutable-request", ApprovedProposalHash: "immutable-approval", ApprovedOperationsJSON: `[{"type":"update_node","patch":{"type":"markdown"}}]`, ApprovedMtdadaJSON: history, Revision: 8, CreatedAt: at, UpdatedAt: at}
			receipt := model.MtdadaMutationReceipt{ID: "receipt", UserID: "owner", MtdadaID: "mtdada", MutationID: "original-request", PayloadDigest: "immutable-digest", ResultJSON: `{"summary":{"id":"mtdada","revision":7},"document":{"nodes":[{"type":"markdown"}]}}`, Revision: 7, CreatedAt: at}
			event := model.CloudAgentEventRecord{RunID: "run", UserID: "owner", Sequence: 1, EventJSON: `{"payload":{"node":{"type":"chart"}}}`, CreatedAt: at}
			unchanged := model.MtdadaProject{ID: "unchanged", UserID: "owner", Revision: 3, PayloadJSON: `{"nodes":[{"id":"t","type":"text","metadata":{"content":"same"}}]}`, CreatedAt: at, UpdatedAt: at}
			resource := model.Resource{ID: "res-keep", UserID: "owner", Status: model.ResourceStatusReady}
			ref := model.MtdadaSnapshotResource{SnapshotID: "snap", ResourceID: resource.ID}
			for _, row := range []any{&project, &snapshot, &share, &undo, &unknownAfter, &baseline, &receipt, &event, &unchanged, &resource, &ref} {
				if err := db.Create(row).Error; err != nil {
					t.Fatal(err)
				}
			}
			loadUnrelated := func() []any {
				rows := []any{&model.MtdadaShare{}, &model.MtdadaMutationReceipt{}, &model.CloudAgentEventRecord{}, &model.MtdadaProject{}, &model.MtdadaSnapshotResource{}}
				for _, row := range rows {
					var result *gorm.DB
					switch row := row.(type) {
					case *model.MtdadaShare:
						result = db.First(row, "id = ?", "share")
					case *model.MtdadaMutationReceipt:
						result = db.First(row, "id = ?", "receipt")
					case *model.CloudAgentEventRecord:
						result = db.First(row, "run_id = ? AND sequence = ?", "run", 1)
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
			var savedUndo model.CloudAgentMtdadaMutation
			db.First(&savedUndo, "id = ?", "undo")
			if savedUndo.Status != "applied" || savedUndo.BeforeSnapshotHash != migrationHash(t, savedUndo.BeforeJSON) || savedUndo.AfterSnapshotHash != migrationHash(t, got.PayloadJSON) {
				t.Fatalf("undo proof invalid: %+v", savedUndo)
			}
			var blocked model.CloudAgentMtdadaMutation
			db.First(&blocked, "id = ?", "unprovable")
			if blocked.Status != "not_undoable" || blocked.BeforeJSON == "" || blocked.AfterSnapshotHash != unknownAfter.AfterSnapshotHash {
				t.Fatal("unprovable undo fabricated or snapshot lost")
			}
			var savedCreation model.CreationRun
			db.First(&savedCreation, "id = ?", "creation")
			if savedCreation.Revision != 9 || savedCreation.CreateHash != baseline.CreateHash || savedCreation.ApprovedProposalHash != baseline.ApprovedProposalHash || savedCreation.ApprovedOperationsJSON != baseline.ApprovedOperationsJSON {
				t.Fatal("approval/request authority rewritten")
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
	for _, stage := range []string{"project", "history", "undo-hash", "approval"} {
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
			case "undo-hash":
				db.Create(&model.CloudAgentMtdadaMutation{ID: "bad", UserID: "owner", MtdadaID: "z", BeforeJSON: raw, BeforeSnapshotHash: "wrong", Status: "applied"})
			case "approval":
				db.Create(&model.CreationRun{ID: "bad", UserID: "owner", ClientKey: "bad", ApprovedMtdadaJSON: `{"nodes":[{"type":"chart","metadata":[]}]}`})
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
