package repository

import (
	"errors"
	"fmt"
	"time"

	"mtdada/backend/internal/model"
)

// Mtdada 数据访问层扩展

// Mtdada 获取画布
func (r *Repository) Mtdada(userID, mtdadaID string) (model.Mtdada, error) {
	var mtdada model.Mtdada
	err := r.db.Where("user_id = ? AND id = ?", userID, mtdadaID).First(&mtdada).Error
	if err != nil {
		return mtdada, fmt.Errorf("get mtdada: %w", err)
	}
	return mtdada, nil
}

// GetMtdada is the explicit repository name used by Agent policy builders.
func (r *Repository) GetMtdada(userID, mtdadaID string) (model.Mtdada, error) {
	return r.Mtdada(userID, mtdadaID)
}

func (r *Repository) MtdadaNodes(userID, mtdadaID string) ([]model.MtdadaNode, error) {
	var nodes []model.MtdadaNode
	err := r.db.Where("mtdada_id IN (SELECT id FROM mtdadaBoards WHERE user_id = ? AND id = ?)", userID, mtdadaID).
		Find(&nodes).Error
	if err != nil {
		return nil, fmt.Errorf("get mtdada nodes: %w", err)
	}
	return nodes, nil
}

// MtdadaNode 获取单个节点
func (r *Repository) MtdadaNode(userID, mtdadaID, nodeID string) (model.MtdadaNode, error) {
	var node model.MtdadaNode
	err := r.db.Where("id = ? AND mtdada_id IN (SELECT id FROM mtdadaBoards WHERE user_id = ? AND id = ?)",
		nodeID, userID, mtdadaID).First(&node).Error
	if err != nil {
		return node, fmt.Errorf("get mtdada node: %w", err)
	}
	return node, nil
}

// CreateMtdadaNode 创建节点
func (r *Repository) CreateMtdadaNode(userID, mtdadaID string, node model.MtdadaNode) (model.MtdadaNode, error) {
	// 验证画布存在且属于用户
	var mtdada model.Mtdada
	err := r.db.Where("user_id = ? AND id = ?", userID, mtdadaID).First(&mtdada).Error
	if err != nil {
		return node, fmt.Errorf("mtdada not found: %w", err)
	}

	// 生成节点 ID
	if node.ID == "" {
		node.ID = generateNodeID()
	}
	node.MtdadaID = mtdadaID

	// 创建节点
	err = r.db.Create(&node).Error
	if err != nil {
		return node, fmt.Errorf("create mtdada node: %w", err)
	}

	return node, nil
}

// UpdateMtdadaNode 更新节点
func (r *Repository) UpdateMtdadaNode(userID, mtdadaID, nodeID string, update model.MtdadaNodeUpdate) (model.MtdadaNode, error) {
	// 获取现有节点
	node, err := r.MtdadaNode(userID, mtdadaID, nodeID)
	if err != nil {
		return node, err
	}

	// 应用更新
	if update.Content != nil {
		node.Content = *update.Content
	}
	if update.Position != nil {
		node.Position = update.Position
	}
	if update.Size != nil {
		node.Size = update.Size
	}
	if update.ParentID != nil {
		node.ParentID = update.ParentID
	}
	if update.Metadata != nil {
		if node.Metadata == nil {
			node.Metadata = make(map[string]interface{})
		}
		for k, v := range update.Metadata {
			node.Metadata[k] = v
		}
	}

	// 保存
	err = r.db.Save(&node).Error
	if err != nil {
		return node, fmt.Errorf("update mtdada node: %w", err)
	}

	return node, nil
}

// DeleteMtdadaNode 删除节点，可选递归删除子节点。
func (r *Repository) DeleteMtdadaNode(userID, mtdadaID, nodeID string, recursive ...bool) error {
	// 验证节点存在且属于用户
	_, err := r.MtdadaNode(userID, mtdadaID, nodeID)
	if err != nil {
		return err
	}
	if len(recursive) > 0 && recursive[0] {
		var children []model.MtdadaNode
		if err := r.db.Where("mtdada_id = ? AND parent_id = ?", mtdadaID, nodeID).Find(&children).Error; err != nil {
			return fmt.Errorf("list child nodes: %w", err)
		}
		for _, child := range children {
			if err := r.DeleteMtdadaNode(userID, mtdadaID, child.ID, true); err != nil {
				return err
			}
		}
	}

	// 删除节点
	if err := r.db.Where("id = ? AND mtdada_id = ?", nodeID, mtdadaID).Delete(&model.MtdadaNode{}).Error; err != nil {
		return fmt.Errorf("delete mtdada node: %w", err)
	}
	return nil
}

