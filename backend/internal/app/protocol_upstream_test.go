package app

import (
	"testing"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/protocol"
)

func TestProtocolUpstreamCatalog(t *testing.T) {
	svc, _ := requestProtocolTestService(t)
	workbench, err := svc.AdminRequestProtocols(&model.User{ID: "admin", Role: model.UserRoleAdmin, Status: model.UserStatusActive})
	if err != nil {
		t.Fatal(err)
	}
	plugins := map[string]string{}
	for _, plugin := range svc.Plugins() {
		if len(plugin.Manifest.Contributes.Providers) == 0 {
			if plugin.Manifest.UpstreamKind != "" {
				t.Errorf("non-provider package %s classified as %q", plugin.Manifest.ID, plugin.Manifest.UpstreamKind)
			}
			continue
		}
		if plugin.Source != PluginOriginOfficial || plugin.Manifest.UpstreamKind != upstreamOfficial {
			t.Errorf("unexpected package %s: source=%q upstream=%q", plugin.Manifest.ID, plugin.Source, plugin.Manifest.UpstreamKind)
		}
		plugins[plugin.Manifest.ID] = plugin.Manifest.UpstreamKind
	}
	providers := map[string]string{}
	for _, provider := range svc.PluginProviderCatalog(string(protocol.SurfaceAdminSystemChannel), "", true) {
		providers[provider.ID] = provider.UpstreamKind
	}
	rows := map[string]string{}
	for _, row := range workbench {
		rows[row.ProviderID] = row.UpstreamKind
	}

	if len(plugins) != 30 {
		t.Fatalf("expected 30 official provider packages, got %d", len(plugins))
	}
	for _, example := range []struct{ pluginID, providerID string }{
		{"volcengine-ark-seedream", "volcengine-ark-image"},
		{"volcengine-jimeng-video", "volcengine-jimeng-video"},
		{"kling-v4-official", "kling-v4-official"},
		{"minimax-image", "minimax-image"},
		{"openai-images", "openai-image"},
		{"dashscope-minimax-video", "dashscope-minimax-video"},
		{"dashscope-vidu-image", "dashscope-vidu-image"},
		{"dashscope-kling-video", "dashscope-kling-video"},
	} {
		if plugins[example.pluginID] != upstreamOfficial || providers[example.providerID] != upstreamOfficial || rows[example.providerID] != upstreamOfficial {
			t.Errorf("%s: plugin=%q catalog=%q workbench=%q, want official", example.pluginID, plugins[example.pluginID], providers[example.providerID], rows[example.providerID])
		}
	}
	for _, pair := range [][2]string{{"unlisted-provider", PluginOriginOfficial}, {"openai-images", ""}} {
		if got := protocolUpstreamKind(pair[0], pair[1]); got != upstreamRelay {
			t.Errorf("uncurated plugin %q from %q: got %q", pair[0], pair[1], got)
		}
	}
}
