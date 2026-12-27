package mtdada

import (
	"errors"
	"time"

	"gorm.io/gorm"

	"mtdada/backend/internal/kernel"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"
)

type MtdadaEditLeaseRequest struct {
	model.MtdadaEditProof
	Action string `json:"action"`
}

type MtdadaSyncStatus struct {
	Revision   int64                           `json:"revision"`
	ServerTime time.Time                       `json:"serverTime"`
	Leases     []model.MtdadaEditLease         `json:"leases"`
	Agent      *repository.MtdadaAgentActivity `json:"agent"`
}

func (s *Service) UserMtdadaSyncStatus(userID, mtdadaID string) (MtdadaSyncStatus, error) {
	project, err := s.repo.MtdadaProjectMetadata(userID, mtdadaID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return MtdadaSyncStatus{}, kernel.NotFound("画布不存在")
	}
	if err != nil {
		return MtdadaSyncStatus{}, err
	}
	now := time.Now().UTC()
	leases, err := s.repo.MtdadaEditLeases(userID, mtdadaID, now)
	if err != nil {
		return MtdadaSyncStatus{}, err
	}
	agent, err := s.repo.MtdadaAgentActivity(userID, mtdadaID)
	return MtdadaSyncStatus{Revision: project.Revision, ServerTime: now, Leases: leases, Agent: agent}, err
}

func (s *Service) ChangeUserMtdadaEditLease(userID, mtdadaID string, req MtdadaEditLeaseRequest) (map[string]any, error) {
	if req.NodeID == "" || len(req.NodeID) > 160 || req.SessionID == "" || len(req.SessionID) > 160 || len(req.Token) > 80 {
		return nil, kernel.BadAuthRequest("节点或浏览器标识无效")
	}
	if req.Action != "acquire" && req.Action != "renew" && req.Action != "release" {
		return nil, kernel.BadAuthRequest("编辑租约操作无效")
	}
	var lease *model.MtdadaEditLease
	var now time.Time
	err := s.repo.Transaction(func(tx *repository.Repository) error {
		if err := tx.LockMtdadaMutation(userID, mtdadaID); err != nil {
			return err
		}
		_, err := tx.MtdadaProjectMetadata(userID, mtdadaID)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return kernel.NotFound("画布不存在")
		}
		if err != nil {
			return err
		}
		// A locally created node may not have been saved yet. The parent mtdada
		// establishes ownership; the lease also protects its first publication.
		now = time.Now().UTC()
		lease, err = tx.ChangeMtdadaEditLease(userID, mtdadaID, req.MtdadaEditProof, req.Action, kernel.NewID(), now)
		return err
	})
	if errors.Is(err, repository.ErrMtdadaEditLease) {
		return nil, mtdadaMutationError("mtdada_edit_lease_conflict", err.Error())
	}
	if err != nil {
		return nil, err
	}
	result := map[string]any{"serverTime": now}
	if lease != nil {
		result["lease"], result["token"] = lease, lease.Token
	}
	return result, nil
}
