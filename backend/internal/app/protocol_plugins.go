package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"mtdada/backend/internal/protocol"
)

const (
	protocolPluginMaxBytes = protocol.PluginManifestMaxBytes
)

// PluginView is the backend representation consumed by the single frontend
// plugin center. Protocol-specific runtime data is nested under Protocol so
// the public plugin contract can grow without adding another center API.
type PluginView struct {
	Manifest    PluginManifestView      `json:"manifest"`
	Source      string                  `json:"source"`
	FileName    string                  `json:"fileName"`
	Package     string                  `json:"package"`
	SHA256      string                  `json:"sha256"`
	InstalledAt time.Time               `json:"installedAt"`
	UpdatedAt   time.Time               `json:"updatedAt"`
	Status      string                  `json:"status"`
	Error       string                  `json:"error,omitempty"`
	Management  PluginManagementView    `json:"management"`
	Releases    []requestPackageVersion `json:"releases,omitempty"`
}

type PluginManifestView struct {
	APIVersion    string                         `json:"apiVersion"`
	ID            string                         `json:"id"`
	Name          string                         `json:"name"`
	Version       string                         `json:"version"`
	Entry         string                         `json:"entry,omitempty"`
	Surfaces      []string                       `json:"surfaces,omitempty"`
	Description   string                         `json:"description,omitempty"`
	Documentation string                         `json:"documentation,omitempty"`
	Author        string                         `json:"author,omitempty"`
	Permissions   []string                       `json:"permissions"`
	Trusted       bool                           `json:"trusted"`
	UpstreamKind  string                         `json:"upstreamKind,omitempty"`
	Runtime       protocol.ManifestRuntime       `json:"runtime,omitempty"`
	Configuration protocol.ManifestConfiguration `json:"configuration,omitempty"`
	Contributes   protocol.ManifestContributions `json:"contributes"`
}

type pluginRecord struct {
	Raw           []byte
	Metadata      protocol.Metadata
	Source        string
	FileName      string
	PackagePath   string
	PackageSHA256 string
	SHA256        string
	InstalledAt   time.Time
	UpdatedAt     time.Time
	Status        string
	Error         string
	History       []requestPackageVersion
}

type pluginRuntime struct {
	mu           sync.RWMutex
	mutationMu   sync.Mutex
	registryPath string
	packageDir   string
	plugins      map[string]pluginRecord
	registry     *protocol.Registry
}

type pluginRegistryRecord struct {
	ID            string                  `json:"id"`
	Raw           json.RawMessage         `json:"manifest"`
	Source        string                  `json:"source"`
	FileName      string                  `json:"fileName,omitempty"`
	PackagePath   string                  `json:"packagePath,omitempty"`
	PackageSHA256 string                  `json:"packageSha256,omitempty"`
	InstalledAt   time.Time               `json:"installedAt"`
	UpdatedAt     time.Time               `json:"updatedAt"`
	History       []requestPackageVersion `json:"requestReleases,omitempty"`
}

type requestPackageVersion struct {
	Version string `json:"version"`
	SHA256  string `json:"sha256"`
}

func retainRequestPackage(record pluginRegistryRecord, next protocol.Manifest, digest string) ([]requestPackageVersion, error) {
	history := append([]requestPackageVersion(nil), record.History...)
	if record.PackageSHA256 == "" || record.PackagePath == "" {
		return history, nil
	}
	var previous protocol.Manifest
	if err := json.Unmarshal(record.Raw, &previous); err != nil {
		return nil, err
	}
	if len(previous.Contributes.Providers) == 0 {
		return history, nil
	}
	if len(next.Contributes.Providers) == 0 {
		return nil, NewAppError(CodeConflict, "已安装请求插件的新版本必须继续提供请求协议。")
	}
	if previous.Metadata.Version != next.Metadata.Version {
		history = append(history, requestPackageVersion{Version: previous.Metadata.Version, SHA256: record.PackageSHA256})
	} else if record.PackageSHA256 != digest {
		return nil, NewAppError(CodeConflict, "该版本的请求插件已安装，但包摘要不同。请发布新版本。")
	}
	for index, release := range history {
		if release.Version != next.Metadata.Version {
			continue
		}
		if release.SHA256 != digest {
			return nil, NewAppError(CodeConflict, "该版本的请求插件已安装，但包摘要不同。请发布新版本。")
		}
		return append(history[:index], history[index+1:]...), nil
	}
	return history, nil
}

