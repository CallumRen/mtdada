package mtdada

import (
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"mtdada/backend/internal/kernel"
	"mtdada/backend/internal/model"
)

func TestMtdadaEditLeaseOwnershipAndExpiry(t *testing.T) {
	svc := newMtdadaOperationTestService(t)
	if err := svc.repo.Create(&model.MtdadaProject{ID: "mtdada", UserID: "user", PayloadJSON: `{"nodes":[],"connections":[]}`}); err != nil {
		t.Fatal(err)
	}
	change := func(session, token, action string) (map[string]any, error) {
		return svc.ChangeUserMtdadaEditLease("user", "mtdada", MtdadaEditLeaseRequest{MtdadaEditProof: model.MtdadaEditProof{NodeID: "node", SessionID: session, Token: token}, Action: action})
	}
	first, err := change("browser-a", "", "acquire")
	if err != nil {
		t.Fatal(err)
	}
	token := first["token"].(string)
	lease := first["lease"].(*model.MtdadaEditLease)
	if ttl := lease.ExpiresAt.Sub(first["serverTime"].(time.Time)); ttl != 30*time.Second {
		t.Fatalf("ttl = %s", ttl)
	}
	if _, err := change("browser-b", "", "acquire"); err == nil {
		t.Fatal("concurrent acquisition accepted")
	}
	if _, err := change("browser-a", "wrong", "renew"); err == nil {
		t.Fatal("wrong token renewed")
	}
	if _, err := change("browser-a", token, "renew"); err != nil {
		t.Fatal(err)
	}
	status, err := svc.UserMtdadaSyncStatus("user", "mtdada")
	if err != nil || len(status.Leases) != 1 {
		t.Fatalf("status = %+v, %v", status, err)
	}
	encoded, _ := json.Marshal(status)
	var exposed map[string]any
	_ = json.Unmarshal(encoded, &exposed)
	if _, present := exposed["leases"].([]any)[0].(map[string]any)["token"]; present {
		t.Fatal("status exposes token")
	}
	if _, err := svc.UserMtdadaSyncStatus("other-user", "mtdada"); err == nil {
		t.Fatal("status exposed to another owner")
	}
	if _, err := svc.ChangeUserMtdadaEditLease("other-user", "mtdada", MtdadaEditLeaseRequest{MtdadaEditProof: model.MtdadaEditProof{NodeID: "node", SessionID: "other"}, Action: "acquire"}); err == nil {
		t.Fatal("other owner acquired")
	}
	lease.ExpiresAt = time.Now().Add(-time.Second)
	if err := svc.repo.Save(lease); err != nil {
		t.Fatal(err)
	}
	second, err := change("browser-b", "", "acquire")
	if err != nil {
		t.Fatal(err)
	}
	if second["token"] == token {
		t.Fatal("expired token reused")
	}
	for _, action := range []string{"release", "renew", "acquire"} {
		if _, err := change("browser-a", token, action); err == nil {
			t.Fatalf("stale owner %s accepted", action)
		}
	}
	if _, err := change("browser-b", second["token"].(string), "release"); err != nil {
		t.Fatal(err)
	}
	status, _ = svc.UserMtdadaSyncStatus("user", "mtdada")
	if len(status.Leases) != 0 {
		t.Fatal("released lease remains active")
	}
}

func TestMtdadaSyncStatusIncludesAgentControlFieldsOnly(t *testing.T) {
	svc := newMtdadaOperationTestService(t)
	for _, record := range []any{
		&model.MtdadaProject{ID: "mtdada", UserID: "user", Revision: 3},
		&model.Task{ID: "agent", UserID: "user", ProjectID: "mtdada", Operation: "cloud_agent", Status: model.TaskStatusTextReplay, InputJSON: `{"private":"root body"}`},
		&model.CloudAgentExecution{ID: "agent", UserID: "user", MtdadaID: "mtdada", Status: "cancelled", CleanupPending: true, StateJSON: `{"private":"transcript"}`},
	} {
		if err := svc.repo.Create(record); err != nil {
			t.Fatal(err)
		}
	}
	status, err := svc.UserMtdadaSyncStatus("user", "mtdada")
	if err != nil || status.Agent == nil || status.Agent.RunID != "agent" || !status.Agent.CleanupPending || status.Revision != 3 {
		t.Fatalf("missing cleanup occupancy: %+v %v", status, err)
	}
	encoded, err := json.Marshal(status.Agent)
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(encoded, &fields); err != nil || len(fields) != 3 {
		t.Fatalf("unexpected exposed fields: %s %v", encoded, err)
	}
	if _, err := svc.UserMtdadaSyncStatus("other-user", "mtdada"); err == nil {
		t.Fatal("Agent status leaked across users")
	}
	execution, err := svc.repo.CloudAgent("user", "agent")
	if err != nil {
		t.Fatal(err)
	}
	execution.CleanupPending = false
	if err := svc.repo.Save(execution); err != nil {
		t.Fatal(err)
	}
	status, err = svc.UserMtdadaSyncStatus("user", "mtdada")
	if err != nil || status.Agent != nil {
		t.Fatalf("completed cleanup did not clear occupancy: %+v %v", status.Agent, err)
	}
}

