package app

import (
	"testing"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestFeatureAvailabilityDefaultsAndUpdate(t *testing.T) {
	s, _ := newFeatureAvailabilityTestService(t)
	before, err := s.FeatureAvailability()
	if err != nil || !before.ImageWorkbenchEnabled || !before.VideoWorkbenchEnabled || !before.TaskCenterEnabled || before.FrontendModelsEnabled {
		t.Fatalf("default features: %+v %v", before, err)
	}
	actor := &model.User{ID: "admin", Role: model.UserRoleAdmin}
	next := before.FeatureAvailability
	next.ImageWorkbenchEnabled = false
	next.FrontendModelsEnabled = true
	if _, err := s.UpdateFeatureAvailability(actor, next); err != nil {
		t.Fatal(err)
	}
	after, err := s.FeatureAvailability()
	if err != nil || !after.Configured || after.FeatureAvailability != next || s.RequireFeature(FeatureImageWorkbench) == nil || s.RequireFeature(FeatureFrontendModels) != nil {
		t.Fatalf("updated features: %+v %v", after, err)
	}
}

func newFeatureAvailabilityTestService(t *testing.T) (*Service, *gorm.DB) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if sqlDB, err := db.DB(); err == nil {
		sqlDB.SetMaxOpenConns(1)
	}
	if err := db.AutoMigrate(&model.SystemSetting{}, &model.AdminAuditEvent{}); err != nil {
		t.Fatal(err)
	}
	return New(repository.New(db), t.TempDir()), db
}