func newPluginRuntime(dataDir string) (*pluginRuntime, error) {
	dataDir = strings.TrimSpace(dataDir)
	if dataDir == "" {
		return nil, errors.New("plugin data directory is empty")
	}
	var err error
	dataDir, err = filepath.Abs(dataDir)
	if err != nil {
		return nil, fmt.Errorf("plugin data directory is invalid: %w", err)
	}
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("create plugin registry directory: %w", err)
	}
	packageDir := filepath.Join(dataDir, "plugin-packages")
	if err := os.MkdirAll(packageDir, 0o700); err != nil {
		return nil, fmt.Errorf("create plugin package directory: %w", err)
	}
	center := &pluginRuntime{registryPath: filepath.Join(dataDir, "plugin_registry.json"), packageDir: packageDir, plugins: make(map[string]pluginRecord)}
	if err := center.bootstrapBuiltInPlugins(); err != nil {
		return nil, err
	}
	if err := center.reload(); err != nil {
		return nil, err
	}
	return center, nil
}

func (c *pluginRuntime) bootstrapBuiltInPlugins() error {
	stored, err := c.readRegistry()
	if err != nil {
		return err
	}
	byID := make(map[string]pluginRegistryRecord, len(stored))
	for _, record := range stored {
		if isBuiltInPluginSource(record.Source) {
			byID[record.ID] = record
		}
	}
	officialDir, err := officialPluginPackageDir()
	if err != nil {
		return err
	}
	entries, err := os.ReadDir(officialDir)
	if err != nil {
		return fmt.Errorf("读取官方插件目录失败：%w", err)
	}
	builtInIDs := make(map[string]struct{}, len(entries)+2)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(strings.ToLower(entry.Name()), ".mtdada-plugin") {
			continue
		}
		id := strings.TrimSuffix(entry.Name(), ".mtdada-plugin")
		if protocolUpstreamKind(id, PluginOriginOfficial) != upstreamOfficial {
			continue
		}
		official, err := inspectOfficialPluginPackage(filepath.Join(officialDir, entry.Name()))
		if err != nil {
			return fmt.Errorf("校验官方插件包 %s：%w", entry.Name(), err)
		}
		pkg := official.info
		if strings.HasPrefix(strings.TrimSpace(pkg.Manifest.Runtime.Backend), "host:") {
			return fmt.Errorf("官方插件 %q 不能依赖 host 执行器", pkg.Manifest.Metadata.ID)
		}
		if _, err := protocol.LoadInstalledProviders(pkg.ManifestRaw, nil); err != nil {
			return fmt.Errorf("加载官方插件 %q：%w", pkg.Manifest.Metadata.ID, err)
		}
		if id != pkg.Manifest.Metadata.ID {
			return fmt.Errorf("插件文件名与清单不符 %s", entry.Name())
		}
		if _, duplicate := builtInIDs[id]; duplicate {
			return fmt.Errorf("官方插件 ID %q 重复", id)
		}
		builtInIDs[id] = struct{}{}
		manifest := pkg.Manifest
		record := byID[id]
		if len(record.Raw) > 0 {
			var previous protocol.Manifest
			if err := json.Unmarshal(record.Raw, &previous); err == nil {
				manifest.Metadata.Enabled = previous.Metadata.Enabled
			}
		}
		manifestData, err := json.Marshal(manifest)
		if err != nil {
			return fmt.Errorf("编码官方插件 %q：%w", id, err)
		}
		hash := official.hash
		record.History, err = retainRequestPackage(record, manifest, hash)
		if err != nil {
			return err
		}
		packageName := hash + ".mtdada-plugin"
		if err := cachePluginPackage(filepath.Join(c.packageDir, packageName), official); err != nil {
			return fmt.Errorf("缓存官方插件 %q：%w", id, err)
		}
		now := time.Now().UTC()
		if record.InstalledAt.IsZero() {
			record.InstalledAt = now
		}
		source := PluginOriginOfficial
		record.ID, record.Raw, record.Source, record.FileName = id, manifestData, source, entry.Name()
		record.PackagePath, record.PackageSHA256, record.UpdatedAt = packageName, hash, now
		byID[id] = record
	}
	result := make([]pluginRegistryRecord, 0, len(byID))
	for id := range builtInIDs {
		result = append(result, byID[id])
	}
	sort.Slice(result, func(i, j int) bool { return result[i].ID < result[j].ID })
	return c.writeRegistry(result)
}

