package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/prompts"
	"mtdada/backend/internal/protocol"
)

const testReferenceImageDataURL = "data:image/png;base64,aGVsbG8="

func TestProviderMediaHydrationPolicyPrefersObjectURLs(t *testing.T) {
	prefer := providerMediaHydrationPolicyFor(context.Background(), mtdadaGenerationInput{Config: providerConfig{InterfaceType: string(model.ChannelInterfaceVolcengineArkImage)}})
	if prefer.requireURL || !prefer.preferURL {
		t.Fatalf("ark image policy = %#v", prefer)
	}
	required := providerMediaHydrationPolicyFor(context.Background(), mtdadaGenerationInput{Config: providerConfig{InterfaceType: string(model.ChannelInterfaceMiniMaxVideo)}})
	if !required.requireURL || !required.preferURL {
		t.Fatalf("minimax policy = %#v", required)
	}
	bytesOnly := providerMediaHydrationPolicyFor(context.Background(), mtdadaGenerationInput{Config: providerConfig{InterfaceType: string(model.ChannelInterfaceOpenAIImage)}})
	if bytesOnly.requireURL || bytesOnly.preferURL {
		t.Fatalf("openai image policy = %#v", bytesOnly)
	}
	masked := providerMediaHydrationPolicyFor(context.Background(), mtdadaGenerationInput{Config: providerConfig{InterfaceType: string(model.ChannelInterfaceOpenAIImage)}, Mask: &providerMedia{ID: "mask"}})
	if masked.requireURL || masked.preferURL {
		t.Fatalf("openai mask policy = %#v", masked)
	}
	if resourceUsesObjectStorage(&model.Resource{Provider: "aliyun"}) != true {
		t.Fatal("aliyun should use object storage URLs")
	}
	if resourceUsesObjectStorage(&model.Resource{Provider: "tencent"}) != true || resourceUsesObjectStorage(&model.Resource{Provider: "qiniu"}) != true || resourceUsesObjectStorage(&model.Resource{Provider: "s3"}) != true {
		t.Fatal("cos/kodo/s3 should use object storage URLs")
	}
	if resourceUsesObjectStorage(&model.Resource{Provider: "local"}) {
		t.Fatal("local resources should fall back to protocol-compatible bytes")
	}
}

func TestProviderRequestErrorDetails(t *testing.T) {
	tests := []struct {
		name string
		err  error
		code string
		text string
	}{
		{name: "cancelled", err: context.Canceled, code: "request_cancelled", text: "任务取消，中断上游请求"},
		{name: "timeout", err: context.DeadlineExceeded, code: "upstream_timeout", text: "等待上游响应超时"},
		{name: "network error", err: errors.New("dial tcp: connection refused"), text: "dial tcp: connection refused"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			code, text := providerRequestErrorDetails(tt.err)
			if code != tt.code || text != tt.text {
				t.Fatalf("providerRequestErrorDetails() = (%q, %q), want (%q, %q)", code, text, tt.code, tt.text)
			}
		})
	}
}

func TestPostJSONRejectsUnserializableBodyBeforeRequest(t *testing.T) {
	err := postJSON(context.Background(), providerConfig{BaseURL: "http://127.0.0.1:1"}, "/should-not-run", map[string]any{
		"invalid": make(chan int),
	}, &map[string]any{})
	if err == nil || !strings.Contains(err.Error(), "序列化上游请求失败") {
		t.Fatalf("postJSON() error = %v, want serialization error", err)
	}
}

func TestChannelAPIURLNormalizesConfiguredVersionPrefix(t *testing.T) {
	tests := []struct {
		name string
		base string
		path string
		want string
	}{
		{name: "host", base: "http://provider.test:8000", path: "/chat/completions", want: "http://provider.test:8000/v1/chat/completions"},
		{name: "host slash", base: "http://provider.test:8000/", path: "/chat/completions", want: "http://provider.test:8000/v1/chat/completions"},
		{name: "v1", base: "http://provider.test:8000/v1", path: "/chat/completions", want: "http://provider.test:8000/v1/chat/completions"},
		{name: "v1 slash", base: "http://provider.test:8000/v1/", path: "/chat/completions", want: "http://provider.test:8000/v1/chat/completions"},
		{name: "path carries v1beta", base: "http://provider.test:8000", path: "/v1beta/models/model", want: "http://provider.test:8000/v1beta/models/model"},
		{name: "same v1beta is not duplicated", base: "http://provider.test:8000/v1beta", path: "/v1beta/models/model", want: "http://provider.test:8000/v1beta/models/model"},
		{name: "path carries v2", base: "http://provider.test:8000/v1", path: "/v2/tasks", want: "http://provider.test:8000/v2/tasks"},
		{name: "ark v3", base: "https://ark.example.com/api/v3", path: "/images/generations", want: "https://ark.example.com/api/v3/images/generations"},
		{name: "ark v3 chat", base: "https://ark.example.com/api/v3", path: "/chat/completions", want: "https://ark.example.com/api/v3/chat/completions"},
		{name: "ark v3 responses", base: "https://ark.example.com/api/v3", path: "/responses", want: "https://ark.example.com/api/v3/responses"},
		{name: "path carries ark v3", base: "https://ark.example.com", path: "/api/v3/images/generations", want: "https://ark.example.com/api/v3/images/generations"},
		{name: "path carries autodl api v1", base: "https://autodl.art", path: "/api/v1/comfyui/comfyui_workflow/workflow-1", want: "https://autodl.art/api/v1/comfyui/comfyui_workflow/workflow-1"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := ChannelAPIURL(tt.base, tt.path); got != tt.want {
				t.Fatalf("ChannelAPIURL(%q, %q) = %q, want %q", tt.base, tt.path, got, tt.want)
			}
		})
	}
}

func TestProtocolRequestURLCanResolveSameOriginRootPath(t *testing.T) {
	got, err := protocolRequestURL("https://api.example.com/v1", protocol.RequestSpec{Path: "/videos?video_id=video-1&model_name=sora-2", OriginPath: true})
	if err != nil {
		t.Fatal(err)
	}
	if got != "https://api.example.com/videos?video_id=video-1&model_name=sora-2" {
		t.Fatalf("root path URL = %q", got)
	}
}

