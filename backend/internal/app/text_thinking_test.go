package app

import (
	"encoding/json"
	"reflect"
	"testing"

	"mtdada/backend/internal/model"
	protocolcontract "mtdada/backend/internal/protocol"
)

func mustThinkingPreset(t *testing.T, preset, wire string) *TextThinkingConfig {
	t.Helper()
	config, err := normalizeTextThinkingConfig(&TextThinkingConfig{Preset: preset}, wire, 16384)
	if err != nil {
		t.Fatalf("preset %s on %s: %v", preset, wire, err)
	}
	return config
}

func TestResolveThinkingLevel(t *testing.T) {
	levels := &TextThinkingConfig{Mode: ThinkingModeLevels, Levels: []string{"off", "low", "high", "max"}, Default: "high"}
	always := &TextThinkingConfig{Mode: ThinkingModeAlways, Levels: []string{"low", "high"}}
	noDefault := &TextThinkingConfig{Mode: ThinkingModeLevels, Levels: []string{"off", "low", "medium"}}
	tests := []struct {
		name      string
		config    *TextThinkingConfig
		requested string
		want      string
	}{
		{"auto uses model default", levels, "auto", "high"},
		{"empty equals auto", levels, "", "high"},
		{"auto without default sends nothing", noDefault, "auto", ""},
		{"deep skips max", levels, "deep", "high"},
		{"exact level", levels, "low", "low"},
		{"nearest tie goes lower", levels, "medium", "low"},
		{"minimal snaps to low", levels, "minimal", "low"},
		{"off kept when supported", levels, "off", "off"},
		{"off on always model becomes lowest", always, "off", "low"},
		{"max on always model snaps down", always, "max", "high"},
		{"none model sends nothing", &TextThinkingConfig{Mode: ThinkingModeNone}, "high", ""},
		{"nil config sends nothing", nil, "high", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := resolveThinkingLevel(tt.config, tt.requested)
			if err != nil || got != tt.want {
				t.Fatalf("resolveThinkingLevel(%q) = %q, %v; want %q", tt.requested, got, err, tt.want)
			}
		})
	}
	if _, err := resolveThinkingLevel(levels, "ultra"); err == nil {
		t.Fatal("unknown level must be rejected")
	}
}