// GetMtdadaNodeChildren 返回指定父节点的直接子节点。
func (r *Repository) GetMtdadaNodeChildren(userID, mtdadaID, parentID string) ([]model.MtdadaNode, error) {
	if _, err := r.MtdadaNode(userID, mtdadaID, parentID); err != nil {
		return nil, err
	}
	var children []model.MtdadaNode
	if err := r.db.Where("mtdada_id = ? AND parent_id = ?", mtdadaID, parentID).Find(&children).Error; err != nil {
		return nil, fmt.Errorf("get mtdada node children: %w", err)
	}
	return children, nil
}

// MtdadaNodes 获取画布所有节点
func (r *Repository) CreateMtdadaRelationship(userID, mtdadaID string, rel model.MtdadaRelationship) error {
	// 验证节点存在
	_, err := r.MtdadaNode(userID, mtdadaID, rel.From)
	if err != nil {
		return fmt.Errorf("source node not found: %w", err)
	}
	_, err = r.MtdadaNode(userID, mtdadaID, rel.To)
	if err != nil {
		return fmt.Errorf("target node not found: %w", err)
	}

	// 存储关系到 from 节点的 metadata
	fromNode, err := r.MtdadaNode(userID, mtdadaID, rel.From)
	if err != nil {
		return err
	}

	if fromNode.Metadata == nil {
		fromNode.Metadata = make(map[string]interface{})
	}

	relationshipsKey := "relationships"
	relationships, ok := fromNode.Metadata[relationshipsKey].([]interface{})
	if !ok {
		relationships = []interface{}{}
	}

	// 检查关系是否已存在
	for _, r := range relationships {
		if relMap, ok := r.(map[string]interface{}); ok {
			if relMap["to"] == rel.To && relMap["type"] == rel.Type {
				return nil // 关系已存在
			}
		}
	}

	// 添加新关系
	relationships = append(relationships, map[string]interface{}{
		"to":   rel.To,
		"type": rel.Type,
	})
	fromNode.Metadata[relationshipsKey] = relationships

	// 保存
	err = r.db.Save(&fromNode).Error
	if err != nil {
		return fmt.Errorf("save relationship: %w", err)
	}

	return nil
}

// DeleteMtdadaRelationship 删除节点关系
func (r *Repository) DeleteMtdadaRelationship(userID, mtdadaID, from, to, relType string) error {
	fromNode, err := r.MtdadaNode(userID, mtdadaID, from)
	if err != nil {
		return err
	}

	if fromNode.Metadata == nil {
		return errors.New("relationship not found")
	}

	relationshipsKey := "relationships"
	relationships, ok := fromNode.Metadata[relationshipsKey].([]interface{})
	if !ok {
		return errors.New("relationship not found")
	}

	// 过滤掉要删除的关系
	filtered := make([]interface{}, 0)
	found := false
	for _, r := range relationships {
		if relMap, ok := r.(map[string]interface{}); ok {
			if relMap["to"] == to && relMap["type"] == relType {
				found = true
				continue
			}
		}
		filtered = append(filtered, r)
	}

	if !found {
		return errors.New("relationship not found")
	}

	fromNode.Metadata[relationshipsKey] = filtered

	// 保存
	err = r.db.Save(&fromNode).Error
	if err != nil {
		return fmt.Errorf("delete relationship: %w", err)
	}

	return nil
}

// CreateApproval 创建审批
func (r *Repository) CreateApproval(approval *model.Approval) error {
	return r.db.Create(approval).Error
}

// GetApproval 获取审批
func (r *Repository) GetApproval(approvalID string) (*model.Approval, error) {
	var approval model.Approval
	err := r.db.Where("id = ?", approvalID).First(&approval).Error
	if err != nil {
		return nil, err
	}
	return &approval, nil
}

// UpdateApprovalDecision 更新审批决策
func (r *Repository) UpdateApprovalDecision(approvalID, decision string) error {
	return r.db.Model(&model.Approval{}).
		Where("id = ?", approvalID).
		Updates(map[string]interface{}{
			"status":   "completed",
			"decision": decision,
		}).Error
}

// generateNodeID 生成节点 ID（简化实现）
func generateNodeID() string {
	return fmt.Sprintf("node_%d", time.Now().UnixNano())
}