// 检查结果只携带清单和源文件身份，整包字节在本次校验后即可回收。
type officialPluginPackage struct {
	path   string
	source os.FileInfo
	hash   string
	info   protocol.PluginPackageInfo
}

type officialPluginPackageMetadata struct {
	source   os.FileInfo
	hash     string
	manifest string
}

var officialPluginPackageCache = struct {
	sync.Mutex
	entries map[string]officialPluginPackageMetadata
}{entries: make(map[string]officialPluginPackageMetadata)}

func inspectOfficialPluginPackage(path string) (officialPluginPackage, error) {
	path, err := filepath.Abs(path)
	if err != nil {
		return officialPluginPackage{}, err
	}
	officialPluginPackageCache.Lock()
	defer officialPluginPackageCache.Unlock()
	info, err := os.Stat(path)
	if err != nil {
		delete(officialPluginPackageCache.entries, path)
		return officialPluginPackage{}, err
	}
	cached, ok := officialPluginPackageCache.entries[path]
	if !ok || !sameOfficialPluginFile(cached.source, info) {
		delete(officialPluginPackageCache.entries, path)
		if !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > protocol.PluginPackageMaxBytes {
			return officialPluginPackage{}, errors.New("官方插件包不是有效大小的普通文件")
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return officialPluginPackage{}, err
		}
		// 只解压清单，保留协议包的完整结构校验；执行时仍校验摘要并解压本机平台。
		pkg, err := protocol.InspectPluginPackage(data)
		if err != nil {
			return officialPluginPackage{}, err
		}
		after, err := os.Stat(path)
		if err != nil {
			return officialPluginPackage{}, err
		}
		if !sameOfficialPluginFile(info, after) || int64(len(data)) != info.Size() {
			return officialPluginPackage{}, errors.New("官方插件包在校验期间发生变化")
		}
		cached = officialPluginPackageMetadata{source: info, hash: pluginHash(data), manifest: string(pkg.ManifestRaw)}
		officialPluginPackageCache.entries[path] = cached
	}
	// 冷、热路径均独立解码，也不把缓存的原始清单切片暴露给调用方。
	raw := []byte(cached.manifest)
	var manifest protocol.Manifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return officialPluginPackage{}, err
	}
	return officialPluginPackage{path: path, source: cached.source, hash: cached.hash, info: protocol.PluginPackageInfo{Manifest: manifest, ManifestRaw: raw}}, nil
}

func sameOfficialPluginFile(left, right os.FileInfo) bool {
	return left != nil && right != nil && os.SameFile(left, right) && left.Size() == right.Size() && left.ModTime().Equal(right.ModTime())
}

func isBuiltInPluginSource(source string) bool {
	switch strings.TrimSpace(source) {
	case "bundled", PluginOriginOfficial:
		return true
	default:
		return false
	}
}