func TestNormalizeTextThinkingConfigValidation(t *testing.T) {
	bad := []struct {
		name   string
		config TextThinkingConfig
		wire   string
	}{
		{"unknown level", TextThinkingConfig{Mode: ThinkingModeLevels, Levels: []string{"off", "huge"}, Switch: ThinkingSwitchConfig{Kind: "omit"}, Intensity: ThinkingIntensityConfig{Kind: "effort"}}, ""},
		{"default outside levels", TextThinkingConfig{Mode: ThinkingModeLevels, Levels: []string{"off", "low"}, Default: "high", Switch: ThinkingSwitchConfig{Kind: "omit"}, Intensity: ThinkingIntensityConfig{Kind: "effort"}}, ""},
		{"always with off", TextThinkingConfig{Mode: ThinkingModeAlways, Levels: []string{"off", "low"}, Switch: ThinkingSwitchConfig{Kind: "none"}, Intensity: ThinkingIntensityConfig{Kind: "effort"}}, ""},
		{"toggle with three levels", TextThinkingConfig{Mode: ThinkingModeToggle, Levels: []string{"off", "low", "high"}, Switch: ThinkingSwitchConfig{Kind: "enable-flag"}, Intensity: ThinkingIntensityConfig{Kind: "none"}}, ""},
		{"field outside whitelist", TextThinkingConfig{Mode: ThinkingModeLevels, Levels: []string{"off", "low"}, Switch: ThinkingSwitchConfig{Kind: "omit"}, Intensity: ThinkingIntensityConfig{Kind: "effort", Field: "model"}}, ""},
		{"budget not below max output", TextThinkingConfig{Mode: ThinkingModeLevels, Levels: []string{"off", "high"}, Switch: ThinkingSwitchConfig{Kind: "omit"}, Intensity: ThinkingIntensityConfig{Kind: "budget", Budgets: map[string]int{"high": 16384}}}, ""},
		{"enable flag on claude", TextThinkingConfig{Mode: ThinkingModeToggle, Levels: []string{"off", "medium"}, Switch: ThinkingSwitchConfig{Kind: "enable-flag"}, Intensity: ThinkingIntensityConfig{Kind: "none"}}, protocolcontract.TextWireClaude},
		{"gemini level on chat", TextThinkingConfig{Mode: ThinkingModeAlways, Levels: []string{"low", "high"}, Switch: ThinkingSwitchConfig{Kind: "none"}, Intensity: ThinkingIntensityConfig{Kind: "gemini-level"}}, protocolcontract.TextWireChatCompletion},
		{"effort-none needs effort", TextThinkingConfig{Mode: ThinkingModeLevels, Levels: []string{"off", "low"}, Switch: ThinkingSwitchConfig{Kind: "effort-none"}, Intensity: ThinkingIntensityConfig{Kind: "budget"}}, ""},
	}
	for _, tt := range bad {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := normalizeTextThinkingConfig(&tt.config, tt.wire, 16384); err == nil {
				t.Fatalf("expected validation error")
			}
		})
	}
	for preset, wire := range map[string]string{
		"openai-gpt5": protocolcontract.TextWireResponses, "openai-o": protocolcontract.TextWireChatCompletion,
		"claude-adaptive": protocolcontract.TextWireClaude, "claude-budget": protocolcontract.TextWireClaude,
		"gemini-3-pro": thinkingWireGemini, "gemini-3-flash": thinkingWireGemini, "gemini-2.5": thinkingWireGemini,
		"deepseek": protocolcontract.TextWireChatCompletion, "qwen-hybrid": protocolcontract.TextWireChatCompletion,
		"qwen-budget": protocolcontract.TextWireChatCompletion, "thinking-type-toggle": protocolcontract.TextWireChatCompletion,
		"openrouter": protocolcontract.TextWireChatCompletion, "model-suffix": protocolcontract.TextWireChatCompletion,
	} {
		config := mustThinkingPreset(t, preset, wire)
		if config.Preset != preset || config.Mode == "" || config.Switch.Kind == "" || config.Intensity.Kind == "" {
			t.Fatalf("preset %s did not expand: %#v", preset, config)
		}
	}
	// Preset values are copied on save, so later preset edits never change stored models.
	config := mustThinkingPreset(t, "openai-gpt5", protocolcontract.TextWireChatCompletion)
	config.Intensity.Values["max"] = "changed"
	if textThinkingPresets["openai-gpt5"].Intensity.Values["max"] != "xhigh" {
		t.Fatal("normalized config must not alias preset maps")
	}
}

func TestAlwaysThinkingKeepsRequiredEnableSwitch(t *testing.T) {
	config, err := normalizeTextThinkingConfig(&TextThinkingConfig{
		Mode: ThinkingModeAlways, Levels: []string{"low", "high"},
		Switch:    ThinkingSwitchConfig{Kind: ThinkingSwitchEnableFlag},
		Intensity: ThinkingIntensityConfig{Kind: ThinkingIntensityBudget, Field: "thinking_budget"},
	}, protocolcontract.TextWireChatCompletion, 16384)
	if err != nil {
		t.Fatal(err)
	}
	body := map[string]interface{}{}
	writeTextThinking(body, textThinkingPlan{Config: config, Level: "high"}, protocolcontract.TextWireChatCompletion, 16384)
	if body["enable_thinking"] != true || body["thinking_budget"] == nil {
		t.Fatalf("required enable flag lost when model cannot turn thinking off: %#v", body)
	}
}