func TestRunVideoTaskDownloadsAuthenticatedDeclarativeResult(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	center, err := newPluginRuntime(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	paths := make([]string, 0, 2)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		switch r.URL.Path {
		case "/v1/videos":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"video-1","status":"completed"}`))
		case "/v1/videos/video-1/content":
			if got := r.Header.Get("Authorization"); got != "Bearer test-key" {
				t.Errorf("Authorization = %q", got)
			}
			if got := r.Header.Get("Accept"); got != "video/mp4" {
				t.Errorf("Accept = %q", got)
			}
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	ctx := withProtocolRegistry(context.Background(), center.registrySnapshot())
	result, err := runVideoTaskForTest(ctx, mtdadaGenerationInput{
		Mode: "video", Prompt: "cinematic shot",
		Config: providerConfig{BaseURL: server.URL, APIKey: "test-key", InterfaceType: "newapi", Model: "sora-2", VideoSeconds: "5", Size: "1280x720"},
	})
	if err != nil {
		t.Fatal(err)
	}
	video, _ := result["video"].(map[string]interface{})
	if video["dataUrl"] != "data:video/mp4;base64,dmlkZW8=" {
		t.Fatalf("video = %#v", video)
	}
	if got := strings.Join(paths, ","); got != "POST /v1/videos,GET /v1/videos/video-1/content" {
		t.Fatalf("paths = %q", got)
	}
}

func TestSystemChannelIDFromBaseURLSupportsShortAndLegacyProxyPaths(t *testing.T) {
	for _, test := range []struct{ base, want string }{
		{base: "/api/channel-1", want: "channel-1"},
		{base: "/api/ai/system/channel-2", want: "channel-2"},
		{base: "https://mtdada.example.com/api/channel-3", want: "channel-3"},
	} {
		if got := systemChannelIDFromBaseURL(test.base); got != test.want {
			t.Fatalf("systemChannelIDFromBaseURL(%q) = %q, want %q", test.base, got, test.want)
		}
	}
}

func TestWriteMediaPartSanitizesFilenameAndSetsMimeType(t *testing.T) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if err := writeMediaPart(writer, "image", providerMedia{ID: "image-1", Name: "提示词\n带换行.png", Type: "image/png", DataURL: testReferenceImageDataURL}); err != nil {
		t.Fatalf("writeMediaPart() error = %v", err)
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("multipart.Writer.Close() error = %v", err)
	}
	request := httptest.NewRequest(http.MethodPost, "http://example.test", bytes.NewReader(body.Bytes()))
	request.Header.Set("Content-Type", writer.FormDataContentType())
	if err := request.ParseMultipartForm(1 << 20); err != nil {
		t.Fatalf("ParseMultipartForm() error = %v", err)
	}
	files := request.MultipartForm.File["image"]
	if len(files) != 1 {
		t.Fatalf("image files = %d, want 1", len(files))
	}
	file := files[0]
	if file.Filename != "reference-image-1.png" || strings.ContainsAny(file.Filename, "\r\n") {
		t.Fatalf("filename = %q", file.Filename)
	}
	if got := file.Header.Get("Content-Type"); got != "image/png" {
		t.Fatalf("part Content-Type = %q, want image/png", got)
	}
	opened, err := file.Open()
	if err != nil {
		t.Fatalf("file.Open() error = %v", err)
	}
	defer opened.Close()
	data, err := io.ReadAll(opened)
	if err != nil {
		t.Fatalf("io.ReadAll() error = %v", err)
	}
	if string(data) != "hello" {
		t.Fatalf("file data = %q, want hello", data)
	}
}

func TestTextProviderStreamSupportsResponsesAndChat(t *testing.T) {
	parse := func(data []byte, protocol string) (string, error) {
		parser := newStreamingTextParser(protocol, nil)
		parser.consume("text/event-stream", data)
		parser.flush()
		result, err := parser.result()
		return stringField(result, "text"), err
	}
	responses := []byte(`event: response.output_text.delta
data: {"delta":"{\"title\":\"分镜\""}

event: response.output_text.delta
data: {"delta":"}"}

data: [DONE]

`)
	if got, err := parse(responses, "responses"); err != nil || got != `{"title":"分镜"}` {
		t.Fatalf("Responses stream = %q, err = %v", got, err)
	}

	chat := []byte(`data: {"choices":[{"delta":{"content":"第一镜"}}]}

data: {"choices":[{"delta":{"content":"：远景"}}]}

data: [DONE]

`)
	if got, err := parse(chat, "chat-completion"); err != nil || got != "第一镜：远景" {
		t.Fatalf("Chat stream = %q, err = %v", got, err)
	}
}

func TestPostStreamingTextSetsStreamHeaders(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Accept"); got != "text/event-stream" {
			t.Errorf("Accept = %q", got)
		}
		var body map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode request body: %v", err)
		}
		if stream, ok := body["stream"].(bool); !ok || !stream {
			t.Errorf("stream body field = %#v", body["stream"])
		}
		w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
		_, _ = w.Write([]byte(`data: {"choices":[{"delta":{"content":"流式分镜"}}]}

data: [DONE]

`))
	}))
	defer server.Close()

	var deltas strings.Builder
	got, err := postStreamingText(context.Background(), providerConfig{BaseURL: server.URL, APIKey: "test-key"}, "/chat/completions", map[string]interface{}{"model": "test-model"}, "chat-completion", func(delta string) {
		deltas.WriteString(delta)
	})
	if err != nil || got != "流式分镜" {
		t.Fatalf("postStreamingText() = %q, err = %v", got, err)
	}
	if deltas.String() != "流式分镜" {
		t.Fatalf("stream deltas = %q", deltas.String())
	}
}

func TestTextThinkingOptionsAndReasoningParsing(t *testing.T) {
	input := mtdadaGenerationInput{TextOptions: mtdadaTextOptions{ThinkingLevel: "medium"}}
	responsesBody := map[string]interface{}{}
	applyTextThinking(responsesBody, input, "responses")
	reasoning, _ := responsesBody["reasoning"].(map[string]interface{})
	if reasoning["effort"] != "medium" || reasoning["summary"] != "auto" {
		t.Fatalf("responses reasoning options = %#v", reasoning)
	}
	chatBody := map[string]interface{}{}
	applyTextThinking(chatBody, input, "chat-completion")
	if chatBody["reasoning_effort"] != "medium" {
		t.Fatalf("chat reasoning options = %#v", chatBody)
	}
	result, err := parseTextPayload(map[string]interface{}{"choices": []interface{}{map[string]interface{}{"message": map[string]interface{}{"content": "正文", "reasoning_content": "推理摘要"}}}}, "chat-completion")
	if err != nil || result["text"] != "正文" || result["reasoning"] != "推理摘要" {
		t.Fatalf("parsed reasoning result = %#v, err = %v", result, err)
	}
}

func TestStreamingTextParserSeparatesResponsesReasoningFromVisibleText(t *testing.T) {
	var deltas strings.Builder
	parser := newStreamingTextParser("responses", func(delta string) {
		deltas.WriteString(delta)
	})
	parser.consume("text/event-stream", []byte(`event: response.reasoning_summary_text.delta
data: {"type":"response.reasoning_summary_text.delta","delta":"内部分析"}

event: response.output_text.delta
data: {"type":"response.output_text.delta","delta":"可见回答"}

event: response.completed
data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"可见回答"}]}]}}

`))
	parser.flush()
	result, err := parser.result()
	if err != nil {
		t.Fatalf("streamingTextParser.result() error = %v", err)
	}
	if result["text"] != "可见回答" || result["reasoning"] != "内部分析" || deltas.String() != "可见回答" {
		t.Fatalf("result = %#v, deltas = %q", result, deltas.String())
	}
}

func TestStreamingTextParserRejectsTruncatedStreams(t *testing.T) {
	cases := []struct {
		name     string
		protocol string
		stream   string
	}{
		{"chat", "chat-completion", `data: {"choices":[{"delta":{"content":"写到一半"}}]}

`},
		{"responses", "responses", `event: response.output_text.delta
data: {"type":"response.output_text.delta","delta":"写到一半"}

`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			parser := newStreamingTextParser(tc.protocol, nil)
			parser.consume("text/event-stream", []byte(tc.stream))
			parser.flush()
			if _, err := parser.result(); err == nil || !strings.Contains(err.Error(), "提前中断") {
				t.Fatalf("truncated stream result error = %v", err)
			}
		})
	}
}

func TestStreamingTextParserAcceptsProtocolTerminalMarkers(t *testing.T) {
	cases := []struct {
		name     string
		protocol string
		stream   string
	}{
		{"chat finish_reason", "chat-completion", `data: {"choices":[{"delta":{"content":"完整"},"finish_reason":"stop"}]}

