package handler

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"mtdada/backend/internal/service"

	"github.com/gin-gonic/gin"
)

func TestInternalWorkspaceAPISurface(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterMtdadaAPI(router.Group("/api"), &service.Service{})

	unavailable := map[string]bool{
		"POST /api/admin/request-protocols": true, "POST /api/admin/request-protocols/check": true, "POST /api/plugins": true, "PUT /api/plugins/:id/activation": true, "GET /api/plugins/status": true,
		"POST /api/agent/quote":                                             true,
		"POST /api/agent/analyze":                                           true,
		"POST /api/agent/recommend":                                         true,
		"POST /api/agent/generate":                                          true,
		"POST /api/agent/generate/stream":                                   true,
		"GET /api/projects":                                                 true,
		"POST /api/dramas/:id/jobs/:jobId/cancel":                           true,
		"POST /api/dramas/:id/episodes/:episodeId/rewrite":                  true,
		"GET /api/teams":                                                    true,
		"GET /api/teams/credit-overview":                                    true,
		"POST /api/teams/:teamId/groups":                                    true,
		"POST /api/team-invitations/:id/accept":                             true,
		"GET /api/teams/:teamId/wallet":                                     true,
		"POST /api/teams/:teamId/asset-publications":                        true,
		"POST /api/teams/:teamId/workspace/tasks/quote":                     true,
		"PATCH /api/teams/:teamId/workspace/mtdada-projects/:id/operations": true,
		"GET /api/teams/:teamId/workspace/assets":                           true,
		"GET /api/skills/presets":                                           true,
		"GET /api/agent/skills/usage":                                       true,
		"GET /api/wallet":                                                   true,
		"GET /api/payments":                                                 true,
		"POST /api/wallet/redeem":                                           true,
		"GET /api/ecommerce":                                                true,
		"POST /api/admin/settings/credits":                                  true,
		"GET /api/bridge":                                                   true,
	}
	wanted := map[string]bool{
		"GET /api/mtdada-projects":                  false,
		"PATCH /api/mtdada-projects/:id/operations": false,
		"GET /api/channels/system":                  false,
		"POST /api/resources":                       false,
		"GET /api/admin/users":                      false,

		"GET /api/openapi.yaml":                                 false,
		"GET /api/auth/settings":                                false,
		"POST /api/auth/login":                                  false,
		"POST /api/auth/register":                               false,
		"GET /api/admin/settings/captcha":                       false,
		"PATCH /api/admin/settings/captcha":                     false,
		"GET /api/admin/settings/database-backup":               false,
		"PATCH /api/admin/settings/database-backup":             false,
		"POST /api/admin/settings/database-backup/test-storage": false,
		"POST /api/admin/database-backups/key":                  false,
		"GET /api/admin/database-backups/key/download":          false,
		"POST /api/admin/database-backups":                      false,
		"GET /api/admin/database-backups":                       false,
		"POST /api/admin/database-backups/:id/cancel":           false,
		"GET /api/admin/database-backups/:id/download":          false,
		"GET /api/workbench/tools":                              false,
		"GET /api/workbench/tasks":                              false,
		"POST /api/workbench/tasks":                             false,

		"POST /api/tasks":                   false,
		"POST /api/tasks/:id/recover-media": false,
		"GET /api/resources":                false,

		"GET /api/admin/request-protocols": false,
	}
	for _, route := range router.Routes() {
		key := route.Method + " " + route.Path
		if unavailable[key] {
			t.Errorf("disabled route %s is registered", key)
		}
		if _, exists := wanted[key]; exists {
			wanted[key] = true
		}
	}
	for route, found := range wanted {
		if !found {
			t.Errorf("route %s is not registered", route)
		}
	}

	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/openapi.yaml", nil))
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), "openapi: 3.0.3") || !strings.Contains(recorder.Body.String(), "url: /api") {
		t.Fatalf("openapi.yaml status=%d body=%s", recorder.Code, recorder.Body.String())
	}

	recorder = httptest.NewRecorder()
	router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/api/skills/presets", nil))
	if recorder.Code != http.StatusNotFound || strings.Contains(recorder.Body.String(), `"presets"`) {
		t.Fatalf("skills presets status=%d body=%s", recorder.Code, recorder.Body.String())
	}
}