func TestWriteTextThinkingPerDialect(t *testing.T) {
	tests := []struct {
		name   string
		preset string
		wire   string
		level  string
		body   map[string]interface{}
		want   map[string]interface{}
	}{
		{"openai chat effort", "openai-gpt5", protocolcontract.TextWireChatCompletion, "high", map[string]interface{}{},
			map[string]interface{}{"reasoning_effort": "high"}},
		{"openai max maps to xhigh", "openai-gpt5", protocolcontract.TextWireChatCompletion, "max", map[string]interface{}{},
			map[string]interface{}{"reasoning_effort": "xhigh"}},
		{"openai off sends none", "openai-gpt5", protocolcontract.TextWireChatCompletion, "off", map[string]interface{}{},
			map[string]interface{}{"reasoning_effort": "none"}},
		{"responses effort with summary", "openai-gpt5", protocolcontract.TextWireResponses, "low", map[string]interface{}{},
			map[string]interface{}{"reasoning": map[string]interface{}{"effort": "low", "summary": "auto"}}},
		{"claude adaptive", "claude-adaptive", protocolcontract.TextWireClaude, "medium", map[string]interface{}{"max_tokens": 8000},
			map[string]interface{}{"max_tokens": 8000, "thinking": map[string]interface{}{"type": "adaptive"}, "output_config": map[string]interface{}{"effort": "medium"}}},
		{"claude off omits thinking", "claude-adaptive", protocolcontract.TextWireClaude, "off", map[string]interface{}{"max_tokens": 8000},
			map[string]interface{}{"max_tokens": 8000}},
		{"claude budget raises max tokens", "claude-budget", protocolcontract.TextWireClaude, "low", map[string]interface{}{"max_tokens": 2000},
			map[string]interface{}{"max_tokens": 2000, "thinking": map[string]interface{}{"type": "enabled", "budget_tokens": 1024}}},
		{"gemini 3 level", "gemini-3-pro", thinkingWireGemini, "high", map[string]interface{}{},
			map[string]interface{}{"generationConfig": map[string]interface{}{"thinkingConfig": map[string]interface{}{"thinkingLevel": "high"}}}},
		{"gemini 2.5 off sends zero", "gemini-2.5", thinkingWireGemini, "off", map[string]interface{}{},
			map[string]interface{}{"generationConfig": map[string]interface{}{"thinkingConfig": map[string]interface{}{"thinkingBudget": 0}}}},
		{"gemini 2.5 budget ratio", "gemini-2.5", thinkingWireGemini, "medium", map[string]interface{}{"generationConfig": map[string]interface{}{"maxOutputTokens": 10000}},
			map[string]interface{}{"generationConfig": map[string]interface{}{"maxOutputTokens": 10000, "thinkingConfig": map[string]interface{}{"thinkingBudget": 4000}}}},
		{"deepseek enabled with effort", "deepseek", protocolcontract.TextWireChatCompletion, "max", map[string]interface{}{},
			map[string]interface{}{"thinking": map[string]interface{}{"type": "enabled"}, "reasoning_effort": "max"}},
		{"deepseek off", "deepseek", protocolcontract.TextWireChatCompletion, "off", map[string]interface{}{},
			map[string]interface{}{"thinking": map[string]interface{}{"type": "disabled"}}},
		{"qwen toggle on", "qwen-hybrid", protocolcontract.TextWireChatCompletion, "medium", map[string]interface{}{},
			map[string]interface{}{"enable_thinking": true}},
		{"qwen toggle off", "qwen-hybrid", protocolcontract.TextWireChatCompletion, "off", map[string]interface{}{},
			map[string]interface{}{"enable_thinking": false}},
		{"qwen budget", "qwen-budget", protocolcontract.TextWireChatCompletion, "high", map[string]interface{}{"max_tokens": 10000},
			map[string]interface{}{"max_tokens": 10000, "enable_thinking": true, "thinking_budget": 6000}},
		{"openrouter nested effort", "openrouter", protocolcontract.TextWireChatCompletion, "minimal", map[string]interface{}{},
			map[string]interface{}{"reasoning": map[string]interface{}{"effort": "minimal"}}},
		{"model suffix", "model-suffix", protocolcontract.TextWireChatCompletion, "medium", map[string]interface{}{"model": "glm-5"},
			map[string]interface{}{"model": "glm-5-thinking"}},
		{"model suffix off keeps name", "model-suffix", protocolcontract.TextWireChatCompletion, "off", map[string]interface{}{"model": "glm-5"},
			map[string]interface{}{"model": "glm-5"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			plan := textThinkingPlan{Config: mustThinkingPreset(t, tt.preset, tt.wire), Level: tt.level}
			enabled := writeTextThinking(tt.body, plan, tt.wire, 16384)
			if enabled != (tt.level != ThinkingLevelOff) {
				t.Fatalf("enabled = %v for level %s", enabled, tt.level)
			}
			if !reflect.DeepEqual(normalizeJSONForCompare(t, tt.body), normalizeJSONForCompare(t, tt.want)) {
				t.Fatalf("body = %#v\nwant %#v", tt.body, tt.want)
			}
		})
	}
}

