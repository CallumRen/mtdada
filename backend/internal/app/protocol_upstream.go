package app

const (
	upstreamOfficial = "official"
	upstreamRelay    = "relay"
)

func protocolUpstreamKind(pluginID, source string) string {
	if isBuiltInPluginSource(source) {
		switch pluginID {
		case "dashscope-happywan-video", "dashscope-minimax-video", "dashscope-qwen-image", "dashscope-qwen-native", "dashscope-wan-video", "dashscope-wan3-video", "dashscope-wanx-image", "dashscope-vidu-image", "dashscope-kling-video",
			"kling-image", "kling-v4-official", "kling-video",
			"minimax-h3-image", "minimax-hailuo-video-v2", "minimax-image", "minimax-speech", "minimax-text-native",
			"openai-audio", "openai-chat-completions", "openai-images", "openai-responses", "openai-videos",
			"volcengine-ark-agent-plan-seedance", "volcengine-ark-agent-plan-seedream", "volcengine-ark-audio", "volcengine-ark-seedance", "volcengine-ark-seedance-25", "volcengine-ark-seedream", "volcengine-jimeng-image", "volcengine-jimeng-video":
			return upstreamOfficial
		}
	}
	return upstreamRelay
}