`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			parser := newStreamingTextParser(tc.protocol, nil)
			parser.consume("text/event-stream", []byte(tc.stream))
			parser.flush()
			result, err := parser.result()
			if err != nil {
				t.Fatalf("terminal stream result error = %v", err)
			}
			if result["text"] != "完整" {
				t.Fatalf("text = %v", result["text"])
			}
		})
	}
}

func TestProviderHTTPErrorWarnsAboutUncertain524Billing(t *testing.T) {
	message := (providerHTTPError{StatusCode: 524, Status: "524 A Timeout Occurred"}).Error()
	if !strings.Contains(message, "可能仍在服务端执行并产生费用") || !strings.Contains(message, "请勿立即重试") {
		t.Fatalf("providerHTTPError.Error() = %q", message)
	}
}

func TestProviderHTTPErrorDoesNotExposeResponseBody(t *testing.T) {
	message := (providerHTTPError{
		StatusCode: http.StatusBadGateway,
		Status:     "502 Bad Gateway",
		Body:       `{"error":{"message":"api-key=secret"}}`,
	}).Error()
	if strings.Contains(message, "api-key") || strings.Contains(message, "secret") || strings.Contains(message, `{"error"`) {
		t.Fatalf("providerHTTPError exposed upstream response body: %q", message)
	}
	if !strings.Contains(message, "HTTP 502") {
		t.Fatalf("providerHTTPError.Error() = %q", message)
	}
}

func TestShouldFallbackTextToChatOnlyForMissingCapability(t *testing.T) {
	for _, status := range []int{http.StatusNotFound, http.StatusMethodNotAllowed, http.StatusNotImplemented} {
		if !shouldFallbackTextToChat(providerHTTPError{StatusCode: status}) {
			t.Errorf("status %d should fallback to chat completions", status)
		}
	}
	for _, status := range []int{http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout, http.StatusInternalServerError, http.StatusTooManyRequests} {
		if shouldFallbackTextToChat(providerHTTPError{StatusCode: status}) {
			t.Errorf("status %d should not fallback to chat completions", status)
		}
	}
	if shouldFallbackTextToChat(errors.New("network")) {
		t.Fatal("non-http error should not fallback")
	}
}

func TestProviderPayloadErrorMessageUsesSafeActionableCategories(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
	}{
		{name: "moderation", raw: "request blocked by content policy: prompt=private", want: "安全审核"},
		{name: "quota", raw: "insufficient quota for api-key=secret", want: "额度不足"},
		{name: "model access", raw: "model not found for tenant secret-id", want: "模型不存在"},
		{name: "thinking mode rejects forced tool choice", raw: `{"error":{"message":"Thinking mode does not support this tool_choice","request_id":"secret-trace"}}`, want: "不支持强制工具调用"},
		{name: "reasoning mode rejects forced tool choice", raw: `{"error":{"message":"tool_choice=required is not supported in reasoning mode"}}`, want: "不支持强制工具调用"},
		// 真实上游原文：一轮里模型发了多个 mtdada_inspect_image 调用，历史里的图片
		// 插在 tool 结果之间，上游按"tool_call_id 没有被回应"拒绝。它含 "insufficient"，
		// 落到额度类目会把协议错误报成"渠道余额不足"（见 providerPayloadErrorCategory）。
		{name: "tool call pairing", raw: `{"error":{"message":"An assistant message with 'tool_calls' must be followed by tool messages responding to each 'tool_call_id'. (insufficient tool messages following tool_calls message)","type":"invalid_request_error","request_id":"secret-trace"}}`, want: "工具调用与结果不匹配"},
		{name: "unknown", raw: "trace_id=private internal stack", want: "模型服务返回失败"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			message := providerPayloadErrorMessage(tt.raw)
			if !strings.Contains(message, tt.want) {
				t.Fatalf("providerPayloadErrorMessage() = %q, want category %q", message, tt.want)
			}
			if strings.Contains(message, "secret") || strings.Contains(message, "private") {
				t.Fatalf("provider payload detail leaked: %q", message)
			}
		})
	}
}

func TestProviderPayloadErrorCategoryFlagsRealPersonRejection(t *testing.T) {
	raw := `{"error":{"code":"InputImageSensitiveContentDetected.PrivacyInformation","message":"The request failed because the input image 'content[1]' may contain real person. Request id: secret-trace"}}`
	message, ok := providerPayloadErrorCategory(raw)
	if !ok {
		t.Fatalf("providerPayloadErrorCategory() ok = false, want true")
	}
	if !strings.Contains(message, "真人形象") {
		t.Fatalf("providerPayloadErrorCategory() = %q, want 真人形象 category", message)
	}
	if strings.Contains(message, "secret") || strings.Contains(message, "content[1]") {
		t.Fatalf("provider payload detail leaked: %q", message)
	}
}

func TestProviderPayloadErrorCategoryReportsUnclassifiedBodies(t *testing.T) {
	for _, raw := range []string{"", "   ", "trace_id=private internal stack"} {
		if message, ok := providerPayloadErrorCategory(raw); ok {
			t.Fatalf("providerPayloadErrorCategory(%q) = %q, want no category", raw, message)
		}
	}
}

func TestProviderUserFacingErrorMessageClassifiesRejectedRequestBodies(t *testing.T) {
	tests := []struct {
		name       string
		statusCode int
		body       string
		want       string
	}{
		{
			name:       "real person rejection",
			statusCode: http.StatusBadRequest,
			body:       `{"error":{"code":"InputImageSensitiveContentDetected.PrivacyInformation","message":"input image may contain real person, secret-trace"}}`,
			want:       "真人形象",
		},
		{
			name:       "moderation rejection",
			statusCode: http.StatusBadRequest,
			body:       `{"error":{"message":"request blocked by content policy, secret-trace"}}`,
			want:       "安全审核",
		},
		{
			name:       "unprocessable entity is classified too",
			statusCode: http.StatusUnprocessableEntity,
			body:       `{"error":{"message":"insufficient balance, secret-trace"}}`,
			want:       "额度不足",
		},
		{
			name:       "unclassified body keeps the generic parameter hint",
			statusCode: http.StatusBadRequest,
			body:       `{"error":{"message":"trace_id=secret-trace"}}`,
			want:       "请检查模型和参数",
		},
		{
			name:       "empty body keeps the generic parameter hint",
			statusCode: http.StatusBadRequest,
			body:       "",
			want:       "请检查模型和参数",
		},
		{
			name:       "thinking mode rejects forced tool choice",
			statusCode: http.StatusBadRequest,
			body:       `{"error":{"message":"Thinking mode does not support this tool_choice","request_id":"secret"}}`,
			want:       "不支持强制工具调用",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			message := providerUserFacingErrorMessage(providerHTTPError{StatusCode: tt.statusCode, Body: tt.body})
			if !strings.Contains(message, tt.want) {
				t.Fatalf("providerUserFacingErrorMessage() = %q, want category %q", message, tt.want)
			}
			if strings.Contains(message, "secret-trace") || strings.Contains(message, `{"error"`) {
				t.Fatalf("provider response body leaked: %q", message)
			}
		})
	}
}

func TestProviderUserFacingErrorMessageExplainsDoubaoResourceDenial(t *testing.T) {
	message := providerUserFacingErrorMessage(providerHTTPError{
		StatusCode: http.StatusForbidden,
		Body:       `{"header":{"code":45000030,"message":"[resource_id=volc.seedtts.default] requested resource not granted"}}`,
	})
	if !strings.Contains(message, "语音合成服务未开通") {
		t.Fatalf("providerUserFacingErrorMessage() = %q", message)
	}
	if strings.Contains(message, "API Key") {
		t.Fatalf("resource denial was reported as an API key failure: %q", message)
	}
}

func TestProviderUserFacingErrorMessageOnlyClassifiesValidationStatuses(t *testing.T) {
	// 鉴权失败与网关错误的正文可能是密钥诊断或代理 HTML，不参与归类。
	for _, statusCode := range []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusBadGateway} {
		message := providerUserFacingErrorMessage(providerHTTPError{
			StatusCode: statusCode,
			Body:       `{"error":{"message":"blocked by content policy, api-key=secret"}}`,
		})
		if strings.Contains(message, "安全审核") {
			t.Fatalf("status %d classified from response body: %q", statusCode, message)
		}
		if strings.Contains(message, "secret") || strings.Contains(message, "api-key") {
			t.Fatalf("status %d leaked response body: %q", statusCode, message)
		}
	}
}

func TestProviderUserFacingErrorMessageClassifiesWrappedHTTPErrors(t *testing.T) {
	wrapped := fmt.Errorf("视频任务创建失败：%w", providerHTTPError{
		StatusCode: http.StatusBadRequest,
		Body:       `{"error":{"code":"InputImageSensitiveContentDetected.PrivacyInformation","message":"may contain real person","request_id":"secret-trace"}}`,
	})
	message := providerUserFacingErrorMessage(wrapped)
	if !strings.Contains(message, "真人形象") {
		t.Fatalf("providerUserFacingErrorMessage() = %q, want 真人形象 category", message)
	}
	if strings.Contains(message, "secret-trace") || strings.Contains(message, `{"error"`) {
		t.Fatalf("provider response body leaked through wrapped error: %q", message)
	}
}

// 正文经常回显用户提示词。肖像类词汇本身不能触发真人类目，
// 否则普通的参数错误或安全审核会被误报成肖像问题。
func TestProviderPayloadErrorCategoryIgnoresEchoedPortraitWording(t *testing.T) {
	tests := []struct {
		name string
		raw  string
		want string
	}{
		{
			name: "echoed chinese portrait prompt stays a parameter error",
			raw:  `{"error":{"message":"invalid parameter: prompt=生成油画肖像"}}`,
			want: "请检查模型和参数",
		},
		{
			name: "echoed english likeness prompt stays a parameter error",
			raw:  `{"error":{"message":"invalid argument: style=likeness study"}}`,
			want: "请检查模型和参数",
		},
		{
			name: "moderation wins over echoed real person prompt",
			raw:  `{"error":{"message":"request blocked by content policy: prompt=real person portrait"}}`,
			want: "安全审核",
		},
		{
			name: "bare real person prose is not classified as likeness",
			raw:  `{"error":{"message":"this model does not support real people yet"}}`,
			want: "",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			message, ok := providerPayloadErrorCategory(tt.raw)
			if tt.want == "" {
				if ok {
					t.Fatalf("providerPayloadErrorCategory() = %q, want no category", message)
				}
				return
			}
			if !ok {
				t.Fatalf("providerPayloadErrorCategory() ok = false, want category %q", tt.want)
			}
			if strings.Contains(message, "真人形象") {
				t.Fatalf("echoed portrait wording misclassified as likeness: %q", message)
			}
			if !strings.Contains(message, tt.want) {
				t.Fatalf("providerPayloadErrorCategory() = %q, want category %q", message, tt.want)
			}
		})
	}
}

// 供应商错误码与安全审核措辞同时出现时，以更具体的错误码为准。
func TestProviderPayloadErrorCategoryPrefersProviderCodeOverModerationWording(t *testing.T) {
	raw := `{"error":{"code":"InputImageSensitiveContentDetected.PrivacyInformation","message":"blocked by content policy"}}`
	message, ok := providerPayloadErrorCategory(raw)
	if !ok || !strings.Contains(message, "真人形象") {
		t.Fatalf("providerPayloadErrorCategory() = %q, ok = %v, want 真人形象 category", message, ok)
	}
}

func TestRunVideoTaskRequiresOfficialPluginWhenRegistryEmpty(t *testing.T) {
	ctx := withProtocolRegistry(context.Background(), emptyProtocolRegistry)
	_, err := runVideoTaskForTest(ctx, mtdadaGenerationInput{
		Prompt: "make it move",
		Config: providerConfig{BaseURL: "https://example.com", APIKey: "key", Model: "MiniMax-H3", InterfaceType: "minimax-video"},
	})
	if err == nil || !strings.Contains(err.Error(), "插件未安装") {
		t.Fatalf("runVideoTask() error = %v, want plugin missing", err)
	}
}

func TestVolcengineArkImageBodyUsesJSONReferencesAndDownscalesSize(t *testing.T) {
	body, err := volcengineArkImageBody(mtdadaGenerationInput{
		Prompt: "combine the references",
		Config: providerConfig{Model: "doubao-seedream-test", Size: "3840x2160", SystemPrompt: "keep the subject"},
		ReferenceImages: []providerMedia{
			{URL: "https://example.com/first.png"},
			{DataURL: testReferenceImageDataURL},
		},
	})
	if err != nil {
		t.Fatalf("volcengineArkImageBody() error = %v", err)
	}
	images, ok := body["image"].([]string)
	if !ok || len(images) != 2 || images[0] != "https://example.com/first.png" || images[1] != testReferenceImageDataURL {
		t.Fatalf("image = %#v", body["image"])
	}
	if body["prompt"] != "keep the subject\n\ncombine the references" {
		t.Fatalf("prompt = %q", body["prompt"])
	}
	if watermark, ok := body["watermark"].(bool); !ok || watermark {
		t.Fatalf("watermark = %#v, want false", body["watermark"])
	}
	if responseFormat, _ := body["response_format"].(string); responseFormat != "b64_json" {
		t.Fatalf("response_format = %#v, want b64_json", body["response_format"])
	}
	size, _ := body["size"].(string)
	parts := strings.Split(size, "x")
	if len(parts) != 2 {
		t.Fatalf("size = %q", size)
	}
	width, _ := strconv.Atoi(parts[0])
	height, _ := strconv.Atoi(parts[1])
	if width%2 != 0 || height%2 != 0 || int64(width)*int64(height) < volcengineArkImageMinPixels || int64(width)*int64(height) > volcengineArkImageMaxPixels {
		t.Fatalf("downscaled size = %q", size)
	}
}

func TestVolcengineArkImageBodyUpscalesPresetBelowMinimumPixels(t *testing.T) {
	body, err := volcengineArkImageBody(mtdadaGenerationInput{
		Prompt: "vertical image",
		Config: providerConfig{Model: "doubao-seedream-test", Size: "9:16"},
	})
	if err != nil {
		t.Fatalf("volcengineArkImageBody() error = %v", err)
	}
	size, _ := body["size"].(string)
	parts := strings.Split(size, "x")
	if len(parts) != 2 {
		t.Fatalf("size = %q", size)
	}
	width, _ := strconv.Atoi(parts[0])
	height, _ := strconv.Atoi(parts[1])
	pixels := int64(width) * int64(height)
	if width%2 != 0 || height%2 != 0 || pixels < volcengineArkImageMinPixels || pixels > volcengineArkImageMaxPixels {
		t.Fatalf("normalized size = %q", size)
	}
}

func TestVolcengineArkImageDataURLsDownloadsRemoteResult(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	imageBytes := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(imageBytes)
	}))
	defer server.Close()

	images, err := volcengineArkImageDataURLs(context.Background(), providerConfig{}, imageResponse{
		Data: []map[string]interface{}{{"url": server.URL + "/generated.png"}},
	})
	if err != nil {
		t.Fatalf("volcengineArkImageDataURLs() error = %v", err)
	}
	if len(images) != 1 || !strings.HasPrefix(images[0]["dataUrl"], "data:image/png;base64,") {
		t.Fatalf("images = %#v", images)
	}

	svc := newResourceTestService(t)
	stored, err := svc.persistGeneratedMediaResult("user-1", map[string]interface{}{"mode": "image", "images": images})
	if err != nil {
		t.Fatalf("persistGeneratedMediaResult() error = %v", err)
	}
	storedImages, ok := stored["images"].([]interface{})
	if !ok || len(storedImages) != 1 {
		t.Fatalf("stored images = %#v", stored["images"])
	}
	storedImage, ok := storedImages[0].(map[string]interface{})
	if !ok || !strings.HasPrefix(stringField(storedImage, "storageKey"), "resource:") || !strings.HasPrefix(stringField(storedImage, "dataUrl"), "/api/resources/") {
		t.Fatalf("stored image = %#v", storedImages[0])
	}
}

func TestVolcengineArkImageRejectsMaskBeforeRequest(t *testing.T) {
	_, err := runImageTask(context.Background(), mtdadaGenerationInput{
		Prompt: "edit only the masked area",
		Config: providerConfig{InterfaceType: "volcengine-ark-image"},
		Mask:   &providerMedia{DataURL: testReferenceImageDataURL},
	})
	if err == nil || !strings.Contains(err.Error(), "不支持蒙版") {
		t.Fatalf("runImageTask() error = %v", err)
	}
}

func TestRunImageTaskOmitsAutomaticQualityAndSize(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatalf("decode request body: %v", err)
		}
		if _, exists := body["quality"]; exists {
			t.Errorf("quality = %#v, want omitted for auto", body["quality"])
		}
		if _, exists := body["size"]; exists {
			t.Errorf("size = %#v, want omitted for auto", body["size"])
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"b64_json":"aGVsbG8="}]}`))
	}))
	defer server.Close()

	profile := DefaultImageCapabilityConfig("openai-image", "gpt-image-2")
	profile.Size = ImageSizeConfig{Parameter: "size", Values: []string{"auto", "1024x1024"}, Default: "1024x1024", AllowCustom: false}
	profile.Quality = ImageQualityConfig{Supported: true, Values: []string{"auto", "low", "medium", "high"}, Default: "high"}
	_, err := runImageTask(context.Background(), mtdadaGenerationInput{
		Prompt:          "a product photo",
		Config:          providerConfig{BaseURL: server.URL, APIKey: "key", Model: "gpt-image-2", InterfaceType: "openai-image", Size: "auto", Quality: "auto"},
		ImageCapability: profile,
	})
	if err != nil {
		t.Fatalf("runImageTask() error = %v", err)
	}
}

