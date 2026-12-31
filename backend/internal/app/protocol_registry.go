package app

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/protocol"
)

type PluginProviderCatalogItem struct {
	ID                string                      `json:"id"`
	Version           string                      `json:"version"`
	Name              string                      `json:"name"`
	Vendor            string                      `json:"vendor"`
	UpstreamKind      string                      `json:"upstreamKind"`
	Categories        []protocol.Capability       `json:"categories"`
	Scopes            []protocol.Surface          `json:"scopes"`
	Kind              protocol.ProviderKind       `json:"kind,omitempty"`
	Create            string                      `json:"create,omitempty"`
	Poll              string                      `json:"poll,omitempty"`
	ContentType       string                      `json:"contentType,omitempty"`
	BaseURL           string                      `json:"baseUrl,omitempty"`
	Enabled           bool                        `json:"enabled"`
	UnavailableReason string                      `json:"unavailableReason,omitempty"`
	Parameters        []protocol.Parameter        `json:"parameters,omitempty"`
	ImageParameters   []protocol.ImageParameter   `json:"imageParameters,omitempty"`
	Workflows         []protocol.ManifestWorkflow `json:"workflows,omitempty"`
	TextWire          string                      `json:"textWire,omitempty"`
	RequiresSecretKey bool                        `json:"requiresSecretKey,omitempty"`
	Releases          []providerReleaseOption     `json:"releases,omitempty"`
}

type providerReleaseOption struct {
	protocol.ProviderRelease
	Create          string                               `json:"create"`
	Poll            string                               `json:"poll,omitempty"`
	Parameters      []protocol.Parameter                 `json:"parameters,omitempty"`
	ImageParameters []protocol.ImageParameter            `json:"imageParameters"`
	Workflows       []protocol.ManifestWorkflow          `json:"workflows,omitempty"`
	VideoModes      protocol.VideoModelModes             `json:"videoModes,omitempty"`
	VideoOutputs    map[string]protocol.VideoOutputLimit `json:"videoOutputs,omitempty"`
}

// PluginProviderCatalog projects provider and workflow contributions from the
// unified plugin registry for channel and creation settings.
func (s *Service) PluginProviderCatalog(scope, capability string, includeUnavailable bool) []PluginProviderCatalogItem {
	wantScope := protocol.Surface(strings.TrimSpace(scope))
	wantCapability := protocol.Capability(strings.TrimSpace(capability))
	items := make([]PluginProviderCatalogItem, 0)
	registry := s.protocolRegistry()
	sourceByPluginID := make(map[string]string)
	for _, plugin := range s.Plugins() {
		sourceByPluginID[plugin.Manifest.ID] = plugin.Source
		for _, provider := range plugin.Manifest.Contributes.Providers {
			if !containsPluginSurface(provider.Scopes, wantScope) || (wantCapability != "" && !containsPluginCapability(provider.Capabilities, wantCapability)) {
				continue
			}
			item := PluginProviderCatalogItem{ID: provider.ID, Version: plugin.Manifest.Version, Name: provider.Label, Vendor: plugin.Manifest.Author, Categories: provider.Capabilities, Scopes: provider.Scopes, BaseURL: provider.BaseURL, Enabled: plugin.Status == "enabled", UnavailableReason: plugin.Error, Parameters: provider.Parameters, Workflows: workflowsForProvider(plugin.Manifest.Contributes.Workflows, provider.ID)}
			item.Create, item.Poll, item.ContentType = operationSummary(provider.Create), operationSummaryPtr(provider.Poll), provider.Create.ContentType
			item.UpstreamKind = plugin.Manifest.UpstreamKind
			item.ImageParameters = provider.ImageParameters
			item.Kind = provider.Kind
			// The registry metadata is the canonical provider projection. This keeps
			// host-backed dispatch paths out of every user-facing catalog consumer.
			if adapter, ok := canonicalProviderAdapter(registry, provider.ID); ok {
				metadata := adapter.Metadata()
				item.Create, item.Poll, item.ContentType = metadata.Create, metadata.Poll, metadata.ContentType
				item.TextWire = metadata.TextWire
			}
			// 是否需要第二把密钥只看插件 auth 声明（只下发布尔值，不下发字段名或密钥）。
			item.RequiresSecretKey = protocolAuthUsesSecretKey(provider.Auth)
			if includeUnavailable || item.Enabled {
				items = append(items, item)
			}
		}
	}
	if wantScope == protocol.SurfaceAdminSystemChannel {
		byID := make(map[string]int, len(items))
		for index, item := range items {
			byID[item.ID] = index
		}
		for _, id := range registry.ReleaseProviderIDs() {
			for _, release := range registry.Releases(id) {
				adapter, _ := release.Registry.Get(id)
				info := adapter.Metadata()
				if !release.Selectable || !containsPluginSurface(info.Scopes, wantScope) || wantCapability != "" && !containsPluginCapability(info.Categories, wantCapability) {
					continue
				}
				index, exists := byID[id]
				if !exists {
					index = len(items)
					byID[id] = index
					items = append(items, PluginProviderCatalogItem{ID: id, Version: release.Version, Name: info.Name, Vendor: info.Vendor, Categories: info.Categories, Scopes: info.Scopes, Create: info.Create, Poll: info.Poll, ContentType: info.ContentType, Enabled: true, UpstreamKind: protocolUpstreamKind(release.PluginID, sourceByPluginID[release.PluginID])})
				}
				option := providerReleaseOption{ProviderRelease: release, Create: info.Create, Poll: info.Poll, Parameters: info.Parameters, ImageParameters: info.ImageParameters, Workflows: workflowsForProvider(release.Workflows, id), VideoModes: info.VideoModes, VideoOutputs: info.VideoOutputs}
				items[index].Releases = append(items[index].Releases, option)
			}
		}
	}
	return items
}

