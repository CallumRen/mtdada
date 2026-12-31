package handler

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mtdada/backend/internal/database"
	"mtdada/backend/internal/repository"
	"mtdada/backend/internal/service"

	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newWorkspaceTestRouter(t *testing.T) (*gin.Engine, *service.Service, *gorm.DB, string) {
	t.Helper()
	gin.SetMode(gin.TestMode)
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
	if err := database.MigrateSchema(db); err != nil {
		t.Fatal(err)
	}
	dataDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dataDir, ".settings-key"), []byte("0123456789abcdef0123456789abcdef"), 0o600); err != nil {
		t.Fatal(err)
	}
	svc := service.New(repository.New(db), dataDir)
	ConfigureRuntime(svc)
	t.Cleanup(func() { ConfigureRuntime(nil); svc.Close() })
	router := gin.New()
	api := router.Group("/api")
	RegisterFeatureAvailabilityRoutes(api, svc)
	return router, svc, db, dataDir
}

func TestWorkspaceStaticAndSPARoutes(t *testing.T) {
	r, svc, _, _ := newWorkspaceTestRouter(t)
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "assets"), 0755); err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{"index.html": "<html><head></head><body>workspace</body></html>", "assets/ui.js": "window.loaded=true", "logo.svg": "<svg/>", "favicon.ico": "icon", ".secret": "hidden"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte(body), 0644); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("MTDADA_WEB_INDEX_PATH", filepath.Join(root, "index.html"))
	RegisterSiteIndexRoutes(r, svc)
	r.NoRoute(WorkspaceHandler(svc))
	for _, resource := range []string{"/logo.svg", "/logo.svg?v=unicorn", "/favicon.ico"} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", resource, nil))
		if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "no-cache") {
			t.Errorf("%s must be revalidated, got %d %q", resource, w.Code, w.Header().Get("Cache-Control"))
		}
	}
	for _, tc := range []struct {
		method, path string
		code         int
		content      string
	}{
		{"GET", "/logo.svg?v=unicorn", 200, "image/svg+xml"}, {"HEAD", "/logo.svg", 200, "image/svg+xml"},
		{"GET", "/", 200, "text/html"}, {"GET", "/assets", 200, "text/html"},
		{"GET", "/mtdada/one", 200, "text/html"}, {"GET", "/admin/channels", 200, "text/html"},
		{"GET", "/toolbox/video", 200, "text/html"}, {"GET", "/assets/ui.js", 200, "javascript"},
		{"HEAD", "/assets/ui.js", 200, "javascript"}, {"GET", "/assets/bad.js", 404, ""},
		{"POST", "/mtdada/one", 404, ""}, {"GET", "/api/unknown", 404, "application/json"},
		{"GET", "/.secret", 404, ""}, {"GET", "/../.secret", 404, ""},
	} {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(tc.method, tc.path, nil))
		if w.Code != tc.code || !strings.Contains(w.Header().Get("Content-Type"), tc.content) || (tc.method == "HEAD" && w.Body.Len() != 0) {
			t.Errorf("%s %s returned %d %s", tc.method, tc.path, w.Code, w.Header().Get("Content-Type"))
		}
	}
}
