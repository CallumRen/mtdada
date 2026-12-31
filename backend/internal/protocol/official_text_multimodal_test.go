package protocol

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestOfficialTextMultimodalCompatibleProfiles(t *testing.T) {
	paths, err := filepath.Glob(filepath.Join("..", "..", "..", "plugin-packages", "*.mtdada-plugin"))
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	for _, path := range paths {
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		pkg, err := ParsePluginPackage(data)
		if err != nil {
			t.Fatal(err)
		}
		for _, provider := range pkg.Manifest.Contributes.Providers {
			if !containsCapability(provider.Capabilities, CapabilityText) || TextWireForPath(provider.Create.Path) != TextWireChatCompletion {
				continue
			}
			count++
			t.Run(provider.ID, func(t *testing.T) {
				a := officialPackageAdapter(t, filepath.Base(path), provider.ID)
				r := GenerationRequest{Capability: CapabilityText, Model: "vision-if-declared", Prompt: "inspect", Instructions: "system", Images: []MediaReference{{DataURL: "data:image/png;base64,QUJD"}, {URL: "https://example.test/p.jpg"}}}
				s, err := a.BuildCreate(context.Background(), RequestContext{Request: r})
				if err != nil {
					t.Fatal(err)
				}
				b := manifestTestBody(t, s)
				messages, ok := b["messages"].([]any)
				if !ok || len(messages) != 2 {
					t.Fatalf("messages: %#v", b)
				}
				parts, ok := messages[1].(map[string]any)["content"].([]any)
				if !ok || len(parts) != 3 {
					t.Fatalf("content: %#v", messages)
				}
				if parts[0].(map[string]any)["text"] != "inspect" {
					t.Fatal("prompt lost")
				}
				for i, want := range []string{"data:image/png;base64,QUJD", "https://example.test/p.jpg"} {
					p := parts[i+1].(map[string]any)
					if p["type"] != "image_url" || p["image_url"].(map[string]any)["url"] != want {
						t.Fatalf("image: %#v", p)
					}
				}
			})
		}
	}
	if count == 0 {
		t.Fatalf("compatible text profiles covered = %d, want at least 1", count)
	}
}
