package app

import (
	"encoding/json"
	"strings"
	"testing"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/protocol"
	"mtdada/backend/internal/repository"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestOfficialPluginAvailabilityAndSMSProviders(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+newID()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.PluginPlatformState{}, &model.AdminAuditEvent{}); err != nil {
		t.Fatal(err)
	}
	center, err := newPluginRuntime(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	svc := &Service{repo: repository.New(db), pluginRuntime: center}
	user := &model.User{ID: "user-1", Role: model.UserRoleUser}
	admin := &model.User{ID: "admin-1", Role: model.UserRoleAdmin}

	states, err := svc.AdminPluginStates(admin)
	if err != nil || len(states) != len(svc.Plugins()) || len(states) == 0 {
		t.Fatalf("plugin states: %d, %v", len(states), err)
	}
	for id := range states {
		if protocolUpstreamKind(id, PluginOriginOfficial) != upstreamOfficial {
			t.Fatalf("unexpected provider %q", id)
		}
	}
	const id = "openai-images"
	if _, err := svc.SetPluginPlatformAvailability(user, id, false); err == nil {
		t.Fatal("non-admin toggled a plugin")
	}
	if state, err := svc.SetPluginPlatformAvailability(admin, id, false); err != nil || state.EffectiveEnabled {
		t.Fatalf("disable: %+v %v", state, err)
	}
	if state, err := svc.SetPluginPlatformAvailability(admin, id, true); err != nil || !state.EffectiveEnabled {
		t.Fatalf("enable: %+v %v", state, err)
	}
	if _, err := svc.SetPluginPlatformAvailability(admin, "official-sms-aliyun", true); err == nil {
		t.Fatal("SMS exposed as a model plugin")
	}
	if err := svc.SetSMSProviderEnabled(user, "aliyun", true); err == nil {
		t.Fatal("non-admin enabled SMS")
	}
	if err := svc.SetSMSProviderEnabled(admin, "unknown", true); err == nil {
		t.Fatal("unknown SMS provider")
	}
	for _, enabled := range []bool{false, true, false} {
		if err := svc.SetSMSProviderEnabled(admin, "aliyun", enabled); err != nil {
			t.Fatal(err)
		}
		providers, err := svc.AdminSMSProviders(admin)
		if err != nil || len(providers) != 2 || providers["aliyun"] != enabled || providers["tencent"] {
			t.Fatalf("providers: %+v %v", providers, err)
		}
	}
}

func TestPluginManifestViewSerializesMissingPermissionsAsEmptyArray(t *testing.T) {
	raw := []byte(`{
		"apiVersion":"mtdada.plugin/v2",
		"id":"custom-sample-video",
		"name":"自定义请求协议",
		"version":"1.0.0",
		"contributes":{"providers":[{"id":"custom-sample-video","label":"自定义请求协议","create":{"method":"POST","path":"/v1/tasks"},"response":{}}]}
	}`)
	view := pluginManifestView(raw, protocol.Metadata{ID: "custom-sample-video", Name: "自定义请求协议", Version: "1.0.0"}, "uploaded")
	if view.Permissions == nil || len(view.Permissions) != 0 {
		t.Fatalf("permissions = %#v, want empty non-nil slice", view.Permissions)
	}
	encoded, err := json.Marshal(view)
	if err != nil {
		t.Fatal(err)
	}
	payload := string(encoded)
	if !strings.Contains(payload, `"permissions":[]`) {
		t.Fatalf("serialized manifest missing empty permissions array: %s", payload)
	}
	if !strings.Contains(payload, `"capabilities":[]`) || !strings.Contains(payload, `"scopes":[]`) {
		t.Fatalf("serialized provider missing empty capability/scope arrays: %s", payload)
	}
}
