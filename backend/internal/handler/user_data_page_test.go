package handler

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/service"

	"github.com/gin-gonic/gin"
)

func TestUserDataIncrementalRoutesAreRegistered(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterUserDataRoutes(router.Group("/api"), &service.Service{})
	wanted := map[string]bool{
		"GET /api/mtdada-projects":      false,
		"GET /api/mtdada-projects/:id":  false,
		"POST /api/assets/batch":        false,
		"POST /api/assets/batch-delete": false,
	}
	for _, route := range router.Routes() {
		key := route.Method + " " + route.Path
		if _, exists := wanted[key]; exists {
			wanted[key] = true
		}
	}
	for route, found := range wanted {
		if !found {
			t.Errorf("missing route: %s", route)
		}
	}
}

func TestMtdadaProjectResponseETagChangesWithRevisionMetadata(t *testing.T) {
	project := &model.MtdadaProject{Revision: 7, UpdatedAt: time.Date(2026, 9, 28, 12, 0, 0, 123000000, time.UTC)}
	first := mtdadaProjectResponseETag(project)
	if first != `W/"mtdada-7"` {
		t.Fatalf("unexpected mtdada ETag: %s", first)
	}
	if !ifNoneMatch(`"mtdada-7"`, first) || !ifNoneMatch(first, first) {
		t.Fatal("strong and weak validators should match for conditional GET")
	}
	project.Revision++
	if first == mtdadaProjectResponseETag(project) {
		t.Fatal("revision change must invalidate the mtdada ETag")
	}
}

func TestAcceptsGzipHonorsQualityAndWildcard(t *testing.T) {
	for _, test := range []struct {
		header string
		want   bool
	}{
		{header: "gzip, br", want: true},
		{header: "gzip;q=0, *;q=1", want: false},
		{header: "br, *;q=0.5", want: true},
		{header: "br, gzip;q=0.2", want: true},
		{header: "br, gzip;q=0", want: false},
	} {
		if got := acceptsGzip(test.header); got != test.want {
			t.Errorf("acceptsGzip(%q) = %v, want %v", test.header, got, test.want)
		}
	}
}

func TestOkMtdadaProjectCompressesLargeResponses(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(recorder)
	ctx.Request = httptest.NewRequest("GET", "/api/mtdada-projects/mtdada", nil)
	ctx.Request.Header.Set("Accept-Encoding", "gzip")
	project := json.RawMessage(`{"nodes":["` + strings.Repeat("x", 2048) + `"]}`)

	okMtdadaProject(ctx, project)

	if got := recorder.Header().Get("Content-Encoding"); got != "gzip" {
		t.Fatalf("Content-Encoding = %q, want gzip", got)
	}
	reader, err := gzip.NewReader(bytes.NewReader(recorder.Body.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(reader)
	if err != nil {
		t.Fatal(err)
	}
	if err := reader.Close(); err != nil {
		t.Fatal(err)
	}
	if !json.Valid(body) {
		t.Fatalf("decompressed response is not valid JSON: %s", body)
	}
}
