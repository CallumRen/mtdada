package model

import (
	"time"
)

// Mtdada 数据模型扩展

// Mtdada 画布
type Mtdada struct {
	ID          string                 `json:"id" gorm:"primaryKey"`
	UserID      string                 `json:"userId" gorm:"index"`
	Name        string                 `json:"name"`
	Description string                 `json:"description"`
	Metadata    map[string]interface{} `json:"metadata" gorm:"type:jsonb"`
	CreatedAt   time.Time              `json:"createdAt"`
	UpdatedAt   time.Time              `json:"updatedAt"`
}

// MtdadaNode 画布节点
type MtdadaNode struct {
	ID        string                 `json:"id" gorm:"primaryKey"`
	MtdadaID  string                 `json:"mtdadaId" gorm:"index"`
	Type      string                 `json:"type"`
	Content   string                 `json:"content" gorm:"type:text"`
	Position  *MtdadaPosition        `json:"position" gorm:"type:jsonb"`
	Size      *MtdadaSize            `json:"size" gorm:"type:jsonb"`
	ParentID  *string                `json:"parentId" gorm:"index"`
	Children  []string               `json:"children" gorm:"type:jsonb"`
	Metadata  map[string]interface{} `json:"metadata" gorm:"type:jsonb"`
	CreatedAt time.Time              `json:"createdAt"`
	UpdatedAt time.Time              `json:"updatedAt"`
}

// MtdadaPosition 节点位置
type MtdadaPosition struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// MtdadaSize 节点尺寸
type MtdadaSize struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

// MtdadaNodeUpdate 节点更新请求
type MtdadaNodeUpdate struct {
	Content  *string                `json:"content,omitempty"`
	Position *MtdadaPosition        `json:"position,omitempty"`
	Size     *MtdadaSize            `json:"size,omitempty"`
	ParentID *string                `json:"parentId,omitempty"`
	Metadata map[string]interface{} `json:"metadata,omitempty"`
}

// MtdadaRelationship 节点关系
type MtdadaRelationship struct {
	From string `json:"from"`
	To   string `json:"to"`
	Type string `json:"type"` // parent, reference, dependency, flow
}

// Approval 审批请求
type Approval struct {
	ID        string         `json:"id" gorm:"primaryKey"`
	UserID    string         `json:"userId" gorm:"index"`
	RunID     string         `json:"runId" gorm:"index"`
	ToolName  string         `json:"toolName"`
	Data      map[string]any `json:"data" gorm:"type:jsonb"`
	Status    string         `json:"status"` // pending, approved, rejected
	Decision  string         `json:"decision"`
	CreatedAt time.Time      `json:"createdAt"`
	UpdatedAt time.Time      `json:"updatedAt"`
}