func TestApplyTextThinkingClaudeRemovesSamplingControls(t *testing.T) {
	for _, request := range []string{"auto", "high", "off"} {
		t.Run(request, func(t *testing.T) {
			body := map[string]interface{}{"model": "claude-test", "max_tokens": 8000, "temperature": 0.7, "top_p": 0.98, "top_k": 10}
			input := mtdadaGenerationInput{
				Config:      providerConfig{CapabilityConfig: &ModelCapabilityConfig{Text: &TextCapabilityConfig{Thinking: mustThinkingPreset(t, "claude-adaptive", protocolcontract.TextWireClaude)}}},
				TextOptions: mtdadaTextOptions{ThinkingLevel: request},
			}
			applyTextThinking(body, input, protocolcontract.TextWireClaude)
			for _, field := range []string{"temperature", "top_p", "top_k"} {
				if _, exists := body[field]; exists {
					t.Fatalf("%s survived Claude request preparation: %#v", field, body)
				}
			}
			if body["model"] != "claude-test" || body["max_tokens"] != 8000 {
				t.Fatalf("unrelated request fields changed: %#v", body)
			}
			if request == "auto" {
				if _, exists := body["thinking"]; exists {
					t.Fatalf("model default should omit thinking: %#v", body)
				}
			} else {
				effort := "high"
				if request == "off" {
					effort = "low"
				}
				if body["thinking"].(map[string]interface{})["type"] != "adaptive" || body["output_config"].(map[string]interface{})["effort"] != effort {
					t.Fatalf("adaptive intent not normalized: %#v", body)
				}
			}
		})
	}
}

func normalizeJSONForCompare(t *testing.T, value interface{}) interface{} {
	t.Helper()
	encoded, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var decoded interface{}
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatal(err)
	}
	return decoded
}

// 未声明思考能力时开 = medium；关闭时 Claude 显式 disabled，其他协议不发参数。
func TestApplyTextThinkingLegacyFallback(t *testing.T) {
	on := mtdadaGenerationInput{TextOptions: mtdadaTextOptions{ThinkingLevel: "high"}}
	body := map[string]interface{}{}
	if !applyTextThinking(body, on, protocolcontract.TextWireChatCompletion) || body["reasoning_effort"] != "medium" {
		t.Fatalf("legacy chat thinking = %#v", body)
	}
	body = map[string]interface{}{}
	if applyTextThinking(body, mtdadaGenerationInput{}, protocolcontract.TextWireChatCompletion) || len(body) != 0 {
		t.Fatalf("default request must not send thinking: %#v", body)
	}
	body = map[string]interface{}{}
	if applyTextThinking(body, on, thinkingWireGemini) || len(body) != 0 {
		t.Fatalf("undeclared gemini must not send thinking: %#v", body)
	}
	body = map[string]interface{}{"max_tokens": 4096}
	applyTextThinking(body, on, protocolcontract.TextWireClaude)
	thinking, _ := body["thinking"].(map[string]interface{})
	if thinking["type"] != "enabled" || thinking["budget_tokens"] != 1024 {
		t.Fatalf("legacy claude thinking = %#v", body)
	}
	for _, level := range []string{"", "auto", "off"} {
		body = map[string]interface{}{"max_tokens": 4096}
		input := mtdadaGenerationInput{TextOptions: mtdadaTextOptions{ThinkingLevel: level}}
		if applyTextThinking(body, input, protocolcontract.TextWireClaude) {
			t.Fatalf("legacy claude %q must disable thinking", level)
		}
		want := map[string]interface{}{"max_tokens": 4096, "thinking": map[string]interface{}{"type": "disabled"}}
		if !reflect.DeepEqual(body, want) {
			t.Fatalf("legacy claude %q = %#v, want %#v", level, body, want)
		}
	}
}

