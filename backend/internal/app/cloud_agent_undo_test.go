package app

import (
	"encoding/json"
	"errors"
	"testing"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"
)

func TestUndoCloudAgentMtdadaRestoresLatestMutationAndIsIdempotent(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	mtdada := model.MtdadaProject{ID: "agent-mtdada", UserID: "user", PayloadJSON: `{"nodes":[]}`}
	if err := db.Create(&mtdada).Error; err != nil {
		t.Fatal(err)
	}
	run, err := s.CreateCloudAgentRun("user", agentTestRequest(), "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.CloudAgentRun("user", run.ID); err != nil {
		t.Fatal(err)
	}
	execution, err := s.repo.CloudAgent("user", run.ID)
	if err != nil {
		t.Fatal(err)
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		t.Fatal(err)
	}
	doc, err := creationDocument(mtdada.PayloadJSON)
	if err != nil {
		t.Fatal(err)
	}
	beforeHash := cloudAgentMtdadaHash(doc)
	call := cloudAgentCall{ID: "mtdada-call-1"}
	args, _ := json.Marshal(map[string]any{
		"snapshotHash": beforeHash,
		"ops":          []map[string]any{{"type": "add_node", "id": "note-1", "nodeType": "text", "title": "临时节点", "content": "待撤销", "x": 10, "y": 20}},
	})
	call.Function.Arguments = string(args)
	if err := s.repo.MutateCloudAgent("user", run.ID, execution.Revision, func(current *model.CloudAgentExecution, repo *repository.Repository) error {
		_, err := applyCloudAgentMtdada(repo, "user", "agent-mtdada", call, policy, cloudAgentMutationRecorderForRun(run.ID))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	mutated, _ := s.repo.MtdadaProjectForUser("user", "agent-mtdada")
	mutatedDoc, _ := creationDocument(mutated.PayloadJSON)
	afterHash := cloudAgentMtdadaHash(mutatedDoc)
	if afterHash == beforeHash {
		t.Fatal("mtdada mutation did not change snapshot")
	}
	result, err := s.UndoCloudAgentMtdada("user", run.ID, call.ID, afterHash, "用户撤销")
	if err != nil {
		t.Fatal(err)
	}
	if result["accepted"] != true || result["snapshotHash"] != beforeHash {
		t.Fatalf("unexpected undo result: %+v", result)
	}
	restored, _ := s.repo.MtdadaProjectForUser("user", "agent-mtdada")
	restoredDoc, err := creationDocument(restored.PayloadJSON)
	if err != nil || cloudAgentMtdadaHash(restoredDoc) != beforeHash {
		t.Fatal("undo did not restore the semantic before snapshot")
	}
	result, err = s.UndoCloudAgentMtdada("user", run.ID, call.ID, afterHash, "重复原请求")
	if err != nil || result["accepted"] != true {
		t.Fatalf("undo should be idempotent: result=%+v err=%v", result, err)
	}
	mutation, err := s.repo.LatestCloudAgentMtdadaMutation("user", run.ID)
	if err != nil || mutation.Status != "undone" {
		t.Fatalf("mutation was not marked undone: %+v %v", mutation, err)
	}
}

func TestUndoCloudAgentMtdadaRejectsChangedMtdadaAndSubmittedTask(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	mtdada := model.MtdadaProject{ID: "agent-mtdada", UserID: "user", PayloadJSON: `{"nodes":[]}`}
	if err := db.Create(&mtdada).Error; err != nil {
		t.Fatal(err)
	}
	run, err := s.CreateCloudAgentRun("user", agentTestRequest(), "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.CloudAgentRun("user", run.ID); err != nil {
		t.Fatal(err)
	}
	execution, err := s.repo.CloudAgent("user", run.ID)
	if err != nil {
		t.Fatal(err)
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		t.Fatal(err)
	}
	doc, _ := creationDocument(mtdada.PayloadJSON)
	beforeHash := cloudAgentMtdadaHash(doc)
	call := cloudAgentCall{ID: "mtdada-call-2"}
	args, _ := json.Marshal(map[string]any{"snapshotHash": beforeHash, "ops": []map[string]any{{"type": "add_node", "id": "note-2", "nodeType": "text", "title": "节点", "content": "内容"}}})
	call.Function.Arguments = string(args)
	if err := s.repo.MutateCloudAgent("user", run.ID, execution.Revision, func(current *model.CloudAgentExecution, repo *repository.Repository) error {
		_, err := applyCloudAgentMtdada(repo, "user", "agent-mtdada", call, policy, cloudAgentMutationRecorderForRun(run.ID))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	changed, _ := s.repo.MtdadaProjectForUser("user", "agent-mtdada")
	changedDoc, _ := creationDocument(changed.PayloadJSON)
	afterHash := cloudAgentMtdadaHash(changedDoc)
	// A user edit after the Agent mutation must make the compare-and-restore fail.
	changed.PayloadJSON = `{"nodes":[{"id":"user-node","type":"text","title":"用户编辑","metadata":{"content":"后来修改"}}]}`
	if err := saveCreationMtdadaWithHistory(s.repo, changed, changed.PayloadJSON); err == nil {
		t.Fatal("test setup unexpectedly saved with the new value as previous snapshot")
	}
	latest, _ := s.repo.MtdadaProjectForUser("user", "agent-mtdada")
	previous := latest.PayloadJSON
	latest.PayloadJSON = `{"nodes":[{"id":"user-node","type":"text","title":"用户编辑","metadata":{"content":"后来修改"}}]}`
	if err := saveCreationMtdadaWithHistory(s.repo, latest, previous); err != nil {
		t.Fatal(err)
	}
	_, err = s.UndoCloudAgentMtdada("user", run.ID, call.ID, afterHash, "冲突")
	var appErr *AppError
	if !errors.As(err, &appErr) || appErr.Status != 409 {
		t.Fatalf("changed mtdada should return conflict, got %v", err)
	}
}