func TestRunOpenAIImageTaskUsesMultipartEditContract(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/images/edits" {
			t.Errorf("path = %q, want /v1/images/edits", r.URL.Path)
		}
		if contentType := r.Header.Get("Content-Type"); !strings.HasPrefix(contentType, "multipart/form-data;") {
			t.Errorf("Content-Type = %q, want multipart/form-data", contentType)
		}
		if err := r.ParseMultipartForm(2 << 20); err != nil {
			t.Fatalf("ParseMultipartForm() error = %v", err)
		}
		if r.FormValue("model") != "gpt-image-2-high" || r.FormValue("prompt") != "make the reference clearer" || r.FormValue("n") != "1" {
			t.Fatalf("form values = model:%q prompt:%q n:%q", r.FormValue("model"), r.FormValue("prompt"), r.FormValue("n"))
		}
		if r.FormValue("response_format") != "b64_json" || r.FormValue("output_format") != "png" || r.FormValue("size") != "1024x1024" {
			t.Fatalf("format values = response_format:%q output_format:%q size:%q", r.FormValue("response_format"), r.FormValue("output_format"), r.FormValue("size"))
		}
		file, header, err := r.FormFile("image")
		if err != nil {
			t.Fatalf("FormFile(image) error = %v", err)
		}
		defer file.Close()
		content, err := io.ReadAll(file)
		if err != nil {
			t.Fatalf("ReadAll(image) error = %v", err)
		}
		if header.Filename != "reference-reference.png" || string(content) != "hello" {
			t.Fatalf("image = filename:%q content:%q", header.Filename, string(content))
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":[{"b64_json":"aGVsbG8="}]}`))
	}))
	defer server.Close()

	profile := DefaultImageCapabilityConfig("openai-image", "gpt-image-2-high")
	profile.ResponseFormat.Default = "b64_json"
	result, err := runImageTask(context.Background(), mtdadaGenerationInput{
		Mode:            "image",
		Prompt:          "make the reference clearer",
		Config:          providerConfig{BaseURL: server.URL, APIKey: "key", Model: "gpt-image-2-high", InterfaceType: "openai-image", Size: "1024x1024"},
		ImageCapability: profile,
		ReferenceImages: []providerMedia{{Name: "reference.png", Type: "image/png", DataURL: testReferenceImageDataURL}},
	})
	if err != nil {
		t.Fatalf("runImageTask() error = %v", err)
	}
	images, _ := result["images"].([]map[string]string)
	if len(images) != 1 || images[0]["dataUrl"] != "data:image/png;base64,aGVsbG8=" {
		t.Fatalf("images = %#v", result["images"])
	}
}

func TestNormalizePixelSizeConvertsMtdadaAspectRatios(t *testing.T) {
	tests := map[string]string{
		"1:1":  "1024x1024",
		"3:2":  "1536x1024",
		"2:3":  "1024x1536",
		"4:3":  "1360x1024",
		"3:4":  "1024x1360",
		"16:9": "1824x1024",
		"9:16": "1024x1824",
		"21:9": "2352x1008",
	}
	for input, want := range tests {
		t.Run(input, func(t *testing.T) {
			if got := normalizePixelSize(input); got != want {
				t.Fatalf("normalizePixelSize(%q) = %q, want %q", input, got, want)
			}
		})
	}
}

func TestDoBinaryRejectsOversizedProviderResponse(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Length", strconv.FormatInt(maxProviderResponseBytes+1, 10))
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	_, _, err := getExternalBinary(context.Background(), server.URL)
	if err == nil || !strings.Contains(err.Error(), "超过 64MB") {
		t.Fatalf("getExternalBinary() error = %v", err)
	}
}

func TestTextResponseInputIncludesReferenceMedia(t *testing.T) {
	input := mtdadaGenerationInput{
		Prompt: "describe this image",
		Config: providerConfig{SystemPrompt: "answer in Chinese"},
		ReferenceImages: []providerMedia{
			{ID: "image-1", Name: "image.png", Type: "image/png", DataURL: testReferenceImageDataURL},
		},
		ReferenceVideos: []providerMedia{
			{ID: "video-1", Name: "video.mp4", Type: "video/mp4", URL: "https://example.com/reference.mp4"},
		},
	}

	value, err := textResponseInput(input)
	if err != nil {
		t.Fatalf("textResponseInput() error = %v", err)
	}
	messages, ok := value.([]map[string]interface{})
	if !ok {
		t.Fatalf("textResponseInput() = %T, want []map[string]interface{}", value)
	}
	if len(messages) != 2 {
		t.Fatalf("len(messages) = %d, want 2", len(messages))
	}
	if messages[0]["role"] != "system" || messages[0]["content"] != "answer in Chinese" {
		t.Fatalf("system message = %#v", messages[0])
	}
	content, ok := messages[1]["content"].([]map[string]interface{})
	if !ok {
		t.Fatalf("user content = %T, want []map[string]interface{}", messages[1]["content"])
	}
	if len(content) != 3 {
		t.Fatalf("len(content) = %d, want 3", len(content))
	}
	if content[0]["type"] != "input_text" || content[0]["text"] != "describe this image" {
		t.Fatalf("text content = %#v", content[0])
	}
	if content[1]["type"] != "input_image" || content[1]["image_url"] != testReferenceImageDataURL {
		t.Fatalf("image content = %#v", content[1])
	}
	if content[2]["type"] != "input_video" || content[2]["video_url"] != "https://example.com/reference.mp4" {
		t.Fatalf("video content = %#v", content[2])
	}
}

