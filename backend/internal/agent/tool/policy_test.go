package tool

import (
	"reflect"
	"sort"
	"testing"
)

// 迁移前散落在 app 包里的分类表，逐字抄录用于证明注册表推导结果等价。
var (
	legacyWrite      = []string{"mtdada_apply_ops", "mtdada_arrange_nodes", "generate_media", "image_layer_split", "mtdada_create_storyboard", "mtdada_edit_storyboard", "mtdada_edit_batch_table", "mtdada_create_character", "previs_scene_create", "previs_apply_patch", "drama_adopt_mtdada_media", "generate_media_batch", "mtdada_build_board"}
	legacyCacheable  = []string{"agent_profile_read", "admin_channel_read", "mtdada_get_state", "mtdada_read_storyboard", "previs_scene_read", "skill_read_file", "model_list", "drama_model_list"}
	legacyReadOnly   = []string{"agent_profile_read", "mtdada_get_state", "mtdada_read_text", "mtdada_read_storyboard", "previs_scene_read", "mtdada_read_batch_table", "mtdada_list_node_types", "skill_read_file", "skill_search", "skill_market_search", "model_list", "task_get", "drama_get_context", "mtdada_preflight"}
	legacyMtdadaRev  = []string{"mtdada_get_state", "mtdada_read_text", "mtdada_read_storyboard", "previs_scene_read"}
	legacyOffsetNorm = []string{"skill_read_file", "mtdada_get_state", "mtdada_read_text", "mtdada_read_storyboard", "mtdada_read_batch_table"}
	legacyMedia      = []string{"generate_media", "image_layer_split", "generate_media_batch"}
)

func pick(pred func(Policy) bool) []string {
	out := []string{}
	for _, name := range Names() {
		if pred(Of(name)) {
			out = append(out, name)
		}
	}
	return out
}

func sorted(in []string) []string {
	out := append([]string(nil), in...)
	sort.Strings(out)
	return out
}

func TestRegistryMatchesLegacyClassification(t *testing.T) {
	cases := []struct {
		name string
		want []string
		pred func(Policy) bool
	}{
		{"write", append(append([]string{}, legacyWrite...), MCPCallTool, BridgeSubmitJob, BridgeCancelJob, DramaShotUpdate, DramaSettingsUpdate, DramaProjectCreate, DramaEpisodeCreate, DramaChapterUpdate, WorkspaceMtdadaCreate, WorkspaceFormAction, AdminChannelUpdate), Policy.Write},
		{"cacheable", legacyCacheable, func(p Policy) bool { return p.Cacheable }},
		{"readOnly", append(append([]string{}, legacyReadOnly...), MemorySearch, MCPListTools, BridgeListDevices, BridgeListCapabilities, BridgeGetJob, DramaShotRead, DramaStudioRead, DramaModelList, DramaChapterRead, WorkspaceRead, AdminChannelRead), Policy.ReadOnly},
		{"mtdadaRevision", legacyMtdadaRev, func(p Policy) bool { return p.CacheScope == CacheMtdadaRevision }},
		{"offsetDefaults", legacyOffsetNorm, func(p Policy) bool { return len(p.OffsetDefaults) > 0 }},
		{"media", legacyMedia, Policy.Media},
	}
	for _, tc := range cases {
		if got := pick(tc.pred); !reflect.DeepEqual(got, sorted(tc.want)) {
			t.Errorf("%s: got %v want %v", tc.name, got, sorted(tc.want))
		}
	}
}

func TestCacheableToolsAreReadOnly(t *testing.T) {
	for _, name := range Names() {
		p := Of(name)
		if p.Cacheable && !p.ReadOnly() {
			t.Errorf("%s 可缓存但不是只读工具", name)
		}
	}
}
