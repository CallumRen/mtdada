package app

import "mtdada/backend/internal/mtdada/capability"

// Mtdada capabilities are registered once at the mtdada domain boundary. Agent
// tools, creation, media and state projection all consume this registry; there
// is no Agent-only node allow-list to keep in sync.
type cloudAgentNodeCapability = capability.Descriptor

type CloudAgentCapabilitySet struct {
	Version string
	Hash    string
	Nodes   []string
}

const cloudAgentCapabilitySetVersion = capability.SetVersion

var mtdadaCapabilityRegistry = capability.BuiltinRegistry()

func cloudAgentNodeCapabilityForType(nodeType string) (cloudAgentNodeCapability, bool) {
	return mtdadaCapabilityRegistry.Resolve(nodeType)
}

// cloudAgentNodeCapabilityForNode 按画布节点本身解析能力：角色卡等 workflowKind 变体
// 优先于底层类型。凡是手里有真实节点（读取、连线、引用、更新）的调用方都应使用它；
// 只有 add_node 这类按类型名创建的入口才使用 cloudAgentNodeCapabilityForType。
func cloudAgentNodeCapabilityForNode(node map[string]any) (cloudAgentNodeCapability, bool) {
	meta, _ := node["metadata"].(map[string]any)
	return mtdadaCapabilityRegistry.ResolveNode(stringValue(node["type"]), stringValue(meta["workflowKind"]))
}

func cloudAgentNodeTypeNames() []string { return mtdadaCapabilityRegistry.Types() }

func cloudAgentGenerationModeNames() []string {
	modes := make([]string, 0)
	for _, mode := range mtdadaCapabilityRegistry.GenerationModeNames() {
		if cloudAgentGenerationModeSupported(mode) {
			modes = append(modes, mode)
		}
	}
	return modes
}

func cloudAgentGenerationModeSupported(mode string) bool {
	_, implemented := cloudAgentGenerationAdapters[mode]
	return implemented && mtdadaCapabilityRegistry.SupportsGenerationMode(mode)
}

func cloudAgentNodeCapabilityForGenerationMode(mode string) (cloudAgentNodeCapability, bool) {
	return mtdadaCapabilityRegistry.ResolveGenerationMode(mode)
}

func cloudAgentCapabilitySetHash() string { return mtdadaCapabilityRegistry.Hash() }

func CloudAgentCapabilitySetInfo() CloudAgentCapabilitySet {
	return CloudAgentCapabilitySet{Version: cloudAgentCapabilitySetVersion, Hash: cloudAgentCapabilitySetHash(), Nodes: cloudAgentNodeTypeNames()}
}