func TestTextChatContentIncludesReferenceMedia(t *testing.T) {
	input := mtdadaGenerationInput{
		Prompt: "describe this image",
		ReferenceImages: []providerMedia{
			{ID: "image-1", Name: "image.png", Type: "image/png", DataURL: testReferenceImageDataURL},
		},
		ReferenceVideos: []providerMedia{
			{ID: "video-1", Name: "video.mp4", Type: "video/mp4", URL: "https://example.com/reference.mp4"},
		},
	}

	value, err := textChatContent(input)
	if err != nil {
		t.Fatalf("textChatContent() error = %v", err)
	}
	content, ok := value.([]map[string]interface{})
	if !ok {
		t.Fatalf("textChatContent() = %T, want []map[string]interface{}", value)
	}
	if len(content) != 3 {
		t.Fatalf("len(content) = %d, want 3", len(content))
	}
	if content[0]["type"] != "text" || content[0]["text"] != "describe this image" {
		t.Fatalf("text content = %#v", content[0])
	}
	imageURL, ok := content[1]["image_url"].(map[string]interface{})
	if !ok {
		t.Fatalf("image_url = %T, want map[string]interface{}", content[1]["image_url"])
	}
	if content[1]["type"] != "image_url" || imageURL["url"] != testReferenceImageDataURL {
		t.Fatalf("image content = %#v", content[1])
	}
	videoURL, ok := content[2]["video_url"].(map[string]interface{})
	if !ok {
		t.Fatalf("video_url = %T, want map[string]interface{}", content[2]["video_url"])
	}
	if content[2]["type"] != "video_url" || videoURL["url"] != "https://example.com/reference.mp4" {
		t.Fatalf("video content = %#v", content[2])
	}
}

func TestTextReferenceImageRejectsInternalAssetURL(t *testing.T) {
	_, err := textResponseInput(mtdadaGenerationInput{
		Prompt: "describe this image",
		ReferenceImages: []providerMedia{
			{ID: "image-1", Name: "image.png", URL: "asset://local-image"},
		},
	})
	if err == nil {
		t.Fatal("textResponseInput() error = nil, want error")
	}
}

func TestSeedanceVideosBodyUsesVideosEndpointFields(t *testing.T) {
	body, err := seedanceVideosRequestBody(mtdadaGenerationInput{
		Prompt: "make it move",
		Config: providerConfig{
			Model:              "seedance-2.0-mini-480p",
			Size:               "9:16",
			VideoSeconds:       "8",
			VideoGenerateAudio: "true",
		},
		ReferenceImages: []providerMedia{
			{ID: "image-1", DataURL: testReferenceImageDataURL},
			{ID: "image-2", DataURL: "data:image/png;base64,d29ybGQ="},
		},
		ReferenceVideos: []providerMedia{{ID: "video-1", URL: "https://example.com/ref.mp4"}},
		ReferenceAudios: []providerMedia{{ID: "audio-1", DataURL: "data:audio/mpeg;base64,AAAA"}},
	})
	if err != nil {
		t.Fatalf("seedanceVideosBody() error = %v", err)
	}
	if body.Model != "seedance-2.0-mini-480p" {
		t.Fatalf("model = %#v", body.Model)
	}
	if body.AspectRatio != "9:16" || body.Duration != 8 {
		t.Fatalf("size fields = %#v %#v", body.AspectRatio, body.Duration)
	}
	if body.GenerateAudio == nil || !*body.GenerateAudio {
		t.Fatalf("generate_audio = %#v, want true", body.GenerateAudio)
	}
	if body.ImageURL != testReferenceImageDataURL {
		t.Fatalf("image_url = %#v", body.ImageURL)
	}
	if len(body.ReferenceImageURLs) != 1 || body.ReferenceImageURLs[0] != "data:image/png;base64,d29ybGQ=" {
		t.Fatalf("reference_image_urls = %#v", body.ReferenceImageURLs)
	}
	if len(body.ReferenceVideos) != 1 || body.ReferenceVideos[0] != "https://example.com/ref.mp4" {
		t.Fatalf("reference_videos = %#v", body.ReferenceVideos)
	}
	if len(body.ReferenceAudios) != 1 || body.ReferenceAudios[0] != "data:audio/mpeg;base64,AAAA" {
		t.Fatalf("reference_audios = %#v", body.ReferenceAudios)
	}
}

func TestSeedanceVideosBodyHonorsGenerateAudio(t *testing.T) {
	for _, test := range []struct {
		name  string
		value string
		want  bool
	}{
		{name: "default enabled", want: true},
		{name: "explicit enabled", value: "true", want: true},
		{name: "explicit disabled", value: "false", want: false},
	} {
		t.Run(test.name, func(t *testing.T) {
			body, err := seedanceVideosRequestBody(mtdadaGenerationInput{
				Prompt: "make it move",
				Config: providerConfig{
					Model:              "seedance-2.0-mini-480p",
					VideoGenerateAudio: test.value,
				},
			})
			if err != nil {
				t.Fatalf("seedanceVideosBody() error = %v", err)
			}
			if body.GenerateAudio == nil || *body.GenerateAudio != test.want {
				t.Fatalf("generate_audio = %#v, want %v", body.GenerateAudio, test.want)
			}
		})
	}
}

func TestSeedanceVideosBodyUsesOrderedFrameImageURLsWhenConfigured(t *testing.T) {
	body, err := seedanceVideosRequestBody(mtdadaGenerationInput{
		Prompt: "make it move",
		Config: providerConfig{Model: "seedance-2.0-mini-480p"},
		ReferenceImages: []providerMedia{
			{ID: "character", DataURL: "data:image/png;base64,Y2hhcmFjdGVy"},
			{ID: "end-frame", DataURL: "data:image/png;base64,d29ybGQ="},
			{ID: "front-frame", DataURL: testReferenceImageDataURL},
		},
		Metadata: map[string]interface{}{"videoStartFrameNodeId": "front-frame", "videoEndFrameNodeId": "end-frame"},
	})
	if err != nil {
		t.Fatalf("seedanceVideosBody() error = %v", err)
	}
	imageURLs := body.ImageURLs
	if len(imageURLs) != 3 {
		t.Fatalf("image_urls = %#v", imageURLs)
	}
	want := []string{testReferenceImageDataURL, "data:image/png;base64,d29ybGQ=", "data:image/png;base64,Y2hhcmFjdGVy"}
	for index := range want {
		if imageURLs[index] != want[index] {
			t.Fatalf("image_urls = %#v, want %#v", imageURLs, want)
		}
	}
	if body.ImageURL != "" || body.ReferenceImageURLs != nil {
		t.Fatalf("unexpected legacy image fields in body: %#v", body)
	}
	if body.Prompt != "make it move" {
		t.Fatalf("prompt = %#v", body.Prompt)
	}
}

func TestSeedanceVideosBodyKeepsProjectAssetsAsReferenceImages(t *testing.T) {
	body, err := seedanceVideosRequestBody(mtdadaGenerationInput{
		Prompt: "keep the character consistent",
		Config: providerConfig{Model: "seedance-2.0"},
		ReferenceImages: []providerMedia{
			{ID: "character-1", DataURL: testReferenceImageDataURL},
			{ID: "character-2", DataURL: "data:image/png;base64,d29ybGQ="},
		},
		Metadata: map[string]interface{}{
			"videoEditOperation":    "reference_to_video",
			"videoStartFrameNodeId": "character-1",
		},
	})
	if err != nil {
		t.Fatalf("seedanceVideosRequestBody() error = %v", err)
	}
	want := []string{testReferenceImageDataURL, "data:image/png;base64,d29ybGQ="}
	if !reflect.DeepEqual(body.ReferenceImageURLs, want) {
		t.Fatalf("reference_image_urls = %#v, want %#v", body.ReferenceImageURLs, want)
	}
	if body.ImageURL != "" || body.ImageURLs != nil {
		t.Fatalf("reference operation leaked frame fields: %#v", body)
	}
}

func TestRunVideoTaskUsesNewAPIForAnyVideoModel(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	paths := make([]string, 0, 3)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/videos":
			if err := r.ParseMultipartForm(1 << 20); err != nil {
				t.Errorf("parse create body: %v", err)
			}
			if r.FormValue("model") != "custom-video-v1" || r.FormValue("prompt") != "make it move" {
				t.Errorf("create form = %#v", r.MultipartForm.Value)
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"video-1","status":"queued"}`))
		case "GET /v1/videos/video-1":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"video-1","status":"completed"}`))
		case "GET /v1/videos/video-1/content":
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	result, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Prompt: "make it move",
		Config: providerConfig{BaseURL: server.URL + "/v1", APIKey: "test-key", Model: "custom-video-v1"},
	})
	if err != nil {
		t.Fatalf("runVideoTask() error = %v", err)
	}
	video, ok := result["video"].(map[string]interface{})
	if !ok || video["dataUrl"] != "data:video/mp4;base64,dmlkZW8=" {
		t.Fatalf("video = %#v", result["video"])
	}
	want := "POST /v1/videos,GET /v1/videos/video-1,GET /v1/videos/video-1/content"
	if got := strings.Join(paths, ","); got != want {
		t.Fatalf("paths = %q, want %q", got, want)
	}
}

