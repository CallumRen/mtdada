package app

import (
	"testing"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"
)

func requestProtocolTestService(t *testing.T) (*Service, string) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:"+newID()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	sqlDB.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := db.AutoMigrate(
		&model.User{},
		&model.UserGroup{},
		&model.ModelChannel{},
		&model.ChannelModel{},
		&model.ChannelModelPriceTier{},
		&model.ChannelProtocolSelection{},
		&model.PluginPlatformState{},
		&model.SystemSetting{},
		&model.AdminAuditEvent{},
		&model.Task{},
		&model.TaskLog{},
		&model.ApiCallLog{},
	); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	center, err := newPluginRuntime(dir)
	if err != nil {
		t.Fatal(err)
	}
	return &Service{repo: repository.New(db), dataDir: dir, pluginRuntime: center}, dir
}
func TestAdminRequestProtocolsAreReadOnly(t *testing.T) {
	svc, _ := requestProtocolTestService(t)
	if _, err := svc.AdminRequestProtocols(&model.User{Role: model.UserRoleUser}); err == nil {
		t.Fatal("non-administrator read protocol definitions")
	}
	items, err := svc.AdminRequestProtocols(&model.User{ID: "admin", Role: model.UserRoleAdmin})
	if err != nil {
		t.Fatal(err)
	}
	if len(items) == 0 {
		t.Fatal("missing protocol definitions")
	}
	for _, item := range items {
		if !item.ReadOnly || item.Source != PluginOriginOfficial || len(item.Releases) == 0 || !item.Releases[0].Current || item.Releases[0].SHA256 != item.SHA256 || len(item.Manifest.Contributes.Providers) != 1 || item.Manifest.Contributes.Providers[0].ID != item.ProviderID {
			t.Errorf("invalid protocol metadata for %q", item.ProviderID)
		}
	}
}
