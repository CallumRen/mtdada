package bailian

import (
	"net/url"
	"strings"

	"mtdada/backend/internal/provider"
)

// Discovery 阿里云百炼插件
type Discovery struct{}

// New 创建百炼插件实例
func New() *Discovery {
	return &Discovery{}
}

// GetProviderID 返回服务商标识
func (d *Discovery) GetProviderID() string {
	return "bailian"
}

// Match 判断是否匹配阿里云百炼
func (d *Discovery) Match(baseURL string, headers map[string]string) bool {
	parsed, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	dashscopeHost := host == "dashscope.aliyuncs.com" || strings.HasSuffix(host, ".dashscope.aliyuncs.com") || (strings.HasPrefix(host, "dashscope-") && strings.HasSuffix(host, ".aliyuncs.com"))
	return dashscopeHost || host == "maas.aliyuncs.com" || strings.HasSuffix(host, ".maas.aliyuncs.com")
}

// AdditionalModels 只返回百炼标准 /models 未暴露的补充目录。
func (d *Discovery) AdditionalModels(config provider.DiscoveryConfig) []provider.Model {
	models := []provider.Model{
		catalogModel("wan2.7-t2v-2026-06-12", "万相 2.7 文生视频", "video", "dashscope-wan-video", "text_to_video"),
		catalogModel("wan2.7-i2v-2026-04-25", "万相 2.7 图生视频", "video", "dashscope-wan-video", "image_to_video"),
		catalogModel("wan2.7-r2v-2026-06-12", "万相 2.7 参考视频生成", "video", "dashscope-wan-video", "reference_to_video"),
		catalogModel("qwen-image-3.0-pro", "千问图像 3.0 Pro", "image", "dashscope-qwen-image"),
		catalogModel("wan2.7-image-pro", "万相图像 2.7 Pro", "image", "dashscope-qwen-image"),
	}
	if config.Region != "" && config.Region != "cn-beijing" {
		return models
	}

	for _, item := range []struct{ id, name string }{
		{"vidu/vidu-image_reference2image", "Vidu Image"},
		{"vidu/vidu-image-pro_reference2image", "Vidu Image Pro"},
		{"vidu/vidu-image-lite_reference2image", "Vidu Image Lite"},
		{"vidu/viduq3.1-fast_reference2image", "Vidu Q3.1 Fast"},
		{"vidu/viduq3-fast_reference2image", "Vidu Q3 Fast"},
		{"vidu/viduq2-pro_reference2image", "Vidu Q2 Pro"},
		{"vidu/viduq2-fast_reference2image", "Vidu Q2 Fast"},
		{"vidu/vidu-i2.5-fos_reference2image", "Vidu i2.5 Fos"},
		{"vidu/vidu-i2.5-solis_reference2image", "Vidu i2.5 Solis"},
	} {
		models = append(models, catalogModel(item.id, item.name, "image", "dashscope-vidu-image", "text_to_image", "image_to_image"))
	}
	for _, item := range []struct{ id, name, duration, resolution string }{
		{"kling/kling-v3-video-generation", "可灵 V3", "3-15s", "720P-4K"},
		{"kling/kling-v3-omni-video-generation", "可灵 V3 Omni", "3-15s", "720P-4K"},
		{"kling/kling-v3-turbo-video-generation", "可灵 V3 Turbo", "3-15s", "720P-1080P"},
		{"kling/kling-v4-video-generation", "可灵 V4", "3-30s", "720P-4K"},
		{"kling/kling-v4-flash-video-generation", "可灵 V4 Flash", "3-20s", "720P"},
		{"kling/kling-v4.5-preview-video-generation", "可灵 V4.5 Preview", "3-45s", "480P-1080P"},
		{"kling/kling-v4-omni-reference-video-generation", "可灵 V4 Omni", "3-30s", "720P-4K"},
		{"kling/kling-v4-flash-omni-reference-video-generation", "可灵 V4 Flash Omni", "3-20s", "720P"},
	} {
		modes := []string{"text_to_video", "image_to_video"}
		if strings.Contains(item.id, "-omni-") {
			modes = append(modes, "reference_to_video", "video_edit")
		}
		m := catalogModel(item.id, item.name, "video", "dashscope-kling-video", modes...)
		m.Metadata["duration"] = item.duration
		m.Metadata["resolution"] = item.resolution
		models = append(models, m)
	}
	return models
}

// GetMetadata 返回插件元数据
func (d *Discovery) GetMetadata() provider.ProviderMetadata {
	return provider.ProviderMetadata{
		Name:             "bailian",
		Version:          "1.0.0",
		Description:      "Alibaba Cloud Bailian (DashScope) extended model discovery",
		Author:           "mtdada",
		SupportedRegions: []string{"cn-beijing", "ap-southeast-1", "us-east-1"},
	}
}

func catalogModel(id, name, capability, protocol string, modes ...string) provider.Model {
	path := "/api/v1/services/aigc/image-generation/generation"
	if capability == "video" {
		path = "/api/v1/services/aigc/video-generation/video-synthesis"
	}
	metadata := map[string]any{"source": "extended", "model_type": capability + "_generation", "protocol": protocol}
	if len(modes) == 1 {
		metadata["generation_mode"] = modes[0]
	} else if len(modes) > 1 {
		metadata["generation_modes"] = modes
	}
	return provider.Model{
		ID: id, DisplayName: name, Provider: "bailian", Capability: []string{capability}, SupportedEndpointTypes: []string{capability},
		APIPath: path, Metadata: metadata,
	}
}
