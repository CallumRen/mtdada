package app

import (
	"testing"
)

func TestNormalizeImageSizeIntentPreservesDeclaredRatioToken(t *testing.T) {
	spec := CapabilitySpec{ImageSize: &CapabilityImageSize{Parameter: "aspect_ratio", Presets: []ImageSizePreset{{Tier: "2k", Ratio: "21:9", Size: "3136x1344"}}}, Options: map[string]OptionConstraint{"imageResolution": {Values: []any{"2k"}}}}
	for _, value := range []string{"21:9", "7:3", "3136x1344"} {
		intent := normalizeImageSizeIntent(spec, ModelRequestIntent{Capability: "image", Options: map[string]any{"size": value, "imageResolution": "2k"}})
		if intent.Options["size"] != "21:9" {
			t.Fatalf("%s became %v", value, intent.Options["size"])
		}
	}
}