func canonicalProviderAdapter(registry *protocol.Registry, id string) (protocol.Adapter, bool) {
	return registry.Resolve(id)
}

func containsPluginSurface(items []protocol.Surface, want protocol.Surface) bool {
	for _, item := range items {
		if item == want {
			return true
		}
	}
	return false
}
func containsPluginCapability(items []protocol.Capability, want protocol.Capability) bool {
	for _, item := range items {
		if item == want {
			return true
		}
	}
	return false
}
func workflowsForProvider(items []protocol.ManifestWorkflow, providerID string) []protocol.ManifestWorkflow {
	result := make([]protocol.ManifestWorkflow, 0)
	for _, item := range items {
		if item.ProviderID == providerID {
			result = append(result, item)
		}
	}
	return result
}
func operationSummary(operation protocol.ManifestOperation) string {
	path := strings.ReplaceAll(operation.Path, "{{model}}", "{model}")
	path = strings.ReplaceAll(path, "{{taskId}}", "{task_id}")
	return strings.ToUpper(operation.Method) + " " + path
}

func operationSummaryPtr(operation *protocol.ManifestOperation) string {
	if operation == nil {
		return ""
	}
	return operationSummary(*operation)
}

func (s *Service) protocolRegistry() *protocol.Registry {
	if s.pluginRuntimeErr != nil {
		return emptyProtocolRegistry
	}
	if s.pluginRuntime != nil {
		if registry := s.pluginRuntime.registrySnapshot(); registry != nil {
			return registry
		}
	}
	return loadOfficialFallbackRegistry()
}

func modelProtocolReleases(registry *protocol.Registry, id string) []protocol.ProviderRelease {
	if adapter, installed := registry.Resolve(id); installed {
		id = adapter.Metadata().ID
	}
	return registry.Releases(id)
}

func selectModelRelease(registry *protocol.Registry, id, digest string) (protocol.ProviderRelease, error) {
	if registry == emptyProtocolRegistry {
		return protocol.ProviderRelease{}, BadAuthRequest("请求插件运行时不可用")
	}
	releases := modelProtocolReleases(registry, id)
	if len(releases) == 0 && digest == "" {
		if _, installed := registry.Resolve(id); !installed {
			return protocol.ProviderRelease{}, BadAuthRequest("请求协议未安装或已停用：" + id)
		}
		return protocol.ProviderRelease{Registry: registry}, nil
	}
	for _, release := range releases {
		if !release.Selectable {
			continue
		}
		if digest == "" && release.Current || digest != "" && release.SHA256 == digest {
			return release, nil
		}
	}
	return protocol.ProviderRelease{}, BadAuthRequest("请为协议 " + id + " 选择可用的插件发行版本")
}

func selectEditedModelRelease(registry *protocol.Registry, current *model.ChannelModel, id, digest string) (protocol.ProviderRelease, error) {
	if digest == "" && string(current.Protocol) == id {
		digest = current.ProtocolRelease
	}
	return selectModelRelease(registry, id, digest)
}

func (s *Service) protocolMetadata(id string) (protocol.Metadata, bool) {
	adapter, ok := s.protocolRegistry().Resolve(strings.TrimSpace(id))
	if !ok {
		return protocol.Metadata{}, false
	}
	return adapter.Metadata(), true
}

func (s *Service) channelProtocolMetadata(id string) (protocol.Metadata, bool) {
	return s.protocolMetadata(id)
}

func (s *Service) canonicalProtocolID(id string) (string, bool) {
	adapter, ok := s.protocolRegistry().Resolve(strings.TrimSpace(id))
	if !ok {
		return "", false
	}
	return adapter.Metadata().ID, true
}

func (s *Service) protocolIsSelectable(id string) bool {
	metadata, ok := s.channelProtocolMetadata(id)
	return ok && metadata.Enabled && metadata.UnavailableReason == ""
}

func (s *Service) Plugins() []PluginView {
	if s.pluginRuntime == nil {
		return []PluginView{}
	}
	items := s.pluginRuntime.list()
	for index := range items {
		items[index].Management = PluginManagementView{Origin: PluginOriginOfficial, Kind: "protocol", ActivationScope: "system", ConfigurationScope: "system"}
	}
	return items
}

func (s *Service) PluginsForUser(actor *model.User) ([]PluginView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	return s.Plugins(), nil
}

func (s *Service) PluginPackage(id string) ([]byte, string, error) {
	if s.pluginRuntime == nil {
		return nil, "", fmt.Errorf("插件运行时未初始化")
	}
	s.pluginRuntime.mu.RLock()
	record, ok := s.pluginRuntime.plugins[strings.TrimSpace(id)]
	s.pluginRuntime.mu.RUnlock()
	if !ok {
		return nil, "", fmt.Errorf("插件 %q 不存在", id)
	}
	if record.PackagePath == "" {
		return nil, "", fmt.Errorf("插件 %q 没有可下载的包文件", id)
	}
	data, err := os.ReadFile(filepath.Join(s.pluginRuntime.packageDir, filepath.Base(record.PackagePath)))
	if err != nil {
		return nil, "", fmt.Errorf("读取插件包失败：%w", err)
	}
	return data, record.FileName, nil
}

func (s *Service) SetPluginEnabled(id string, enabled bool) (PluginView, error) {
	if s.pluginRuntime == nil {
		return PluginView{}, fmt.Errorf("插件运行时未初始化")
	}
	plugin, err := s.pluginRuntime.setEnabled(id, enabled)
	if err == nil {
		s.invalidateRouteCatalog()
	}
	return plugin, err
}