func TestMtdadaEditLeaseGuardsTextButAllowsResultsAndReceiptReplay(t *testing.T) {
	svc := newMtdadaOperationTestService(t)
	if err := svc.repo.Create(&model.MtdadaProject{ID: "mtdada", UserID: "user", PayloadJSON: `{"nodes":[{"id":"node","type":"video","title":"original","position":{"x":0,"y":0},"metadata":{"prompt":"prompt","content":"","generationTaskId":"original-task"}}],"connections":[]}`}); err != nil {
		t.Fatal(err)
	}
	grant, err := svc.ChangeUserMtdadaEditLease("user", "mtdada", MtdadaEditLeaseRequest{MtdadaEditProof: model.MtdadaEditProof{NodeID: "node", SessionID: "a"}, Action: "acquire"})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.repo.Create(&model.Resource{ID: "video", UserID: "user", Kind: "video", Status: model.ResourceStatusReady}); err != nil {
		t.Fatal(err)
	}
	if err := svc.repo.Create(&model.Asset{ID: "video-asset", UserID: "user", Kind: "video", PayloadJSON: `{"storageKey":"resource:video"}`}); err != nil {
		t.Fatal(err)
	}
	proof := model.MtdadaEditProof{NodeID: "node", SessionID: "a", Token: grant["token"].(string)}
	request := func(id, field, before, after string) MtdadaOperationsRequest {
		return MtdadaOperationsRequest{MutationID: id, Operations: []MtdadaOperation{{Type: "patch_node", ID: "node", Patch: map[string]json.RawMessage{field: json.RawMessage(after)}, Before: map[string]json.RawMessage{field: json.RawMessage(before)}}}}
	}
	assertConflict := func(err error) {
		t.Helper()
		var appErr *kernel.AppError
		if !errors.As(err, &appErr) || appErr.Status != http.StatusConflict {
			t.Fatalf("expected conflict, got %v", err)
		}
	}
	text := request("text", "title", `"original"`, `"changed"`)
	_, err = svc.ApplyUserMtdadaOperations("user", "mtdada", text)
	assertConflict(err)
	assertConflict(svc.DeleteUserMtdadaProject("user", "mtdada"))
	for _, req := range []MtdadaOperationsRequest{
		request("move", "position.x", `0`, `10`),
		request("asset", "metadata.assetId", `null`, `"video-asset"`),
		request("result", "metadata.content", `""`, `"resource:video"`),
		request("progress", "metadata.progress", `null`, `80`),
	} {
		if _, err := svc.ApplyUserMtdadaOperations("user", "mtdada", req); err != nil {
			t.Fatal(err)
		}
	}
	text.EditProofs = []model.MtdadaEditProof{proof}
	first, err := svc.ApplyUserMtdadaOperations("user", "mtdada", text)
	if err != nil {
		t.Fatal(err)
	}
	lease := grant["lease"].(*model.MtdadaEditLease)
	lease.ExpiresAt = time.Now().Add(-time.Second)
	if err := svc.repo.Save(lease); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.ChangeUserMtdadaEditLease("user", "mtdada", MtdadaEditLeaseRequest{MtdadaEditProof: model.MtdadaEditProof{NodeID: "node", SessionID: "b"}, Action: "acquire"}); err != nil {
		t.Fatal(err)
	}
	replayed, err := svc.ApplyUserMtdadaOperations("user", "mtdada", text)
	if err != nil || replayed.Revision != first.Revision {
		t.Fatalf("receipt replay = %+v, %v", replayed, err)
	}
	stale := request("stale", "title", `"changed"`, `"lost update"`)
	stale.EditProofs = []model.MtdadaEditProof{proof}
	_, err = svc.ApplyUserMtdadaOperations("user", "mtdada", stale)
	assertConflict(err)
	stored, err := svc.repo.MtdadaProjectForUser("user", "mtdada")
	if err != nil {
		t.Fatal(err)
	}
	var snapshot map[string]any
	if err := json.Unmarshal([]byte(stored.PayloadJSON), &snapshot); err != nil {
		t.Fatal(err)
	}
	snapshot["id"], snapshot["revision"] = "mtdada", stored.Revision
	raw, _ := json.Marshal(snapshot)
	_, err = svc.UpsertUserMtdadaProject("user", raw)
	// An unchanged snapshot is allowed, but it cannot erase an editing node.
	if err != nil {
		t.Fatal(err)
	}
	stored, _ = svc.repo.MtdadaProjectForUser("user", "mtdada")
	snapshot["revision"] = stored.Revision
	snapshot["nodes"].([]any)[0].(map[string]any)["title"] = "unproved overwrite"
	raw, _ = json.Marshal(snapshot)
	_, err = svc.UpsertUserMtdadaProject("user", raw)
	assertConflict(err)
	snapshot["nodes"] = []any{}
	raw, _ = json.Marshal(snapshot)
	_, err = svc.UpsertUserMtdadaProject("user", raw)
	assertConflict(err)
}
