package platform

import "testing"

func TestInternalFeaturePolicy(t *testing.T) {
	d := DefaultFeatureAvailability()
	if !d.ImageWorkbenchEnabled || !d.VideoWorkbenchEnabled || !d.TaskCenterEnabled || d.FrontendModelsEnabled {
		t.Fatal("unexpected creation defaults")
	}
	legacy := d
	legacy.CreditsEnabled = true
	legacy.TeamsEnabled = true
	legacy.ShortDramaEnabled = true
	legacy.CustomChannelsEnabled = true
	legacy.EcommerceEnabled = true
	legacy.LocalBridgeEnabled = true
	if internalFeatures(legacy) != d {
		t.Fatal("legacy switches should be ignored")
	}
	d.FrontendModelsEnabled = true
	d.VideoWorkbenchEnabled = false
	if internalFeatures(d) != d {
		t.Fatal("supported switches should be retained")
	}
}
