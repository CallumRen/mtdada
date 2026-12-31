package app

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestDeclarativeChatPluginStreamsByDeclaredPath(t *testing.T) {
	t.Setenv("MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	var mu sync.Mutex
	var bodies []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			t.Errorf("path = %q, want the plugin's declared create path", r.URL.Path)
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode request: %v", err)
			return
		}
		mu.Lock()
		bodies = append(bodies, body)
		mu.Unlock()
		if _, exists := body["stream_options"]; exists {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnprocessableEntity)
			fmt.Fprint(w, `{"object":"error","message":{"detail":[{"type":"extra_forbidden","loc":["body","stream_options"],"msg":"Extra inputs are not permitted"}]}}`)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"think\"}}]}\n\n")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"hel\"}}]}\n\n")
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"lo\"}}],\"usage\":{\"prompt_tokens\":3,\"completion_tokens\":2}}\n\n")
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer server.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var deltas strings.Builder
	result, err := runTextTask(withProtocolRegistry(ctx, loadOfficialFallbackRegistry()), mtdadaGenerationInput{
		Mode: "text", Prompt: "hello", StreamText: true,
		TextOptions: mtdadaTextOptions{ThinkingLevel: "medium"},
		Config:      providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "gpt-5", InterfaceType: "chat-completion"},
		OnTextDelta: func(delta string) { deltas.WriteString(delta) },
	})
	if err != nil {
		t.Fatalf("runTextTask() error = %v", err)
	}
	if result["text"] != "hello" || result["reasoning"] != "think" || deltas.String() != "hello" {
		t.Fatalf("result = %#v, deltas = %q", result, deltas.String())
	}
	if len(bodies) != 2 {
		t.Fatalf("upstream calls = %d, want the rejected attempt plus one retry", len(bodies))
	}
	for index, body := range bodies {
		if body["stream"] != true || body["reasoning_effort"] != "medium" || body["model"] != "gpt-5" {
			t.Fatalf("request %d did not use the chat wire contract: %#v", index, body)
		}
	}
	options, _ := bodies[0]["stream_options"].(map[string]any)
	if options["include_usage"] != true {
		t.Fatalf("first request must ask for stream usage: %#v", bodies[0])
	}
	if _, exists := bodies[1]["stream_options"]; exists {
		t.Fatalf("retry must drop the rejected stream_options: %#v", bodies[1])
	}
}

// 非流式创作请求也要带上思考参数；没有可识别线格式的插件保持插件自己的请求体。
func TestDeclarativeTextThinkingFollowsDeclaredWire(t *testing.T) {
	t.Setenv("MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	var body map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body = nil
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode request: %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/v1/chat/completions" {
			fmt.Fprint(w, `{"choices":[{"message":{"content":"hello"}}]}`)
			return
		}
		fmt.Fprint(w, `{"output":{"text":"hello"}}`)
	}))
	defer server.Close()
	ctx := withProtocolRegistry(context.Background(), loadOfficialFallbackRegistry())

	result, err := runTextTask(ctx, mtdadaGenerationInput{
		Mode: "text", Prompt: "hello", TextOptions: mtdadaTextOptions{ThinkingLevel: "medium"},
		Config: providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "gpt-5", InterfaceType: "chat-completion"},
	})
	if err != nil || result["text"] != "hello" {
		t.Fatalf("chat-completion result = %#v, err = %v", result, err)
	}
	if body["reasoning_effort"] != "medium" {
		t.Fatalf("chat-wire plugin thinking was dropped: %#v", body)
	}
	if _, exists := body["stream"]; exists {
		t.Fatalf("non-streaming request must not enable stream: %#v", body)
	}

	if _, err := runTextTask(ctx, mtdadaGenerationInput{
		Mode: "text", Prompt: "hello", TextOptions: mtdadaTextOptions{ThinkingLevel: "medium"},
		Config: providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "qwen-plus", InterfaceType: "dashscope-qwen-native"},
	}); err != nil {
		t.Fatalf("dashscope-qwen-native error = %v", err)
	}
	if _, exists := body["reasoning_effort"]; exists {
		t.Fatalf("plugin-defined wire must not receive chat thinking parameters: %#v", body)
	}
}

func TestStreamUsageOptionRejectedOnlyMatchesSchemaRejections(t *testing.T) {
	tests := []struct {
		status int
		body   string
		want   bool
	}{
		{http.StatusUnprocessableEntity, `{"detail":[{"loc":["body","stream_options"],"msg":"Extra inputs are not permitted"}]}`, true},
		{http.StatusBadRequest, `{"error":{"message":"Unrecognized request argument supplied: stream_options"}}`, true},
		{http.StatusBadRequest, `{"error":{"message":"invalid model"}}`, false},
		{http.StatusInternalServerError, `stream_options`, false},
	}
	for _, test := range tests {
		if got := StreamUsageOptionRejectedResponse(test.status, []byte(test.body)); got != test.want {
			t.Errorf("StreamUsageOptionRejectedResponse(%d, %s) = %v, want %v", test.status, test.body, got, test.want)
		}
	}
}
