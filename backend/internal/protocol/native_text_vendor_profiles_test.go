package protocol

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// Test installed artifacts across native request/response boundaries.
func TestNativeTextVendorProfiles(t *testing.T) {
	for _, id := range []string{"dashscope-qwen-native", "minimax-text-native"} {
		t.Run(id, func(t *testing.T) {
			a := officialPackageAdapter(t, id+".mtdada-plugin", id)
			r := GenerationRequest{Capability: CapabilityText, Model: "test-model", Instructions: "be concise", Prompt: "inspect", Extra: map[string]any{"max_tokens": 128}, ProviderOptions: map[string]map[string]any{id: {"temperature": 0.25, "top_p": 0.8}}}
			spec, err := a.BuildCreate(context.Background(), RequestContext{Request: r})
			if err != nil {
				t.Fatal(err)
			}
			body := manifestTestBody(t, spec)
			if body["input"] != nil && id != "dashscope-qwen-native" {
				t.Fatalf("spurious input: %#v", body)
			}
			switch id {
			case "dashscope-qwen-native":
				input, ok := body["input"].(map[string]any)
				if !ok || input["messages"] == nil || body["messages"] != nil || spec.Headers["X-DashScope-Async"] != "" {
					t.Fatalf("DashScope schema: %#v", spec)
				}
			default:
				if body["messages"] == nil {
					t.Fatalf("messages missing: %#v", body)
				}
			}
			responses := map[string]string{
				"dashscope-qwen-native": `{"output":{"choices":[{"message":{"content":[{"text":"one"},{"text":"two"}]}}]},"usage":{"input_tokens":1}}`,
				"minimax-text-native":   `{"choices":[{"message":{"content":"onetwo"}}],"base_resp":{"status_code":0},"usage":{"prompt_tokens":1}}`,
			}
			parsed, err := a.ParseCreate(context.Background(), []byte(responses[id]))
			if err != nil || parsed.Status != StatusSucceeded || parsed.Result == nil || parsed.Result.Text != "onetwo" || parsed.Result.Usage == nil {
				t.Fatalf("native response: %#v %v", parsed, err)
			}
			r.Messages = []Message{{Role: "user", Content: []any{map[string]any{"type": "image_url", "image_url": map[string]any{"url": "data:image/png;base64,QUJD"}}, map[string]any{"type": "text", "text": "earlier"}}}, {Role: "assistant", Content: "previous"}}
			spec, err = a.BuildCreate(context.Background(), RequestContext{Request: r})
			if err != nil {
				t.Fatal(err)
			}
			encoded, _ := json.Marshal(spec.Body)
			want := `"image_url"`
			if id == "dashscope-qwen-native" {
				want = `"image":"data:image/png;base64,QUJD"`
				if spec.Path != "/api/v1/services/aigc/multimodal-generation/generation" {
					t.Fatalf("multimodal path: %s", spec.Path)
				}
			}
			if !strings.Contains(string(encoded), want) {
				t.Fatalf("history image missing: %s", encoded)
			}
			for _, bad := range []any{map[string]any{"type": "image_url", "image_url": map[string]any{"url": ""}}, map[string]any{"type": "unknown", "payload": "must not vanish"}, map[string]any{"type": "image_url", "image_url": map[string]any{"url": "data:image/png;base64,not-base64"}}, map[string]any{"type": "image_url", "image_url": map[string]any{"url": "gs://bucket/image.png"}}} {
				r.Messages = []Message{{Role: "user", Content: []any{bad}}}
				if _, err := a.BuildCreate(context.Background(), RequestContext{Request: r}); err == nil {
					t.Fatalf("invalid history accepted: %#v", bad)
				}
			}
			for _, role := range []string{"system", "assistant"} {
				r.Messages = []Message{{Role: role, Content: []any{map[string]any{"type": "image_url", "image_url": map[string]any{"url": "data:image/png;base64,QUJD"}}}}}
				if _, err := a.BuildCreate(context.Background(), RequestContext{Request: r}); err == nil {
					t.Fatalf("media accepted in %s message", role)
				}
			}
			r.Messages = nil
			r.ProviderOptions[id]["stream"] = true
			if _, err := a.BuildCreate(context.Background(), RequestContext{Request: r}); err == nil {
				t.Fatal("sync profile accepted streaming")
			}
			delete(r.ProviderOptions[id], "stream")
				r.Messages = []Message{{Role: "user", Content: []any{map[string]any{"type": "input_audio", "input_audio": map[string]any{"data": "QUJD", "format": "wav"}}}}}
				if _, err := a.BuildCreate(context.Background(), RequestContext{Request: r}); err == nil {
					t.Fatal("unsupported audio accepted")
				}
		})
	}
}

func TestMiniMaxErrors(t *testing.T) {
	m := officialPackageAdapter(t, "minimax-text-native.mtdada-plugin", "minimax-text-native")
	parsed, err := m.ParseCreate(context.Background(), []byte(`{"base_resp":{"status_code":2013,"status_msg":"invalid parameter"}}`))
	if err == nil && parsed.Status != StatusFailed {
		t.Fatalf("MiniMax business error became success: %#v", parsed)
	}
}