func TestSystemTextThinkingSurvivesAdmissionAndProviderResolution(t *testing.T) {
	profile := &ModelCapabilityConfig{Version: 1, Text: &TextCapabilityConfig{
		ContextWindowTokens: 128000, MaxOutputTokens: 16384,
		References: TextReferenceConfig{PromptMaxChars: 32000},
		Thinking:   mustThinkingPreset(t, "deepseek", protocolcontract.TextWireChatCompletion),
	}}
	svc, db, channel, channelModel := createSystemChannelSelectionFixture(t, "text", model.ChannelInterfaceChatCompletion, profile, []model.ChannelModelPriceTier{
		newSelectionPriceTier("text-tier", `{}`, "provider-text", "fixed_request"),
	})
	// A public literal address needs neither DNS nor an upstream connection.
	if err := db.Model(&channel).Update("base_url", "https://8.8.8.8/v1").Error; err != nil {
		t.Fatal(err)
	}
	input, err := svc.resolveSystemChannelModelSelection(testGroupAccess(svc), map[string]any{
		"mode": "text", "prompt": "test", "textOptions": map[string]any{"thinkingLevel": "max"},
		"config": map[string]any{"channelId": channel.ID, "model": channelModel.ModelKey,
			"capabilityConfig": &ModelCapabilityConfig{Text: &TextCapabilityConfig{Thinking: legacyTextThinkingConfig(protocolcontract.TextWireChatCompletion)}},
		},
	}, "mtdada_text", "")
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	var taskInput mtdadaGenerationInput
	if err := json.Unmarshal(encoded, &taskInput); err != nil {
		t.Fatal(err)
	}
	if taskInput.Config.CapabilityConfig != nil {
		t.Fatal("admission must discard caller capability config")
	}
	resolved, err := svc.resolveProviderConfig(taskInput.Config, nil)
	if err != nil {
		t.Fatal(err)
	}
	taskInput.Config = resolved
	body := map[string]interface{}{}
	applyTextThinking(body, taskInput, protocolcontract.TextWireChatCompletion)
	if body["reasoning_effort"] != "max" || body["thinking"].(map[string]interface{})["type"] != "enabled" {
		t.Fatalf("explicit max lost after provider resolution: %#v", body)
	}
	spoofed := taskInput.Config
	spoofed.CapabilityConfig = &ModelCapabilityConfig{Text: &TextCapabilityConfig{Thinking: legacyTextThinkingConfig(protocolcontract.TextWireChatCompletion)}}
	resolved, err = svc.resolveProviderConfig(spoofed, nil)
	if err != nil || resolved.CapabilityConfig.Text.Thinking.Preset != "deepseek" {
		t.Fatalf("runtime failed to replace caller capability with server contract: %v", err)
	}
	if err := db.Model(&channelModel).Update("capability_config_json", `{}`).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.resolveProviderConfig(taskInput.Config, nil); err == nil {
		t.Fatal("invalid server text capability must fail closed, not fall back to medium")
	}
}
