package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"mtdada/backend/internal/mediaparse"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/platform"
)

func TestMediaParseAdmissionAndSettings(t *testing.T) {
	t.Setenv("MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	t.Setenv("REDIS_URL", "")
	base, db := newAppTestService(t)
	if err := db.Create(&model.User{ID: "user", Username: "user", Role: model.UserRoleUser, Status: model.UserStatusActive}).Error; err != nil {
		t.Fatal(err)
	}
	coord, err := platform.NewCoordinator(base.repo.Dialect())
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{repo: base.repo, dataDir: channelTestDataDir(t), coordinator: coord}
	admin := &model.User{ID: "test-admin", Role: model.UserRoleAdmin}
	if _, err := s.AdminMediaParse(&model.User{}); err == nil {
		t.Fatal("non admin")
	}
	pub, err := s.PublicMediaParse()
	if err != nil || pub.Enabled {
		t.Fatal(err)
	}
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/health" {
			if r.Method != http.MethodGet || r.Header.Get("Authorization") != "" {
				t.Error("health check must not send credentials")
			}
			fmt.Fprint(w, `{"status":"ok"}`)
			return
		}
		calls.Add(1)
		var req map[string]string
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
		}
		if len(req) != 1 || r.URL.Path != "/api/v1/parse" || r.Header.Get("Authorization") != "Bearer test-secret" || r.Method != "POST" {
			t.Error("bad credentials or method")
		}
		switch req["url"] {
		case "https://v.douyin.com/good":
			fmt.Fprint(w, `{"retcode":200,"succ":true,"data":{"platform":"抖音","image_list":["https://cdn.example.org/pic.jpg"]}}`)
		case "https://v.douyin.com/preview":
			fmt.Fprint(w, `{"retcode":200,"succ":true,"data":{"platform":"抖音","audio_url":"https://cdn.example.org/audio","is_preview":true}}`)
		default:
			fmt.Fprint(w, `{"retcode":400,"succ":false,"retdesc":"test-secret","error_code":"MEDIA_DELETED_OR_PRIVATE"}`)
		}
	}))
	defer server.Close()
	ctx := context.Background()
	cfg, err := s.mediaParseSettings()
	if err != nil {
		t.Fatal(err)
	}
	cfg.Enabled = true
	cfg.Endpoint = server.URL
	cfg.PerMinute = 100
	cfg.QPS = 100
	change := MediaParseSettingsRequest{Settings: cfg.MediaParseSettings, APIKey: "test-secret"}
	if err = s.SaveMediaParse(admin, change); err != nil {
		t.Fatal(err)
	}
	if err = s.TestMediaParse(ctx, admin, server.URL); err != nil {
		t.Fatal(err)
	}
	changedHost := MediaParseSettingsRequest{Settings: cfg.MediaParseSettings}
	changedHost.Settings.Endpoint = server.URL + "/other"
	if err = s.SaveMediaParse(admin, changedHost); err == nil {
		t.Fatal("changing the API endpoint must not carry the stored key")
	}
	row, err := s.repo.SystemSettingOptional(mediaParseKey)
	if err != nil || strings.Contains(row.ValueJSON, "test-secret") {
		t.Fatal("cleartext key")
	}
	pub, err = s.PublicMediaParse()
	if err != nil || !pub.Enabled || len(pub.Platforms) != len(mediaparse.Catalog) {
		t.Fatalf("public settings: %v, platforms=%d", err, len(pub.Platforms))
	}
	change.APIKey = ""
	if err = s.SaveMediaParse(admin, change); err != nil {
		t.Fatal(err)
	}
	submit := func(name, key string) error {
		_, e := s.ParseMedia(ctx, "user", MediaParseRequest{Text: "分享 https://v.douyin.com/" + name, Submission: key})
		return e
	}
	key := newID()
	if e := submit("good", key); e != nil {
		t.Fatal(e)
	}
	if submit("good", key) == nil || calls.Load() != 1 {
		t.Fatal("duplicate request reached the upstream")
	}
	if e := submit("good", newID()); e != nil {
		t.Fatal(e)
	}
	if e := submit("bad", newID()); e == nil || strings.Contains(e.Error(), "test-secret") {
		t.Fatal(e)
	}
	if e := submit("preview", newID()); e != nil {
		t.Fatal(e)
	}
	logs, err := s.AdminMediaParseHistory(admin, 1, "user", "抖音", "")
	if err != nil || logs.Total != 4 || logs.Succeeded != 3 || calls.Load() != 4 {
		t.Fatal(logs, err, calls.Load())
	}
	var douyin *ParsePlatformRule
	for i := range change.Settings.Rules {
		if change.Settings.Rules[i].ID == "douyin" {
			douyin = &change.Settings.Rules[i]
			break
		}
	}
	if douyin == nil {
		t.Fatal("missing douyin rule")
	}
	douyin.State = "maintenance"
	if err = s.SaveMediaParse(admin, change); err != nil {
		t.Fatal(err)
	}
	if submit("good", newID()) == nil || calls.Load() != 4 {
		t.Fatal("maintenance")
	}
	douyin.State = "enabled"
	change.Settings.PerDay = 4
	if err = s.SaveMediaParse(admin, change); err != nil {
		t.Fatal(err)
	}
	if e := submit("good", newID()); e == nil || calls.Load() != 4 {
		t.Fatalf("daily cap: %v, calls=%d", e, calls.Load())
	}
	pending := model.MediaParseLog{ID: newID(), UserID: "user", RequestKey: newID(), Status: "pending", CreatedAt: time.Now().Add(-10 * time.Minute)}
	if err = s.repo.BeginMediaParse(&pending, 1, 100); err != nil {
		t.Fatal(err)
	}
	if err = s.repo.RecoverMediaParses(time.Now().Add(-5 * time.Minute)); err != nil {
		t.Fatal(err)
	}
	var recovered model.MediaParseLog
	if err := db.First(&recovered, "id = ?", pending.ID).Error; err != nil || recovered.Status != "failed" || recovered.Failure == "" || recovered.ElapsedMs <= 0 {
		t.Fatalf("interrupted parse: %+v, %v", recovered, err)
	}
}

func TestMediaParseUpstreamFailure(t *testing.T) {
	t.Setenv("MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	var redirected atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/redirect/api/v1/parse":
			http.Redirect(w, r, "/other", http.StatusTemporaryRedirect)
		case "/other":
			redirected.Store(true)
		case "/large/api/v1/parse":
			fmt.Fprint(w, strings.Repeat(" ", 4<<20))
		case "/error/api/v1/parse":
			w.WriteHeader(http.StatusBadGateway)
		}
		fmt.Fprint(w, `{"retcode":200,"succ":true,"data":{"platform":"抖音","video_url":"https://cdn.example.org/video"}}`)
	}))
	defer server.Close()
	for _, path := range []string{"/redirect", "/large", "/error"} {
		cfg := MediaParseSettings{Endpoint: server.URL + path, Timeout: 5}
		if _, err := fetchParsedMedia(context.Background(), cfg, mediaparse.Platform{Name: "抖音"}, "https://v.douyin.com/example", ""); err == nil {
			t.Fatalf("%s unexpectedly succeeded", path)
		}
	}
	if redirected.Load() {
		t.Fatal("unexpected redirect")
	}
}