func TestRunVideoTaskRetriesTransientPollFailureWithoutRecreating(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	createCalls := 0
	pollCalls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/videos":
			createCalls++
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"video-1","status":"queued"}`))
		case "GET /v1/videos/video-1":
			pollCalls++
			w.Header().Set("Content-Type", "application/json")
			if pollCalls == 1 {
				w.WriteHeader(http.StatusServiceUnavailable)
				_, _ = w.Write([]byte(`{"message":"temporary outage"}`))
				return
			}
			_, _ = w.Write([]byte(`{"id":"video-1","status":"completed"}`))
		case "GET /v1/videos/video-1/content":
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	result, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Prompt: "make it move",
		Config: providerConfig{BaseURL: server.URL + "/v1", APIKey: "test-key", Model: "custom-video-v1"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if result["mode"] != "video" || createCalls != 1 || pollCalls != 2 {
		t.Fatalf("result = %#v, create calls = %d, poll calls = %d", result, createCalls, pollCalls)
	}
}

func TestRunVideoTaskRetriesDownloadWithoutRepolling(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	pollCalls := 0
	downloadCalls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/videos":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"video-1","status":"queued"}`))
		case "GET /v1/videos/video-1":
			pollCalls++
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"id":"video-1","status":"completed"}`))
		case "GET /v1/videos/video-1/content":
			downloadCalls++
			if downloadCalls == 1 {
				w.WriteHeader(http.StatusBadGateway)
				return
			}
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	result, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Prompt: "make it move",
		Config: providerConfig{BaseURL: server.URL + "/v1", APIKey: "test-key", Model: "custom-video-v1"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if result["mode"] != "video" || pollCalls != 1 || downloadCalls != 2 {
		t.Fatalf("result = %#v, poll calls = %d, download calls = %d", result, pollCalls, downloadCalls)
	}
}

func TestRunVideoTaskSendsOnlyDeclaredResolutionName(t *testing.T) {
	tests := []struct {
		name           string
		resolutions    []string
		quality        string
		withoutProfile bool
		want           string
	}{
		{name: "catalog omits resolution capability", quality: "720"},
		{name: "auto never invents 720p", resolutions: []string{"720p", "1080p"}, quality: "auto"},
		{name: "legacy auto never invents 720p", quality: "auto", withoutProfile: true},
		{name: "missing profile explicit 720 never invents resolution", quality: "720", withoutProfile: true},
		{name: "declared HD resolution", resolutions: []string{"1080p"}, quality: "1080", want: "1080p"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
			var got string
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				switch r.Method + " " + r.URL.Path {
				case "POST /v1/videos":
					if err := r.ParseMultipartForm(1 << 20); err != nil {
						t.Fatalf("ParseMultipartForm() error = %v", err)
					}
					got = r.FormValue("resolution_name")
					_, _ = w.Write([]byte(`{"id":"video-resolution","status":"queued"}`))
				case "GET /v1/videos/video-resolution":
					_, _ = w.Write([]byte(`{"id":"video-resolution","status":"completed"}`))
				case "GET /v1/videos/video-resolution/content":
					w.Header().Set("Content-Type", "video/mp4")
					_, _ = w.Write([]byte("video"))
				default:
					http.NotFound(w, r)
				}
			}))
			defer server.Close()

			profile := DefaultModelCapabilityConfigForModel("newapi", "public-video").Video
			profile.Resolutions = test.resolutions
			profile.DefaultResolution = ""
			if test.withoutProfile {
				profile = nil
			}
			_, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
				Prompt:          "synthetic prompt",
				Config:          providerConfig{BaseURL: server.URL + "/v1", APIKey: "test-key", Model: "public-video", VideoSeconds: "8", Size: "16:9", VQuality: test.quality},
				VideoCapability: profile,
			})
			if err != nil {
				t.Fatalf("runVideoTask() error = %v", err)
			}
			if got != test.want {
				t.Fatalf("resolution_name = %q; want %q", got, test.want)
			}
		})
	}
}

func TestRunVideoTaskUsesNestedURLBeforeResultURL(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	paths := make([]string, 0, 3)
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		switch r.Method + " " + r.URL.Path {
		case "POST /v1/videos":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"data":{"task_id":"video-1","status":"queued"}}`))
		case "GET /v1/videos/video-1":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"code":"success","data":{"task_id":"video-1","status":"SUCCESS","result_url":"` + server.URL + `/v1/videos/video-1/content","data":{"status":"completed","url":"` + server.URL + `/files/video.mp4"}}}`))
		case "GET /files/video.mp4":
			if authorization := r.Header.Get("Authorization"); authorization != "Bearer test-key" {
				t.Errorf("file Authorization = %q, want Bearer test-key", authorization)
			}
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		case "GET /v1/videos/video-1/content":
			http.Error(w, "forbidden", http.StatusForbidden)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	result, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Prompt: "make it move",
		Config: providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "sora-2", VideoSeconds: "15"},
	})
	if err != nil {
		t.Fatalf("runVideoTask() error = %v", err)
	}
	video, ok := result["video"].(map[string]interface{})
	if !ok || video["dataUrl"] != "data:video/mp4;base64,dmlkZW8=" {
		t.Fatalf("video = %#v", result["video"])
	}
	want := "POST /v1/videos,GET /v1/videos/video-1,GET /files/video.mp4"
	if got := strings.Join(paths, ","); got != want {
		t.Fatalf("paths = %q, want %q", got, want)
	}
}

func TestNewAPIVideoPromptKeepsTextOnlyPromptUnchanged(t *testing.T) {
	input := mtdadaGenerationInput{
		Prompt: "make it move",
	}
	if prompt := newAPIVideoPromptText(input); prompt != "make it move" {
		t.Fatalf("prompt = %q", prompt)
	}
}

func TestVideoProviderPromptsKeepReferencePromptUnchanged(t *testing.T) {
	input := mtdadaGenerationInput{
		Prompt:          "镜头缓慢前推，人物走向门口",
		ReferenceImages: []providerMedia{{ID: "image-1", DataURL: testReferenceImageDataURL}},
		Metadata:        map[string]interface{}{"videoEditOperation": "image_to_video"},
	}
	for name, prompt := range map[string]string{
		"newapi":           newAPIVideoPromptText(input),
		"seedance-content": seedancePromptText(input),
		"seedance-videos":  seedanceVideosPromptText(input),
	} {
		if prompt != input.Prompt {
			t.Fatalf("%s prompt = %q", name, prompt)
		}
	}
}

func TestNewAPIVideoOmitsImagesForTextToVideoOperation(t *testing.T) {
	input := mtdadaGenerationInput{
		Prompt: "make it move with the described character",
		ReferenceImages: []providerMedia{
			{ID: "image-1", DataURL: testReferenceImageDataURL},
		},
		Metadata: map[string]interface{}{"videoEditOperation": "text_to_video"},
	}
	if shouldSendNewAPIVideoImages(input) {
		t.Fatal("shouldSendNewAPIVideoImages() = true, want false")
	}
	if prompt := newAPIVideoPromptText(input); strings.Contains(prompt, "@image1") {
		t.Fatalf("prompt = %q", prompt)
	}
}

func TestSeedanceVideosBodyRequiresImageForVideoOrAudioReferences(t *testing.T) {
	_, err := seedanceVideosRequestBody(mtdadaGenerationInput{
		Prompt:          "make it move",
		Config:          providerConfig{Model: "seedance-2.0-mini-480p"},
		ReferenceVideos: []providerMedia{{ID: "video-1", URL: "https://example.com/ref.mp4"}},
	})
	if err == nil {
		t.Fatal("seedanceVideosBody() error = nil, want error")
	}
}

func TestArkPlanConfigStaysSeparateFromSeedanceVideosEndpoint(t *testing.T) {
	config := providerConfig{BaseURL: "https://ark.cn-beijing.volces.com/api/plan/v3", Model: "seedance-2.0-pro"}
	if !isArkPlanVideoConfig(config) {
		t.Fatal("isArkPlanVideoConfig() = false, want true")
	}
	if !isSeedanceVideoConfig(config) {
		t.Fatal("isSeedanceVideoConfig() = false, want true")
	}
}

func TestArkPlanImageConfigDoesNotUseVideoAssetPath(t *testing.T) {
	imageConfig := providerConfig{
		InterfaceType: "volcengine-ark-agent-plan-image",
		BaseURL:       "https://ark.cn-beijing.volces.com/api/plan/v3",
		Model:         "doubao-seedream-4-0-250828",
	}
	if isArkPlanVideoConfig(imageConfig) {
		t.Fatal("agent plan image must not match isArkPlanVideoConfig")
	}
	if isArkPrivateAssetVideoConfig(imageConfig) {
		t.Fatal("agent plan image must not trigger ark private asset sync")
	}
	if isSeedanceVideoConfig(imageConfig) {
		t.Fatal("agent plan image must not match isSeedanceVideoConfig")
	}

	videoConfig := providerConfig{
		InterfaceType: "volcengine-ark-agent-plan-video",
		BaseURL:       "https://ark.cn-beijing.volces.com/api/plan/v3",
		Model:         "doubao-seedance-1-5-pro-251215",
	}
	if !isArkPlanVideoConfig(videoConfig) || !isArkPrivateAssetVideoConfig(videoConfig) {
		t.Fatal("agent plan video should keep video/asset path")
	}
}

func TestPrepareArkPrivateAssetReferencesSkipsImageMode(t *testing.T) {
	svc := &Service{}
	err := svc.prepareArkPrivateAssetReferences(context.Background(), "user-1", &mtdadaGenerationInput{
		Mode: "image",
		Config: providerConfig{
			InterfaceType:         "volcengine-ark-agent-plan-image",
			BaseURL:               "https://ark.cn-beijing.volces.com/api/plan/v3",
			ArkPrivateAssetUpload: "true",
		},
		ReferenceImages: []providerMedia{{StorageKey: "resource:res-1", URL: "https://example.com/ref.png"}},
	})
	if err != nil {
		t.Fatalf("prepareArkPrivateAssetReferences() error = %v", err)
	}
}

func TestVolcengineArkVideoProtocolUsesContentTaskAndDownloadsResult(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	paths := make([]string, 0, 3)
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		switch r.Method + " " + r.URL.Path {
		case "POST /api/v3/contents/generations/tasks":
			var body map[string]interface{}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatalf("decode request: %v", err)
			}
			content, _ := body["content"].([]interface{})
			if len(content) != 4 {
				t.Errorf("body = %#v", body)
				return
			}
			wantTypes := []string{"text", "image_url", "video_url", "audio_url"}
			wantRoles := []string{"", "first_frame", "reference_video", "reference_audio"}
			for index, item := range content {
				entry, _ := item.(map[string]interface{})
				if entry["type"] != wantTypes[index] || (wantRoles[index] != "" && entry["role"] != wantRoles[index]) {
					t.Errorf("content[%d] = %#v", index, entry)
				}
			}
			if body["model"] != "doubao-seedance-test" {
				t.Errorf("body = %#v", body)
			}
			_, _ = w.Write([]byte(`{"id":"ark-task-1","status":"running"}`))
		case "GET /api/v3/contents/generations/tasks/ark-task-1":
			_, _ = w.Write([]byte(`{"id":"ark-task-1","status":"succeeded","content":{"video_url":"` + server.URL + `/result.mp4"}}`))
		case "GET /result.mp4":
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	result, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Prompt:          "make it move",
		Config:          providerConfig{BaseURL: server.URL + "/api/v3", APIKey: "test-key", Model: "doubao-seedance-test", InterfaceType: "volcengine-ark-video"},
		ReferenceImages: []providerMedia{{ID: "start", URL: server.URL + "/reference.png"}},
		ReferenceVideos: []providerMedia{{ID: "motion", URL: server.URL + "/reference.mp4"}},
		ReferenceAudios: []providerMedia{{ID: "music", URL: server.URL + "/reference.mp3"}},
		Metadata:        map[string]interface{}{"videoStartFrameNodeId": "start"},
	})
	if err != nil {
		t.Fatalf("runVideoTask() error = %v", err)
	}
	video := result["video"].(map[string]interface{})
	if video["dataUrl"] != "data:video/mp4;base64,dmlkZW8=" {
		t.Fatalf("video = %#v", video)
	}
	want := "POST /api/v3/contents/generations/tasks,GET /api/v3/contents/generations/tasks/ark-task-1,GET /result.mp4"
	if got := strings.Join(paths, ","); got != want {
		t.Fatalf("paths = %q, want %q", got, want)
	}
}

func TestProtocolRequestPreservesVideoImageIDsAndRoles(t *testing.T) {
	request := protocolRequestFromInput(mtdadaGenerationInput{
		Mode: "video",
		ReferenceImages: []providerMedia{
			{ID: "start", URL: "https://example.com/start.png"},
			{ID: "character", URL: "https://example.com/character.png"},
		},
		Metadata: map[string]interface{}{
			"videoEditOperation":    "image_to_video",
			"videoStartFrameNodeId": "start",
		},
	})
	if len(request.Images) != 2 {
		t.Fatalf("images = %#v", request.Images)
	}
	if request.Images[0].ID != "start" || request.Images[0].Role != "first_frame" {
		t.Fatalf("start image = %#v", request.Images[0])
	}
	if request.Images[1].ID != "character" || request.Images[1].Role != "reference_image" {
		t.Fatalf("unmarked image role = %#v", request.Images[1])
	}

	request = protocolRequestFromInput(mtdadaGenerationInput{
		Mode:            "video",
		ReferenceImages: []providerMedia{{ID: "character", URL: "https://example.com/character.png"}},
		Metadata:        map[string]interface{}{"videoEditOperation": "reference_to_video", "videoStartFrameNodeId": "character"},
	})
	if request.Images[0].Role != "reference_image" {
		t.Fatalf("reference operation image = %#v", request.Images[0])
	}
}

func TestProtocolRequestRestoresDeclaredVideoResolutionEnum(t *testing.T) {
	tests := []struct {
		name        string
		quality     string
		resolutions []string
		want        string
	}{
		{name: "lowercase suffix", quality: "480", resolutions: []string{"480p", "720p"}, want: "480p"},
		{name: "provider casing", quality: "1080", resolutions: []string{"720P", "1080P"}, want: "1080P"},
		{name: "opaque enum", quality: "768p竖", resolutions: []string{"768p竖", "768p横"}, want: "768p竖"},
		{name: "unmatched custom value", quality: "native", resolutions: []string{"720p"}, want: "native"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			request := protocolRequestFromInput(mtdadaGenerationInput{
				Mode:            "video",
				Config:          providerConfig{VQuality: test.quality},
				VideoCapability: &VideoCapabilityConfig{Resolutions: test.resolutions},
			})
			if request.Resolution != test.want || request.Output.Resolution != test.want {
				t.Fatalf("resolution = %q, output resolution = %q, want %q", request.Resolution, request.Output.Resolution, test.want)
			}
		})
	}
}

func TestVolcengineArkDeclarativeRequestUsesResolutionSuffix(t *testing.T) {
	profile := DefaultModelCapabilityConfigForModel("volcengine-ark-video", "doubao-seedance-2-0-fast-260128").Video
	request := protocolRequestFromInput(mtdadaGenerationInput{
		Mode:   "video",
		Prompt: "make it move",
		Config: providerConfig{
			InterfaceType: "volcengine-ark-video",
			Model:         "doubao-seedance-2-0-fast-260128",
			Size:          "16:9",
			VQuality:      "480",
			VideoSeconds:  "4",
		},
		VideoCapability: profile,
	})
	adapter, ok := loadOfficialFallbackRegistry().Resolve("volcengine-ark-video")
	if !ok {
		t.Fatal("Volcengine Ark declarative adapter is unavailable")
	}
	spec, err := adapter.BuildCreate(context.Background(), protocol.RequestContext{Request: request})
	if err != nil {
		t.Fatal(err)
	}
	body, ok := spec.Body.(map[string]any)
	if !ok {
		t.Fatalf("body = %#v", spec.Body)
	}
	if body["resolution"] != "480p" {
		t.Fatalf("resolution = %#v, want 480p", body["resolution"])
	}
}

func TestValidateGenerationInterfaceRejectsMismatchedType(t *testing.T) {
	if err := validateGenerationInterface("video", "chat-completion"); err == nil {
		t.Fatal("validateGenerationInterface() error = nil")
	}
	if err := validateGenerationInterface("video", "dashscope-kling-video"); err != nil {
		t.Fatalf("validateGenerationInterface() error = %v", err)
	}
	if err := validateGenerationInterface("video", "volcengine-ark-video"); err != nil {
		t.Fatalf("validateGenerationInterface() error = %v", err)
	}
	if err := validateGenerationInterface("video", "kling-v4-official"); err != nil {
		t.Fatalf("validateGenerationInterface() error = %v", err)
	}
	if err := validateGenerationInterface("image", "dashscope-vidu-image"); err != nil {
		t.Fatalf("validateGenerationInterface() error = %v", err)
	}
}

func TestProcessTaskValidatesInterfaceBeforeHydratingMedia(t *testing.T) {
	allowLoopbackProviderTest(t)
	svc, db, channel, selected := textVisionFixtureWithDB(t, 1)
	if err := db.Model(&channel).Updates(map[string]any{"base_url": "http://127.0.0.1", "api_key": "key"}).Error; err != nil {
		t.Fatal(err)
	}
	input := mtdadaGenerationInput{
		Mode:            "video",
		Prompt:          "make it move",
		Config:          providerConfig{ChannelID: channel.ID, Model: selected.ModelKey, InterfaceType: string(selected.Protocol)},
		ReferenceImages: []providerMedia{{StorageKey: "resource:missing"}},
	}
	raw, _ := json.Marshal(input)
	_, err := svc.processMtdadaGenerationTask(context.Background(), "user-1", "video_generate", "", string(raw))
	if err == nil || !strings.Contains(err.Error(), "不支持video生成") {
		t.Fatalf("processMtdadaGenerationTask() error = %v", err)
	}
}

func TestResolveGenerationStyleExecutionUsesValidatedPromptAssets(t *testing.T) {
	enabled := true
	profile := styleProfileDocument{
		Prompt:          "base style",
		ExecutionPolicy: "compatible-fallback",
		Assets: []styleProfileAsset{
			{ID: "prompt-1", Kind: "prompt", Title: "色彩约束", Provider: "builtin", Enabled: &enabled, Status: "validated", PromptFragment: "muted palette", TriggerWords: []string{"soft light"}},
			{ID: "lora-1", Kind: "lora", Title: "东方角色 LoRA", Provider: "liblib", Enabled: &enabled, Status: "validated", SourceID: "model-1"},
		},
	}
	prompt, status, warnings := resolveGenerationStyleExecution(profile, "image-model", "openai-image")
	if prompt != "base style\nmuted palette\nsoft light" {
		t.Fatalf("resolveGenerationStyleExecution() prompt = %q", prompt)
	}
	if status != "degraded" || len(warnings) != 1 || !strings.Contains(warnings[0], "LoRA") {
		t.Fatalf("resolveGenerationStyleExecution() status = %q, warnings = %#v", status, warnings)
	}
}

func TestResolveGenerationStyleExecutionStrictPolicyBlocksUnsupportedAsset(t *testing.T) {
	profile := styleProfileDocument{
		Prompt:          "base style",
		ExecutionPolicy: "strict-assets",
		Assets:          []styleProfileAsset{{ID: "reference-1", Kind: "reference", Title: "项目参考图", Provider: "project", Status: "validated", ReferenceResourceIDs: []string{"resource-1"}}},
	}
	_, status, warnings := resolveGenerationStyleExecution(profile, "image-model", "openai-image")
	if status != "blocked" || len(warnings) != 1 {
		t.Fatalf("resolveGenerationStyleExecution() status = %q, warnings = %#v", status, warnings)
	}
}

func TestResolveGenerationStyleExecutionSkipsPromptAssetForOtherModel(t *testing.T) {
	profile := styleProfileDocument{
		Prompt:          "base style",
		ExecutionPolicy: "compatible-fallback",
		Assets: []styleProfileAsset{{
			ID: "template-1", Kind: "template", Title: "专用模板", Provider: "workflow", Status: "validated",
			BaseModels: []string{"supported-model"}, PromptFragment: "must not be injected",
		}},
	}
	prompt, status, warnings := resolveGenerationStyleExecution(profile, "other-model", "openai-image")
	if prompt != "base style" || status != "degraded" || len(warnings) != 1 {
		t.Fatalf("resolveGenerationStyleExecution() prompt = %q, status = %q, warnings = %#v", prompt, status, warnings)
	}
}

func TestApplyGenerationStyleProfileRebuildsStaleClientPlanForResolvedModel(t *testing.T) {
	enabled := true
	profile := styleProfileDocument{
		SchemaVersion:   1,
		PresetID:        "style-1",
		Title:           "项目画风",
		Prompt:          "base style",
		ExecutionPolicy: "compatible-fallback",
		Source:          "user",
		Revision:        1,
		Assets: []styleProfileAsset{{
			ID: "template-1", Kind: "template", Title: "旧模型模板", Provider: "workflow", Enabled: &enabled, Status: "validated",
			BaseModels: []string{"client-model"}, PromptFragment: "client-only fragment",
		}},
	}
	clientPrompt, clientStatus, _ := resolveGenerationStyleExecution(profile, "client-model", "openai-image")
	input := mtdadaGenerationInput{
		Mode:   "image",
		Prompt: "portrait\n\n【项目画风执行规范】\n" + clientPrompt,
		Config: providerConfig{Model: "resolved-model", InterfaceType: "openai-image"},
		Metadata: map[string]interface{}{
			"styleProfileJson": prompts.MustStyleProfileJSON(profile),
			"styleExecutionPlan": styleExecutionPlanDocument{
				SchemaVersion: 1, ProfilePresetID: profile.PresetID, ProfileRevision: profile.Revision, Mode: "image",
				Model: "client-model", InterfaceType: "openai-image", Status: clientStatus, Prompt: clientPrompt,
			},
		},
	}

	if err := applyGenerationStyleProfile(&input); err != nil {
		t.Fatalf("applyGenerationStyleProfile() error = %v", err)
	}
	if input.Prompt != "portrait\n\n【项目画风执行规范】\nbase style" {
		t.Fatalf("applyGenerationStyleProfile() prompt = %q", input.Prompt)
	}
}

func TestRunMiniMaxVideoTaskCreatesPollsAndDownloads(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	paths := make([]string, 0, 3)
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		switch r.Method + " " + r.URL.Path {
		case "POST /v2/video_generation":
			if got := r.Header.Get("Authorization"); got != "Bearer test-key" {
				t.Errorf("Authorization = %q", got)
			}
			var body map[string]any
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatalf("decode request: %v", err)
			}
			content, _ := body["content"].([]any)
			first := map[string]any{}
			if len(content) > 0 {
				first, _ = content[0].(map[string]any)
			}
			if body["model"] != "MiniMax-H3" || body["resolution"] != "768P" || body["duration"] != float64(5) || body["ratio"] != "16:9" || first["text"] != "make it move" {
				t.Errorf("body = %#v", body)
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"task_id":"minimax-task-1"}`))
		case "GET /v2/query/video_generation/minimax-task-1":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"task":{"id":"minimax-task-1","status":"succeeded","content":{"url":"` + server.URL + `/video.mp4"}}}`))
		case "GET /video.mp4":
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	result, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Mode:   "video",
		Prompt: "make it move",
		Config: providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "MiniMax-H3", InterfaceType: "minimax-video", VideoSeconds: "5", VQuality: "768P", Size: "16:9"},
	})
	if err != nil {
		t.Fatalf("runVideoTask() error = %v", err)
	}
	video := result["video"].(map[string]interface{})
	if video["dataUrl"] != "data:video/mp4;base64,dmlkZW8=" {
		t.Fatalf("video = %#v", video)
	}
	if got := strings.Join(paths, ","); got != "POST /v2/video_generation,GET /v2/query/video_generation/minimax-task-1,GET /video.mp4" {
		t.Fatalf("paths = %q", got)
	}
}

func TestRunMiniMaxVideoTaskSendsOfficial2KResolution(t *testing.T) {
	t.Setenv("MTDADA_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	requested := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/v2/video_generation" {
			t.Errorf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
		requested = true
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode request: %v", err)
		}
		if body["resolution"] != "2K" {
			t.Errorf("resolution = %#v, want official API value 2K", body["resolution"])
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{}`))
	}))
	defer server.Close()
	_, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Mode: "video", Prompt: "make it move",
		Config: providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "MiniMax-H3", InterfaceType: "minimax-video", VideoSeconds: "6", VQuality: "2K"},
	})
	if !requested || err == nil || !strings.Contains(err.Error(), "没有返回任务 ID") {
		t.Fatalf("expected submission without task ID, requested=%v err=%v", requested, err)
	}
}

