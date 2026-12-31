package app

import (
	"mtdada/backend/internal/model"
)

const PluginOriginOfficial = "official"

type PluginManagementView struct {
	Origin             string `json:"origin"`
	Kind               string `json:"kind"`
	ActivationScope    string `json:"activationScope"`
	ConfigurationScope string `json:"configurationScope"`
}

type PluginStateView struct {
	PluginID          string `json:"pluginId"`
	PlatformAvailable bool   `json:"platformAvailable"`
	EffectiveEnabled  bool   `json:"effectiveEnabled"`
	BlockedReason     string `json:"blockedReason,omitempty"`
}

func pluginState(plugin PluginView) PluginStateView {
	enabled := plugin.Status == "enabled"
	state := PluginStateView{PluginID: plugin.Manifest.ID, PlatformAvailable: enabled, EffectiveEnabled: enabled}
	if !enabled {
		state.BlockedReason = "插件未启用"
	}
	return state
}

func (s *Service) AdminPluginStates(actor *model.User) (map[string]PluginStateView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	items := s.Plugins()
	states := make(map[string]PluginStateView, len(items))
	for _, plugin := range items {
		states[plugin.Manifest.ID] = pluginState(plugin)
	}
	return states, nil
}

func (s *Service) SetPluginPlatformAvailability(actor *model.User, pluginID string, available bool) (PluginStateView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return PluginStateView{}, err
	}
	plugin, err := s.SetPluginEnabled(pluginID, available)
	if err != nil {
		return PluginStateView{}, err
	}
	if err := s.appendAdminAudit(actor, "plugin.availability.update", "plugin", plugin.Manifest.ID, "更新插件平台可用状态", map[string]any{"available": available}); err != nil {
		return PluginStateView{}, err
	}
	return pluginState(plugin), nil
}