func officialPluginPackageDir() (string, error) {
	if configured := strings.TrimSpace(os.Getenv("MTDADA_OFFICIAL_PLUGIN_DIR")); configured != "" {
		info, err := os.Stat(configured)
		if err != nil || !info.IsDir() {
			return "", fmt.Errorf("MTDADA_OFFICIAL_PLUGIN_DIR 不是可读目录：%s", configured)
		}
		return configured, nil
	}
	workingDir, err := os.Getwd()
	if err != nil {
		return "", err
	}
	candidates := []string{"/app/plugin-packages"}
	current := workingDir
	for range 8 {
		candidates = append(candidates, filepath.Join(current, "plugin-packages"))
		parent := filepath.Dir(current)
		if parent == current {
			break
		}
		current = parent
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			return candidate, nil
		}
	}
	return "", errors.New("未找到官方 plugin-packages 目录；请设置 MTDADA_OFFICIAL_PLUGIN_DIR")
}

func (c *pluginRuntime) reload() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	stored, err := c.readRegistry()
	if err != nil {
		return err
	}
	plugins := make(map[string]pluginRecord)
	registry, err := protocol.NewRegistry()
	if err != nil {
		return err
	}
	for _, storedRecord := range stored {
		if protocolUpstreamKind(storedRecord.ID, storedRecord.Source) != upstreamOfficial {
			continue
		}
		data := storedRecord.Raw
		if len(data) > protocolPluginMaxBytes {
			return fmt.Errorf("plugin %s exceeds %d bytes", storedRecord.ID, protocolPluginMaxBytes)
		}
		var manifest protocol.Manifest
		if err := json.Unmarshal(data, &manifest); err != nil {
			return fmt.Errorf("decode plugin %s: %w", storedRecord.ID, err)
		}
		metadata := manifest.Metadata
		if strings.TrimSpace(metadata.ID) == "" || metadata.ID != storedRecord.ID {
			return fmt.Errorf("plugin %s has no metadata id", storedRecord.ID)
		}
		if _, exists := plugins[metadata.ID]; exists {
			return fmt.Errorf("duplicate installed protocol %q", metadata.ID)
		}
		packageSHA256 := storedRecord.PackageSHA256
		if packageSHA256 == "" && strings.TrimSpace(storedRecord.PackagePath) == "" {
			packageSHA256 = pluginHash(data)
		}
		if storedRecord.PackagePath != "" && len(manifest.Contributes.Providers) > 0 {
			current := requestPackageVersion{Version: metadata.Version, SHA256: packageSHA256}
			for _, release := range append([]requestPackageVersion{current}, storedRecord.History...) {
				verified, err := c.verifiedRequestManifest(metadata.ID, release, metadata.Enabled)
				if err != nil {
					return err
				}
				raw, err := json.Marshal(verified)
				if err != nil {
					return err
				}
				if release == current {
					data = raw
				}
				adapters, err := protocol.LoadInstalledProviders(raw, nil)
				if err != nil {
					return err
				}
				if err := registry.RegisterRelease(metadata.ID, release.Version, release.SHA256, release == current, metadata.Enabled, adapters, verified.Contributes.Workflows); err != nil {
					return err
				}
			}
		}
		plugins[metadata.ID] = pluginRecord{Raw: data, Metadata: metadata, Source: storedRecord.Source, FileName: storedRecord.FileName, PackagePath: storedRecord.PackagePath, PackageSHA256: packageSHA256, SHA256: packageSHA256, InstalledAt: storedRecord.InstalledAt, UpdatedAt: storedRecord.UpdatedAt, Status: "invalid", History: storedRecord.History}
	}
	for id, record := range plugins {
		adapters, loadErr := protocol.LoadInstalledProviders(record.Raw, nil)
		if loadErr != nil {
			record.Metadata.Enabled = false
			record.Metadata.UnavailableReason = loadErr.Error()
			record.Error = loadErr.Error()
			_ = registry.Register(protocol.UnavailableAdapter{Info: record.Metadata})
			plugins[id] = record
			continue
		}
		if !record.Metadata.Enabled {
			record.Status = "disabled"
			for _, adapter := range adapters {
				info := adapter.Metadata()
				info.Enabled = false
				_ = registry.Register(protocol.UnavailableAdapter{Info: info})
			}
			plugins[id] = record
			continue
		}
		registrationFailed := false
		for _, adapter := range adapters {
			if err := registry.Register(adapter); err != nil {
				record.Error = err.Error()
				registrationFailed = true
			}
		}
		if registrationFailed {
			plugins[id] = record
			continue
		}
		record.Status = "enabled"
		plugins[id] = record
	}
	c.plugins = plugins
	c.registry = registry
	return nil
}

