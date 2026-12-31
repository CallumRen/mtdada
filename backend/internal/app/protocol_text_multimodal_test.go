package app

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"sync"
	"testing"

	"mtdada/backend/internal/database"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/platform"
)

func TestProtocolTextMultimodalTaskRouting(t *testing.T) {
	t.Setenv("AI_MODE", "live")
	t.Setenv("TEXT_API_KEY", "")
	t.Setenv("MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	svc, db, channel, channelModel := textVisionFixtureWithDB(t, 1)
	if err := db.AutoMigrate(database.Models()...); err != nil {
		t.Fatal(err)
	}
	svc.dataDir = t.TempDir()
	svc.coordinator = platform.NewCoordinatorWithRedis(nil, "protocol-text-multimodal")
	svc.platform = platform.New(svc.repo, svc.coordinator, platformHost{svc: svc})
	center, err := newPluginRuntime(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	svc.pluginRuntime = center
	userID := testGroupUserID(svc)
	picture := mediaTestPNG(t)
	if err := os.MkdirAll(filepath.Join(svc.dataDir, "resources"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(svc.dataDir, "resources", "reference.png"), picture, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.Resource{ID: "text-image", UserID: userID, Kind: "image", Status: model.ResourceStatusReady, MimeType: "image/png", Provider: "local", ObjectKey: "reference.png", Size: int64(len(picture))}).Error; err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var bodies []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/v1/chat/completions" {
			t.Errorf("unexpected upstream request: %s %s", r.Method, r.URL.Path)
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		mu.Lock()
		bodies = append(bodies, body)
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"recognized"}}]}`))
	}))
	defer server.Close()
	if err := db.Model(&channel).Updates(map[string]any{"base_url": server.URL, "api_key": "fixture-key", "api_format": "openai"}).Error; err != nil {
		t.Fatal(err)
	}
	profile, err := normalizedChannelModelCapability(&channelModel, center.registrySnapshot())
	if err != nil {
		t.Fatal(err)
	}
	spec, err := CapabilitySpecFromModelCapabilityConfig(profile, "text")
	if err != nil {
		t.Fatal(err)
	}
	specJSON, err := json.Marshal(spec)
	if err != nil {
		t.Fatal(err)
	}
	logical := model.LogicalModel{ID: "logical-vision", Code: "logical-vision", Name: "Vision", Capability: "text", Enabled: true, ActiveRevisionID: "vision-revision", PricePolicy: "channel", BillingMode: "fixed_request"}
	revision := model.LogicalModelRevision{ID: logical.ActiveRevisionID, LogicalModelID: logical.ID, Version: 1, CapabilitySpecJSON: string(specJSON), DefaultOptionsJSON: `{}`}
	route := model.LogicalModelRoute{ID: "vision-route", LogicalModelRevisionID: revision.ID, ChannelModelID: channelModel.ID, Enabled: true, Weight: 1}
	for _, row := range []any{&logical, &revision, &route} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	const prompt = "Describe the product image."
	for _, tc := range []struct {
		name     string
		frontend bool
	}{
		{name: "frontend_models_on_logical", frontend: true},
		{name: "frontend_models_off_direct", frontend: false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			features := defaultFeatureAvailability()
			features.FrontendModelsEnabled = tc.frontend
			saveAdmissionFeatures(t, svc, features)
			config := map[string]any{}
			logicalID := logical.ID
			if !tc.frontend {
				logicalID = ""
				config["channelId"], config["model"] = channel.ID, channelModel.ModelKey
			}
			input := map[string]any{"mode": "text", "prompt": prompt, "config": config, "textOptions": map[string]any{"stream": false}, "referenceImages": []any{map[string]any{"storageKey": "resource:text-image", "mimeType": "image/png"}}}
			task, err := svc.CreateTask(userID, CreateTaskRequest{Type: "mtdada_text", Prompt: prompt, LogicalModelID: logicalID, Input: input})
			if err != nil {
				t.Fatalf("task admission: %v", err)
			}
			if task.LogicalModelID != logicalID {
				t.Fatalf("logical model = %q, want %q", task.LogicalModelID, logicalID)
			}
			stored, err := svc.repo.TaskForUser(userID, task.ID)
			if err != nil {
				t.Fatal(err)
			}
			result, _, err := svc.processTask(context.Background(), *stored)
			if err != nil || result["text"] != "recognized" {
				t.Fatalf("actual task provider result = %#v, err = %v", result, err)
			}
		})
	}
	profile.Text.References.MaxImages = 0
	if err := db.Model(&channelModel).Update("capability_config_json", mustEncodeModelCapabilityConfig(t, profile)).Error; err != nil {
		t.Fatal(err)
	}
	rejectedSpec, err := CapabilitySpecFromModelCapabilityConfig(profile, "text")
	if err != nil {
		t.Fatal(err)
	}
	rejectedSpecJSON, err := json.Marshal(rejectedSpec)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&revision).Update("capability_spec_json", string(rejectedSpecJSON)).Error; err != nil {
		t.Fatal(err)
	}
	svc.routeCatalog = nil
	for _, frontend := range []bool{true, false} {
		features := defaultFeatureAvailability()
		features.FrontendModelsEnabled = frontend
		saveAdmissionFeatures(t, svc, features)
		config, logicalID := map[string]any{}, logical.ID
		if !frontend {
			logicalID = ""
			config["channelId"], config["model"] = channel.ID, channelModel.ModelKey
		}
		input := map[string]any{"mode": "text", "prompt": prompt, "config": config, "referenceImages": []any{map[string]any{"storageKey": "resource:text-image", "mimeType": "image/png"}}}
		if _, err := svc.CreateTask(userID, CreateTaskRequest{Type: "mtdada_text", Prompt: prompt, LogicalModelID: logicalID, Input: input}); err == nil {
			t.Fatalf("non-vision model accepted image input with frontend models=%v", frontend)
		}
	}
	var tasks int64
	if err := db.Model(&model.Task{}).Count(&tasks).Error; err != nil {
		t.Fatal(err)
	}
	if tasks != 2 {
		t.Fatalf("created %d tasks, want two successful tasks only", tasks)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(bodies) != 2 {
		t.Fatalf("upstream calls = %d, want exactly one per mode", len(bodies))
	}
	for _, body := range bodies {
		assertProtocolTextMultimodalContents(t, body, prompt, base64.StdEncoding.EncodeToString(picture))
	}
	if !reflect.DeepEqual(bodies[0], bodies[1]) {
		t.Fatalf("same channel and input produced different requests: logical=%#v direct=%#v", bodies[0], bodies[1])
	}
}

func assertProtocolTextMultimodalContents(t *testing.T, body map[string]any, prompt, imageBase64 string) {
	t.Helper()
	want := []any{map[string]any{"role": "user", "content": []any{
		map[string]any{"type": "text", "text": prompt},
		map[string]any{"type": "image_url", "image_url": map[string]any{"url": "data:image/png;base64," + imageBase64}},
	}}}
	if !reflect.DeepEqual(body["messages"], want) {
		t.Fatalf("got %#v, want %#v", body["messages"], want)
	}
}

func saveAdmissionFeatures(t *testing.T, s *Service, value FeatureAvailability) {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.repo.SaveSystemSetting(&model.SystemSetting{Key: featureAvailabilitySettingKey, ValueJSON: string(encoded)}); err != nil {
		t.Fatal(err)
	}
}
