package app

import (
	"net/http"
	"reflect"
	"strings"
	"testing"

	"mtdada/backend/internal/model"
)

func TestSystemProxyDeclaredPostPathsFollowInstalledPlugin(t *testing.T) {
	s := &Service{}
	tests := map[model.ChannelInterfaceType][]string{
		"chat-completion":       {"/chat/completions"},
		"openai-response":       {"/responses"},
		"minimax-text-native":   {"/text/chatcompletion_v2"},
		"dashscope-vidu-image":  {"/services/aigc/image-generation/generation"},
		"dashscope-kling-video": {"/services/aigc/video-generation/video-synthesis"},
		"volcengine-ark-video":  {"/contents/generations/tasks"},
		"kling-image":           {"/images/generations"},
	}
	for protocolID, want := range tests {
		contract, err := s.ResolveSystemProxyContract(protocolID, "")
		if err != nil {
			t.Fatal(err)
		}
		if got := contract.DeclaredPostPaths(); !reflect.DeepEqual(got, want) {
			t.Errorf("SystemProxyDeclaredPostPaths(%s) = %#v, want %#v", protocolID, got, want)
		}
	}
	if _, err := s.ResolveSystemProxyContract("not-installed-protocol", ""); err == nil {
		t.Fatal("uninstalled protocol was accepted")
	}
	modelList, err := s.ResolveSystemProxyContract("", "")
	if err != nil || modelList.LogProtocol() != (model.APICallProtocol{}) {
		t.Fatalf("model discovery protocol=%+v, err=%v", modelList.LogProtocol(), err)
	}
}

func TestApplySystemProxyAuthFollowsDeclaredAuth(t *testing.T) {
	s := &Service{}
	channel := &model.ModelChannel{APIKey: "api-key-value", SecretKey: "secret-value", APIFormat: "openai"}
	tests := []struct {
		protocol model.ChannelInterfaceType
		header   string
		value    string
		absent   string
	}{
		{"chat-completion", "Authorization", "Bearer api-key-value", "x-api-key"},
		{"openai-response", "Authorization", "Bearer api-key-value", "x-api-key"},
		{"dashscope-vidu-image", "Authorization", "Bearer api-key-value", "x-api-key"},
		{"dashscope-kling-video", "Authorization", "Bearer api-key-value", "x-api-key"},
		// GET /models 没有模型协议，继续沿用内置 Bearer。
		{"", "Authorization", "Bearer api-key-value", ""},
	}
	for _, test := range tests {
		req, err := http.NewRequest(http.MethodPost, "https://api.example.com/v1/chat/completions", nil)
		if err != nil {
			t.Fatal(err)
		}
		contract, err := s.ResolveSystemProxyContract(test.protocol, "")
		if err != nil {
			t.Fatal(err)
		}
		if err := contract.ApplyAuth(req, channel); err != nil {
			t.Fatalf("ApplySystemProxyAuth(%q) error = %v", test.protocol, err)
		}
		if test.header != "" && req.Header.Get(test.header) != test.value {
			t.Errorf("%q %s = %q, want %q", test.protocol, test.header, req.Header.Get(test.header), test.value)
		}
		if test.absent != "" && req.Header.Get(test.absent) != "" {
			t.Errorf("%q must not send %s, got %q", test.protocol, test.absent, req.Header.Get(test.absent))
		}
	}
}

func TestSystemProxySignsJiMengRequests(t *testing.T) {
	s := &Service{}
	for _, id := range []model.ChannelInterfaceType{"volcengine-jimeng-image", "volcengine-jimeng-video"} {
		contract, err := s.ResolveSystemProxyContract(id, "")
		if err != nil {
			t.Fatal(err)
		}
		req, err := http.NewRequest(http.MethodPost, "https://visual.volcengineapi.com/?Action=CVSync2AsyncSubmitTask&Version=2022-08-31", strings.NewReader("{}"))
		if err != nil {
			t.Fatal(err)
		}
		channel := &model.ModelChannel{APIKey: "access-key"}
		if err := contract.ApplyAuth(req, channel); err == nil || req.Header.Get("Authorization") != "" {
			t.Fatalf("%s accepted missing secret key: %v", id, err)
		}
		channel.SecretKey = "secret-key"
		if err := contract.ApplyAuth(req, channel); err != nil {
			t.Fatal(err)
		}
		auth := req.Header.Get("Authorization")
		if !strings.Contains(auth, "Credential=access-key/") || !strings.Contains(auth, "/cn-north-1/cv/request") || !strings.Contains(auth, "Signature=") || strings.Contains(auth, channel.SecretKey) {
			t.Fatalf("%s missing expected signature", id)
		}
	}
}

func TestSystemProxyChatCompletionPath(t *testing.T) {
	for path, want := range map[string]bool{"/chat/completions": true, "/v1/chat/completions": true, "/responses": false, "/messages": false, "/images/generations": false} {
		if got := SystemProxyChatCompletionPath(path); got != want {
			t.Errorf("SystemProxyChatCompletionPath(%q) = %v, want %v", path, got, want)
		}
	}
}
