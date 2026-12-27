package app

import (
	"encoding/json"
	"errors"
	"testing"

	"gorm.io/gorm"

	"mtdada/backend/internal/model"
)

func TestCloudAgentMtdadaHashIgnoresNodeTimestamps(t *testing.T) {
	plain := map[string]any{"nodes": []any{layoutNode("text-1", "text", 0, 0)}, "connections": []any{}}
	if got, want := cloudAgentMtdadaHash(plain), creationHash(plain); got != want {
		t.Fatalf("没有节点时间戳的画布哈希应保持不变：%s != %s", got, want)
	}

	stamped := layoutNode("text-1", "text", 0, 0)
	stamped["createdAt"] = "2026-10-21T08:00:00.000Z"
	stamped["updatedAt"] = "2026-10-21T08:00:01.000Z"
	withTimestamps := map[string]any{"nodes": []any{stamped}, "connections": []any{}}
	if cloudAgentMtdadaHash(withTimestamps) != cloudAgentMtdadaHash(plain) {
		t.Fatal("只补写节点 createdAt/updatedAt 不应改变画布哈希")
	}
	if _, ok := stamped["updatedAt"]; !ok {
		t.Fatal("计算哈希不应修改原文档")
	}

	edited := layoutNode("text-1", "text", 0, 0, map[string]any{"content": "用户改过"})
	edited["updatedAt"] = "2026-10-21T08:00:01.000Z"
	if cloudAgentMtdadaHash(map[string]any{"nodes": []any{edited}, "connections": []any{}}) == cloudAgentMtdadaHash(plain) {
		t.Fatal("时间戳以外的内容变化仍必须改变画布哈希")
	}
}

func timestampMtdadaFixture(t *testing.T) (*Service, func(func(node map[string]any))) {
	t.Helper()
	s, db, _, _ := creationTestService(t)
	nodes := []any{layoutNode("text-1", "text", 0, 0), layoutNode("text-2", "text", 5, 5)}
	encode := func() string {
		raw, err := json.Marshal(map[string]any{"nodes": nodes, "connections": []any{}})
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	if err := db.Create(&model.MtdadaProject{ID: "layout-mtdada", UserID: "user", PayloadJSON: encode()}).Error; err != nil {
		t.Fatal(err)
	}
	// 模拟浏览器自动保存：写入新内容并推进 revision。
	return s, func(change func(node map[string]any)) {
		for _, node := range nodes {
			change(node.(map[string]any))
		}
		if err := db.Model(&model.MtdadaProject{}).Where("id = ? AND user_id = ?", "layout-mtdada", "user").
			Updates(map[string]any{"payload_json": encode(), "revision": gorm.Expr("revision + 1")}).Error; err != nil {
			t.Fatal(err)
		}
	}
}

func currentMtdadaHash(t *testing.T, s *Service) string {
	t.Helper()
	mtdada, err := s.repo.MtdadaProjectForUser("user", "layout-mtdada")
	if err != nil {
		t.Fatal(err)
	}
	doc, err := creationDocument(mtdada.PayloadJSON)
	if err != nil {
		t.Fatal(err)
	}
	return cloudAgentMtdadaHash(doc)
}

// 前端合并 Agent 写入后会给节点补写 createdAt/updatedAt 并自动保存（点「同意」前还会强制保存一次），
// 模型手上的快照不应因此被判为过期。
func TestCloudAgentArrangeNodesAcceptsSnapshotAfterTimestampAutosave(t *testing.T) {
	s, mutate := timestampMtdadaFixture(t)
	snapshot := currentMtdadaHash(t, s)
	mutate(func(node map[string]any) {
		node["createdAt"] = "2026-10-21T08:00:00.000Z"
		node["updatedAt"] = "2026-10-21T08:00:01.000Z"
	})
	if _, err := applyCloudAgentArrangeNodes(s.repo, "user", "layout-mtdada", arrangeCall(t, map[string]any{
		"snapshotHash": snapshot,
		"mode":         "row",
	}), mustRuntimePolicy(t, s)); err != nil {
		t.Fatalf("只有节点时间戳变化时整理应成功：%v", err)
	}
}

func TestCloudAgentArrangeNodesStillRejectsContentChange(t *testing.T) {
	s, mutate := timestampMtdadaFixture(t)
	snapshot := currentMtdadaHash(t, s)
	mutate(func(node map[string]any) {
		node["title"] = "用户改了标题"
		node["updatedAt"] = "2026-10-21T08:00:01.000Z"
	})
	var staleErr *cloudAgentFieldArgumentError
	if _, err := applyCloudAgentArrangeNodes(s.repo, "user", "layout-mtdada", arrangeCall(t, map[string]any{
		"snapshotHash": snapshot,
		"mode":         "row",
	}), mustRuntimePolicy(t, s)); !errors.As(err, &staleErr) || staleErr.Issue != "stale_snapshot" {
		t.Fatalf("节点内容变化仍应按过期快照拒绝：%v", err)
	}
}
