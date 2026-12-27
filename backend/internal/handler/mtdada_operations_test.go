package handler

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"mtdada/backend/internal/auth"
	"mtdada/backend/internal/database"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"
	"mtdada/backend/internal/service"
)

func newMtdadaOperationsHTTPTest(t *testing.T) (*gin.Engine, *gorm.DB) {
	t.Helper()
	t.Setenv("REDIS_URL", "")
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := database.MigrateSchema(db); err != nil {
		t.Fatal(err)
	}
	for _, row := range []any{
		&model.User{ID: "user", Username: "mtdada-operations", Role: model.UserRoleUser, Status: model.UserStatusActive},
		&model.AuthSession{ID: "session", UserID: "user", TokenHash: auth.HashToken("test-token"), ExpiresAt: time.Now().Add(time.Hour)},
	} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	svc := service.New(repository.New(db), t.TempDir())
	t.Cleanup(func() { _ = svc.Close() })
	previousRuntime := runtimeService
	runtimeService = svc
	t.Cleanup(func() { runtimeService = previousRuntime })
	router := gin.New()
	router.Use(RequestCorrelationMiddleware())
	RegisterMtdadaAPI(router.Group("/api"), svc)
	return router, db
}

func TestMtdadaOperationsHTTPCreateRenameAndReload(t *testing.T) {
	router, db := newMtdadaOperationsHTTPTest(t)
	request := func(t *testing.T, method, path, body string) []byte {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(&http.Cookie{Name: service.SessionCookieName, Value: "session.test-token"})
		out := httptest.NewRecorder()
		router.ServeHTTP(out, req)
		if out.Code != http.StatusOK {
			t.Fatalf("%s %s: status %d: %s", method, path, out.Code, out.Body.String())
		}
		return out.Body.Bytes()
	}
	for index, patch := range []string{
		`{"title":"新画布"}`,
		`{"title":"新画布","projectId":""}`,
		`{"title":"新画布","projectId":null}`,
		`{"title":"新画布","chatSessions":[],"activeChatId":null,"backgroundMode":"dots","showImageInfo":false,"previsScenes":[],"timeline":null}`,
		`{"title":"新画布","projectId":null,"chatSessions":[],"activeChatId":null,"starterMode":null,"appearance":null,"backgroundMode":"dots","showImageInfo":false,"previsScenes":[],"timeline":null}`,
	} {
		t.Run(fmt.Sprintf("patch-%d", index), func(t *testing.T) {
			id := fmt.Sprintf("mtdada-%d", index)
			body := fmt.Sprintf(`{"mutationId":"create-%s","operations":[{"type":"create_mtdada","id":%q,"patch":%s}]}`, id, id, patch)
			request(t, http.MethodPatch, "/api/mtdada-projects/"+id+"/operations", body)
			request(t, http.MethodPatch, "/api/mtdada-projects/"+id+"/operations", body)
			var stored model.MtdadaProject
			if err := db.First(&stored, "id = ?", id).Error; err != nil {
				t.Fatal(err)
			}
			if stored.Title != "新画布" || stored.Revision != 1 {
				t.Fatalf("created mtdada lost metadata: %+v", stored)
			}
			request(t, http.MethodPatch, "/api/mtdada-projects/"+id+"/operations", fmt.Sprintf(`{"mutationId":"rename-%s","operations":[{"type":"set_field","field":"title","value":"改名后","beforeValue":"新画布"}]}`, id))
			var reloaded struct {
				Data struct {
					Project struct {
						Title    string `json:"title"`
						Revision int64  `json:"revision"`
					} `json:"project"`
				} `json:"data"`
			}
			if err := json.Unmarshal(request(t, http.MethodGet, "/api/mtdada-projects/"+id, ""), &reloaded); err != nil {
				t.Fatal(err)
			}
			if reloaded.Data.Project.Title != "改名后" || reloaded.Data.Project.Revision != 2 {
				t.Fatalf("reloaded mtdada lost title: %+v", reloaded.Data.Project)
			}
			for _, path := range []string{"/api/mtdada-projects", "/api/mtdada-projects?page=1&pageSize=40"} {
				var listed struct {
					Data struct {
						Projects []service.UserDataSummary `json:"projects"`
					} `json:"data"`
				}
				if err := json.Unmarshal(request(t, http.MethodGet, path, ""), &listed); err != nil {
					t.Fatal(err)
				}
				found := false
				for _, project := range listed.Data.Projects {
					if project.ID == id {
						found = project.Title == "改名后"
					}
				}
				if !found {
					t.Fatalf("%s lost renamed mtdada: %+v", path, listed.Data.Projects)
				}
			}
			request(t, http.MethodGet, "/api/mtdada-projects/"+id+"/sync-status", "")
			resp := httptest.NewRecorder()
			router.ServeHTTP(resp, httptest.NewRequest(http.MethodGet, "/api/agent/profile?mtdadaId="+id, nil))
			if resp.Code != http.StatusNotFound {
				t.Fatalf("unexpected agent route status %d", resp.Code)
			}
			resp = httptest.NewRecorder()
			router.ServeHTTP(resp, httptest.NewRequest(http.MethodGet, "/api/agent/conversations?mtdadaId="+id, nil))
			if resp.Code != http.StatusNotFound {
				t.Fatalf("unexpected agent route status %d", resp.Code)
			}
		})
	}
}

