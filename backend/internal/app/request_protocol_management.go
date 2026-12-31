package app

import (
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/protocol"
)

type RequestProtocolBinding struct {
	ChannelID       string `json:"channelId"`
	ModelID         string `json:"modelId"`
	ModelKey        string `json:"modelKey"`
	ProtocolRelease string `json:"protocolRelease,omitempty"`
}

type RequestProtocolRelease struct {
	Version  string                   `json:"version"`
	SHA256   string                   `json:"sha256"`
	Current  bool                     `json:"current"`
	Manifest protocol.Manifest        `json:"manifest"`
	Bindings []RequestProtocolBinding `json:"bindings"`
}

type RequestProtocolView struct {
	ID           string                   `json:"id"`
	ProviderID   string                   `json:"providerId"`
	Version      string                   `json:"version"`
	SHA256       string                   `json:"sha256"`
	Source       string                   `json:"source"`
	UpstreamKind string                   `json:"upstreamKind"`
	ReadOnly     bool                     `json:"readOnly"`
	Enabled      bool                     `json:"enabled"`
	UpdatedAt    time.Time                `json:"updatedAt"`
	Manifest     protocol.Manifest        `json:"manifest"`
	Bindings     []RequestProtocolBinding `json:"bindings"`
	Releases     []RequestProtocolRelease `json:"releases"`
}

func singleProviderManifest(base protocol.Manifest, provider protocol.ManifestProvider) protocol.Manifest {
	scoped := base
	scoped.APIVersion = defaultString(base.APIVersion, "mtdada.plugin/v2")
	scoped.Contributes = protocol.ManifestContributions{Providers: []protocol.ManifestProvider{provider}}
	return scoped
}

func (c *pluginRuntime) recordSnapshot() []pluginRecord {
	c.mu.RLock()
	defer c.mu.RUnlock()
	records := make([]pluginRecord, 0, len(c.plugins))
	for _, record := range c.plugins {
		records = append(records, record)
	}
	sort.Slice(records, func(i, j int) bool { return records[i].Metadata.ID < records[j].Metadata.ID })
	return records
}

func (s *Service) AdminRequestProtocols(actor *model.User) ([]RequestProtocolView, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	if s.pluginRuntime == nil {
		return nil, fmt.Errorf("协议运行时未初始化")
	}
	items := []RequestProtocolView{}
	for _, record := range s.pluginRuntime.recordSnapshot() {
		view := record.view()
		var manifest protocol.Manifest
		if err := json.Unmarshal(record.Raw, &manifest); err != nil {
			continue
		}
		archivedManifests := make([]struct {
			release  requestPackageVersion
			manifest protocol.Manifest
		}, 0, len(record.History))
		for index := len(record.History) - 1; index >= 0; index-- {
			release := record.History[index]
			verified, err := s.pluginRuntime.verifiedRequestManifest(record.Metadata.ID, release, record.Metadata.Enabled)
			if err != nil {
				continue
			}
			archivedManifests = append(archivedManifests, struct {
				release  requestPackageVersion
				manifest protocol.Manifest
			}{release: release, manifest: *verified})
		}
		for _, provider := range manifest.Contributes.Providers {
			currentManifest := singleProviderManifest(manifest, provider)
			releases := []RequestProtocolRelease{{
				Version:  manifest.Metadata.Version,
				SHA256:   record.SHA256,
				Current:  true,
				Manifest: currentManifest,
				Bindings: []RequestProtocolBinding{},
			}}
			for _, archived := range archivedManifests {
				for _, archivedProvider := range archived.manifest.Contributes.Providers {
					if archivedProvider.ID == provider.ID {
						releases = append(releases, RequestProtocolRelease{
							Version:  archived.release.Version,
							SHA256:   archived.release.SHA256,
							Current:  false,
							Manifest: singleProviderManifest(archived.manifest, archivedProvider),
							Bindings: []RequestProtocolBinding{},
						})
						break
					}
				}
			}
			items = append(items, RequestProtocolView{
				ID:           manifest.Metadata.ID,
				ProviderID:   provider.ID,
				Version:      manifest.Metadata.Version,
				SHA256:       record.SHA256,
				Source:       record.Source,
				UpstreamKind: view.Manifest.UpstreamKind,
				ReadOnly:     true,
				Enabled:      record.Status == "enabled",
				UpdatedAt:    record.UpdatedAt,
				Manifest:     currentManifest,
				Bindings:     []RequestProtocolBinding{},
				Releases:     releases,
			})
		}
	}
	providerIDs := make([]string, 0, len(items))
	for _, item := range items {
		providerIDs = append(providerIDs, item.ProviderID)
	}
	bindings, err := s.repo.ChannelModelsForRequestProtocols(providerIDs)
	if err != nil {
		return nil, err
	}
	for index := range items {
		for _, binding := range bindings {
			if string(binding.Protocol) != items[index].ProviderID {
				continue
			}
			entry := RequestProtocolBinding{
				ChannelID:       binding.ChannelID,
				ModelID:         binding.ID,
				ModelKey:        binding.ModelKey,
				ProtocolRelease: binding.ProtocolRelease,
			}
			items[index].Bindings = append(items[index].Bindings, entry)
			for releaseIndex := range items[index].Releases {
				release := &items[index].Releases[releaseIndex]
				if binding.ProtocolRelease == release.SHA256 || (binding.ProtocolRelease == "" && release.Current) {
					release.Bindings = append(release.Bindings, entry)
				}
			}
		}
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].ID == items[j].ID {
			return items[i].ProviderID < items[j].ProviderID
		}
		return items[i].ID < items[j].ID
	})
	return items, nil
}
