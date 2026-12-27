package app

import (
	"context"
	"os"
	"strings"

	"mtdada/backend/internal/agent/mtdadaagent"
	agentruntime "mtdada/backend/internal/agent/runtime"
)

// These aliases keep the app coordinator's request shape stable while the
// process lifecycle and loopback bridge live in internal/agent/runtime.
type cloudAgentPiBridge = agentruntime.Bridge

type cloudAgentPiProcessRequest struct {
	BridgeURL     string           `json:"bridgeURL"`
	BridgeToken   string           `json:"bridgeToken"`
	SessionJSONL  string           `json:"sessionJSONL,omitempty"`
	SessionId     string           `json:"sessionId,omitempty"`
	UserId        string           `json:"userId,omitempty"`
	MtdadaId      string           `json:"mtdadaId,omitempty"`
	RunId         string           `json:"runId,omitempty"`
	Prompt        string           `json:"prompt"`
	SystemPrompt  string           `json:"systemPrompt"`
	EnabledSkills []map[string]any `json:"enabledSkills,omitempty"`
	Profile       map[string]any   `json:"profile,omitempty"`
	Features      map[string]any   `json:"features,omitempty"`
	Tools         []map[string]any `json:"tools"`
	Compaction    map[string]any   `json:"compaction,omitempty"`
	Permissions   map[string]any   `json:"permissions,omitempty"`
	Model         map[string]any   `json:"model"`
}

func runCloudAgentPi(ctx context.Context, request cloudAgentPiProcessRequest, bridge cloudAgentPiBridge) error {
	runtimeRequest := agentruntime.ProcessRequest{
		BridgeURL: request.BridgeURL, BridgeToken: request.BridgeToken,
		SessionJSONL: request.SessionJSONL,
		SessionID:    request.SessionId, UserID: request.UserId, MtdadaID: request.MtdadaId, RunID: request.RunId,
		Prompt: request.Prompt, SystemPrompt: request.SystemPrompt,
		EnabledSkills: request.EnabledSkills, Profile: request.Profile,
		Features: request.Features, Tools: request.Tools,
		Compaction: request.Compaction, Permissions: request.Permissions, Model: request.Model,
	}
	if endpoint := strings.TrimSpace(os.Getenv("MTDADA_AGENT_URL")); endpoint != "" {
		return mtdadaagent.Run(ctx, endpoint, os.Getenv("MTDADA_AGENT_TOKEN"), os.Getenv("MTDADA_AGENT_BRIDGE_HOST"), runtimeRequest, agentruntime.Bridge(bridge))
	}
	return agentruntime.Run(ctx, runtimeRequest, agentruntime.Bridge(bridge))
}
