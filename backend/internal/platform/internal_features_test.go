package platform

import (
	"encoding/json"
	"testing"
)

func TestFeatureAvailabilitySerialization(t *testing.T) {
	var flags FeatureAvailability
	if err := json.Unmarshal([]byte("{\"taskCenterEnabled\":true,\"frontendModelsEnabled\":true,\"imageWorkbenchEnabled\":true,\"videoWorkbenchEnabled\":true,\"obsolete\":true}"), &flags); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(flags)
	if err != nil {
		t.Fatal(err)
	}
	var values map[string]bool
	if err := json.Unmarshal(raw, &values); err != nil {
		t.Fatal(err)
	}
	if len(values) != 4 || !flags.TaskCenterEnabled || !flags.FrontendModelsEnabled || !flags.ImageWorkbenchEnabled || !flags.VideoWorkbenchEnabled {
		t.Fatalf("unexpected flags: %s", raw)
	}
}