func TestRunMiniMaxVideoTaskUsesExplicitReferenceRoles(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /v2/video_generation":
			var body map[string]any
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatalf("decode request: %v", err)
			}
			content, _ := body["content"].([]any)
			if len(content) != 3 {
				t.Fatalf("content = %#v", content)
			}
			image, _ := content[1].(map[string]any)
			audio, _ := content[2].(map[string]any)
			if image["role"] != "reference_image" || audio["role"] != "reference_audio" {
				t.Errorf("content = %#v", content)
			}
			if body["ratio"] != "16:9" {
				t.Errorf("ratio = %#v, want 16:9 for reference mode", body["ratio"])
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"task_id":"minimax-reference-task"}`))
		case "GET /v2/query/video_generation/minimax-reference-task":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"task":{"status":"succeeded","content":{"url":"` + server.URL + `/video.mp4"}}}`))
		case "GET /video.mp4":
			w.Header().Set("Content-Type", "video/mp4")
			_, _ = w.Write([]byte("video"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	_, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Mode:            "video",
		Prompt:          "保持角色一致",
		Config:          providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "MiniMax-H3", InterfaceType: "minimax-video", VideoSeconds: "6", VQuality: "768P", Size: "16:9"},
		ReferenceImages: []providerMedia{{ID: "character-1", URL: server.URL + "/character.png"}},
		ReferenceAudios: []providerMedia{{ID: "voice-1", URL: server.URL + "/voice.mp3"}},
		Metadata:        map[string]interface{}{"videoEditOperation": "reference_to_video"},
	})
	if err != nil {
		t.Fatal(err)
	}
}

func TestRunMiniMaxVideoTaskReturnsFailureReason(t *testing.T) {
	t.Setenv("MTDADA_ALLOW_PRIVATE_UPSTREAMS", "true")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "POST /v2/video_generation":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"task_id":"minimax-task-2"}`))
		case "GET /v2/query/video_generation/minimax-task-2":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"task":{"status":"failed","message":"content violates policy"},"error":{"message":"content violates policy"}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	_, err := runVideoTaskForTest(context.Background(), mtdadaGenerationInput{
		Mode:   "video",
		Prompt: "make it move",
		Config: providerConfig{BaseURL: server.URL, APIKey: "test-key", Model: "MiniMax-H3", InterfaceType: "minimax-video", VideoSeconds: "6"},
	})
	if err == nil || !strings.Contains(err.Error(), "content violates policy") {
		t.Fatalf("runVideoTask() error = %v", err)
	}
}
