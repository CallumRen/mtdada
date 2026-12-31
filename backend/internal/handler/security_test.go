package handler

import (
	"mime/multipart"
	"net/http"
	"strings"
	"testing"

	"mtdada/backend/internal/model"
)

func TestPasswordResetRateLimitSubjectNormalizesAndHashesEmail(t *testing.T) {
	first := passwordResetRateLimitSubject(" Creator@Example.com ")
	second := passwordResetRateLimitSubject("creator@example.com")
	if first != second {
		t.Fatalf("normalized subjects differ: %q != %q", first, second)
	}
	if first == "creator@example.com" || strings.Contains(first, "@") || len(first) != 64 {
		t.Fatalf("rate limit subject is not a SHA-256 digest: %q", first)
	}
}

func TestAuthorizeSystemProxyAllowsConfiguredGenerationModel(t *testing.T) {
	channel := &model.ModelChannel{APIFormat: "openai", ModelsJSON: `["gpt-image-1"]`}
	body := []byte(`{"model":"gpt-image-1","prompt":"test"}`)
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceOpenAIImage, nil, http.MethodPost, "/images/generations", "application/json", body); err != nil {
		t.Fatalf("authorizeSystemProxy() error = %v", err)
	}
}

func TestAuthorizeSystemProxyRejectsArbitraryPathAndModel(t *testing.T) {
	channel := &model.ModelChannel{APIFormat: "openai", ModelsJSON: `["gpt-image-1"]`}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceOpenAIImage, nil, http.MethodDelete, "/account", "application/json", nil); err == nil {
		t.Fatal("expected arbitrary path to be rejected")
	}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceOpenAIImage, nil, http.MethodPost, "/images/generations", "application/json", []byte(`{"model":"unapproved"}`)); err == nil {
		t.Fatal("expected unapproved model to be rejected")
	}
}

func TestProxyRequestModelReadsMultipartField(t *testing.T) {
	var body strings.Builder
	writer := multipart.NewWriter(&body)
	_ = writer.WriteField("model", "gpt-image-1")
	_ = writer.Close()
	if got := proxyRequestModel(writer.FormDataContentType(), []byte(body.String())); got != "gpt-image-1" {
		t.Fatalf("proxyRequestModel() = %q", got)
	}
}

func TestAuthorizeSystemProxyRestrictsModelProtocol(t *testing.T) {
	body := []byte(`{"model":"gpt-4.1"}`)
	channel := &model.ModelChannel{APIFormat: "openai", ModelsJSON: `["gpt-4.1"]`}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceChatCompletion, nil, http.MethodPost, "/chat/completions", "application/json", body); err != nil {
		t.Fatalf("authorizeSystemProxy() error = %v", err)
	}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceChatCompletion, nil, http.MethodPost, "/responses", "application/json", body); err == nil {
		t.Fatal("authorizeSystemProxy() error = nil for mismatched interface")
	}
}

func TestAuthorizeSystemProxyMiniMaxVideoCreateAndPoll(t *testing.T) {
	channel := &model.ModelChannel{APIFormat: "openai", ModelsJSON: `["MiniMax-H3"]`}
	createBody := []byte(`{"model":"MiniMax-H3","content":[{"type":"text","text":"test"}]}`)
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceMiniMaxVideo, nil, http.MethodPost, "/v2/video_generation", "application/json", createBody); err != nil {
		t.Fatalf("MiniMax create should be allowed: %v", err)
	}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceMiniMaxVideo, nil, http.MethodGet, "/v2/query/video_generation/task-1", "", nil); err != nil {
		t.Fatalf("MiniMax poll should be allowed: %v", err)
	}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceMiniMaxVideo, nil, http.MethodGet, "/v2/account", "", nil); err == nil {
		t.Fatal("arbitrary MiniMax GET should be rejected")
	}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceMiniMaxVideo, nil, http.MethodPost, "/v2/video_generation", "text/plain", createBody); err == nil {
		t.Fatal("MiniMax non-JSON create should be rejected")
	}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceMiniMaxVideo, nil, http.MethodPost, "/v2/video_generation", "application/json", []byte(`{"model":"unapproved"}`)); err == nil {
		t.Fatal("unapproved MiniMax model should be rejected")
	}
}

func TestAuthorizeSystemProxyVolcengineArkImageOnlyAllowsGenerations(t *testing.T) {
	body := []byte(`{"model":"doubao-seedream-test"}`)
	channel := &model.ModelChannel{APIFormat: "openai", ModelsJSON: `["doubao-seedream-test"]`}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceVolcengineArkImage, nil, http.MethodPost, "/images/generations", "application/json", body); err != nil {
		t.Fatalf("authorizeSystemProxy() error = %v", err)
	}
	if err := authorizeSystemProxy(channel, model.ChannelInterfaceVolcengineArkImage, nil, http.MethodPost, "/images/edits", "application/json", body); err == nil {
		t.Fatal("authorizeSystemProxy() error = nil for unsupported Ark image edits path")
	}
}

func TestAuthorizeSystemProxyBlocksBackendOnlyVideoInterfaces(t *testing.T) {
	body := []byte(`{"model":"grok-image-video"}`)
	for _, interfaceType := range []model.ChannelInterfaceType{"newapi-channel-2", "xai-video", model.ChannelInterfaceVolcengineJiMengImage, model.ChannelInterfaceVolcengineJiMengVideo} {
		channel := &model.ModelChannel{APIFormat: "openai", ModelsJSON: `["grok-image-video"]`}
		if err := authorizeSystemProxy(channel, interfaceType, nil, http.MethodPost, "/video/generations", "application/json", body); err == nil {
			t.Fatalf("authorizeSystemProxy() error = nil for backend-only interface %q", interfaceType)
		}
	}
}

// 内置合同之外的插件协议只能访问自己声明的路径；没有声明（或插件未安装）时失败关闭，
// 不能再像旧的 default 分支那样放行全部 OpenAI 端点。
func TestAuthorizeSystemProxyLimitsPluginProtocolsToDeclaredPaths(t *testing.T) {
	channel := &model.ModelChannel{APIFormat: "openai", ModelsJSON: `["deepseek-chat"]`}
	body := []byte(`{"model":"deepseek-chat","stream":true}`)
	declared := []string{"/chat/completions"}
	if err := authorizeSystemProxy(channel, "deepseek-chat", declared, http.MethodPost, "/chat/completions", "application/json", body); err != nil {
		t.Fatalf("declared chat path must be allowed: %v", err)
	}
	for _, path := range []string{"/responses", "/messages", "/images/generations", "/audio/speech"} {
		if err := authorizeSystemProxy(channel, "deepseek-chat", declared, http.MethodPost, path, "application/json", body); err == nil {
			t.Fatalf("undeclared path %s must be rejected", path)
		}
	}
	if err := authorizeSystemProxy(channel, "uninstalled-protocol", nil, http.MethodPost, "/chat/completions", "application/json", body); err == nil {
		t.Fatal("protocol without declared paths must be rejected")
	}
	if err := authorizeSystemProxy(channel, "deepseek-chat", declared, http.MethodPost, "/chat/completions", "application/json", []byte(`{"model":"unapproved"}`)); err == nil {
		t.Fatal("declared path must still require an authorized model")
	}
}