func TestMtdadaOperationsHTTPLargeDocument(t *testing.T) {
	router, db := newMtdadaOperationsHTTPTest(t)
	content := strings.Repeat("x", 9<<20)
	body := `{"mutationId":"large","operations":[{"type":"create_mtdada","id":"large","patch":{"title":"大画布"}},{"type":"create_node","node":{"id":"script","type":"text","metadata":{"content":"` + content + `"}}}]}`
	req := httptest.NewRequest(http.MethodPatch, "/api/mtdada-projects/large/operations", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.AddCookie(&http.Cookie{Name: service.SessionCookieName, Value: "session.test-token"})
	out := httptest.NewRecorder()
	router.ServeHTTP(out, req)
	if out.Code != http.StatusOK {
		t.Fatalf("large mtdada rejected: %d %s", out.Code, out.Body.String())
	}
	var stored model.MtdadaProject
	if err := db.First(&stored, "id = ?", "large").Error; err != nil || !strings.Contains(stored.PayloadJSON, content) {
		t.Fatalf("large node content not persisted: %v", err)
	}
}

func TestMtdadaOperationsHTTPFailureDiagnostics(t *testing.T) {
	router, db := newMtdadaOperationsHTTPTest(t)
	var logs bytes.Buffer
	previousLogger := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previousLogger) })
	for _, test := range []struct {
		name  string
		body  string
		stage string
		field string
		want  string
	}{
		{"incomplete JSON", `{"mutationId":"rejected","operations":[`, "decode_request", "", "JSON 请求不完整"},
		{"invalid JSON", `{"mutationId":"private-sentinel","operations":]}`, "decode_request", "", "JSON 语法错误"},
		{"invalid patch type", `{"mutationId":"rejected","operations":[{"type":"create_mtdada","patch":"private-sentinel"}]}`, "decode_request", "operations.patch", "JSON 字段类型不匹配"},
		{"unknown create field", `{"mutationId":"rejected","editProofs":[{"nodeId":"node","sessionId":"window","token":"private-sentinel"}],"operations":[{"type":"create_mtdada","patch":{"title":"private-sentinel","unknownField":true}}]}`, "apply_operations", "", "unknownField"},
		{"invalid projectId type", `{"mutationId":"rejected","operations":[{"type":"create_mtdada","patch":{"title":"private-sentinel","projectId":{"apiKey":"private-sentinel"}}}]}`, "apply_operations", "projectId", "JSON 字段类型不匹配"},
	} {
		t.Run(test.name, func(t *testing.T) {
			logs.Reset()
			req := httptest.NewRequest(http.MethodPatch, "/api/mtdada-projects/rejected/operations", strings.NewReader(test.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer private-sentinel")
			req.AddCookie(&http.Cookie{Name: service.SessionCookieName, Value: "session.test-token"})
			out := httptest.NewRecorder()
			router.ServeHTTP(out, req)
			if out.Code != http.StatusBadRequest {
				t.Fatalf("status %d: %s", out.Code, out.Body.String())
			}
			var entry struct {
				Message   string `json:"msg"`
				Stage     string `json:"stage"`
				MtdadaID  string `json:"mtdada_id"`
				RequestID string `json:"request_id"`
				Status    int    `json:"status"`
				Error     string `json:"error"`
				Field     string `json:"field"`
			}
			if err := json.Unmarshal(bytes.TrimSpace(logs.Bytes()), &entry); err != nil {
				t.Fatalf("missing structured rejection log: %v: %s", err, logs.String())
			}
			if entry.Message != "mtdada operations rejected" || entry.Stage != test.stage || entry.MtdadaID != "rejected" || entry.Status != http.StatusBadRequest || entry.Field != test.field || !strings.Contains(entry.Error, test.want) {
				t.Fatalf("incomplete rejection diagnostics: %+v", entry)
			}
			if entry.RequestID == "" || entry.RequestID != out.Header().Get("X-Request-ID") {
				t.Fatalf("rejection log lost request correlation: %+v", entry)
			}
			if strings.Contains(logs.String(), "private-sentinel") || strings.Contains(logs.String(), "test-token") || strings.Contains(out.Body.String(), "private-sentinel") {
				t.Fatalf("request data leaked: logs=%s response=%s", logs.String(), out.Body.String())
			}
			for _, row := range []any{&model.MtdadaProject{}, &model.MtdadaMutationReceipt{}} {
				var count int64
				if err := db.Model(row).Count(&count).Error; err != nil || count != 0 {
					t.Fatalf("rejected request persisted %T: count=%d err=%v", row, count, err)
				}
			}
		})
	}
}