func (c *pluginRuntime) list() []PluginView {
	c.mu.RLock()
	defer c.mu.RUnlock()
	items := make([]PluginView, 0, len(c.plugins))
	for _, item := range c.plugins {
		items = append(items, item.view())
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Manifest.ID < items[j].Manifest.ID })
	return items
}

func (item pluginRecord) view() PluginView {
	view := PluginView{Manifest: pluginManifestView(item.Raw, item.Metadata, item.Source), Source: item.Source, FileName: item.FileName, Package: protocol.PluginPackageFormat, SHA256: item.SHA256, InstalledAt: item.InstalledAt, UpdatedAt: item.UpdatedAt, Status: item.Status, Error: item.Error}
	if item.PackagePath != "" && len(view.Manifest.Contributes.Providers) > 0 {
		view.Releases = append([]requestPackageVersion{{Version: item.Metadata.Version, SHA256: item.SHA256}}, item.History...)
	}
	return view
}

func (c *pluginRuntime) registrySnapshot() *protocol.Registry {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.registry
}

func (c *pluginRuntime) verifiedRequestManifest(id string, release requestPackageVersion, enabled bool) (*protocol.Manifest, error) {
	digest, err := hex.DecodeString(release.SHA256)
	if err != nil || len(digest) != sha256.Size {
		return nil, fmt.Errorf("请求插件 %s@%s 包摘要无效", id, release.Version)
	}
	data, err := os.ReadFile(filepath.Join(c.packageDir, release.SHA256+".mtdada-plugin"))
	if err != nil {
		return nil, fmt.Errorf("读取请求插件 %s@%s：%w", id, release.Version, err)
	}
	if pluginHash(data) != release.SHA256 {
		return nil, fmt.Errorf("请求插件 %s@%s 包摘要校验失败", id, release.Version)
	}
	pkg, err := protocol.InspectPluginPackage(data)
	if err != nil {
		return nil, err
	}
	if pkg.Manifest.Metadata.ID != id || pkg.Manifest.Metadata.Version != release.Version {
		return nil, fmt.Errorf("请求插件 %s@%s 与原包清单不符", id, release.Version)
	}
	pkg.Manifest.Metadata.Enabled = enabled
	return &pkg.Manifest, nil
}

func (c *pluginRuntime) setEnabled(id string, enabled bool) (PluginView, error) {
	c.mutationMu.Lock()
	defer c.mutationMu.Unlock()
	c.mu.RLock()
	record, ok := c.plugins[strings.TrimSpace(id)]
	c.mu.RUnlock()
	if !ok {
		return PluginView{}, fmt.Errorf("插件 %q 不存在", id)
	}
	var manifest protocol.Manifest
	if err := json.Unmarshal(record.Raw, &manifest); err != nil {
		return PluginView{}, err
	}
	manifest.Metadata.Enabled = enabled
	data, err := json.Marshal(manifest)
	if err != nil {
		return PluginView{}, err
	}
	stored, err := c.readRegistry()
	if err != nil {
		return PluginView{}, err
	}
	for index := range stored {
		if stored[index].ID == record.Metadata.ID {
			stored[index].Raw = data
			stored[index].UpdatedAt = time.Now().UTC()
		}
	}
	if err := c.writeRegistry(stored); err != nil {
		return PluginView{}, err
	}
	if err := c.reload(); err != nil {
		return PluginView{}, err
	}
	for _, item := range c.list() {
		if item.Manifest.ID == manifest.Metadata.ID {
			return item, nil
		}
	}
	return PluginView{}, errors.New("插件状态更新后未加载")
}

func pluginManifestView(raw []byte, metadata protocol.Metadata, source string) PluginManifestView {
	var manifest protocol.Manifest
	_ = json.Unmarshal(raw, &manifest)
	if manifest.Metadata.ID == "" {
		manifest.Metadata = metadata
	}
	permissions := manifest.Permissions
	if permissions == nil {
		permissions = []string{}
	}
	for index := range manifest.Contributes.Providers {
		if manifest.Contributes.Providers[index].Capabilities == nil {
			manifest.Contributes.Providers[index].Capabilities = []protocol.Capability{}
		}
		if manifest.Contributes.Providers[index].Scopes == nil {
			manifest.Contributes.Providers[index].Scopes = []protocol.Surface{}
		}
	}
	var upstreamKind string
	if len(manifest.Contributes.Providers) > 0 {
		upstreamKind = protocolUpstreamKind(metadata.ID, source)
	}
	return PluginManifestView{
		ID: metadata.ID, Name: metadata.Name, Version: metadata.Version, APIVersion: manifest.APIVersion, Entry: manifest.Entry, Surfaces: manifest.Surfaces,
		Description: metadata.Description, Documentation: metadata.Documentation, Author: metadata.Vendor,
		Permissions: permissions, Trusted: isBuiltInPluginSource(source), Runtime: manifest.Runtime,
		Configuration: manifest.Configuration, Contributes: manifest.Contributes, UpstreamKind: upstreamKind,
	}
}

func (c *pluginRuntime) readRegistry() ([]pluginRegistryRecord, error) {
	data, err := os.ReadFile(c.registryPath)
	if errors.Is(err, os.ErrNotExist) {
		return []pluginRegistryRecord{}, nil
	}
	if err != nil {
		return nil, err
	}
	if len(data) > protocolPluginMaxBytes*64 {
		return nil, fmt.Errorf("插件 registry 超过大小限制")
	}
	var records []pluginRegistryRecord
	if err := json.Unmarshal(data, &records); err != nil {
		return nil, fmt.Errorf("读取插件 registry 失败：%w", err)
	}
	return records, nil
}

func (c *pluginRuntime) writeRegistry(records []pluginRegistryRecord) error {
	data, err := json.MarshalIndent(records, "", "  ")
	if err != nil {
		return err
	}
	return writePluginFile(c.registryPath, data)
}

func cachePluginPackage(path string, official officialPluginPackage) error {
	if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() && info.Size() == official.source.Size() && !os.SameFile(info, official.source) {
		return nil
	}
	source, err := os.Open(official.path)
	if err != nil {
		return err
	}
	defer source.Close()
	info, err := source.Stat()
	if err != nil {
		return err
	}
	if !sameOfficialPluginFile(official.source, info) {
		return errors.New("官方插件包在缓存落盘前发生变化")
	}
	temporary, err := os.CreateTemp(filepath.Dir(path), ".plugin-*.tmp")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	defer temporary.Close()
	if err := temporary.Chmod(0o600); err != nil {
		return err
	}
	digest := sha256.New()
	written, err := io.Copy(io.MultiWriter(temporary, digest), io.LimitReader(source, official.source.Size()+1))
	if err != nil {
		return err
	}
	if written != official.source.Size() || hex.EncodeToString(digest.Sum(nil)) != official.hash {
		return errors.New("官方插件包缓存完整性校验失败")
	}
	if err := temporary.Sync(); err != nil {
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	return os.Rename(temporaryPath, path)
}

func writePluginFile(path string, data []byte) error {
	temporary, err := os.CreateTemp(filepath.Dir(path), ".plugin-*.tmp")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(0o600); err != nil {
		_ = temporary.Close()
		return err
	}
	if _, err := temporary.Write(data); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Sync(); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	return os.Rename(temporaryPath, path)
}

func pluginHash(data []byte) string {
	digest := sha256.Sum256(data)
	return hex.EncodeToString(digest[:])
}
