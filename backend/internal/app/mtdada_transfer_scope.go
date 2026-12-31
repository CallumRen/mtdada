package app

import (
	"mtdada/backend/internal/repository"
	"strings"
)

type transferScope struct {
	actorID  string
	ownerKey string
}

func (scope transferScope) mediaPrefix() string {
	return "/api/resources/"
}

// HTTP 在读取大请求体前预检；各业务操作仍会再次校验，不能把入口检查当作最终授权。
func (s *Service) RequireMtdadaTransferAccess(actorID string) error {
	_, err := s.mtdadaTransferScope(actorID)
	return err
}

func (s *Service) mtdadaTransferScope(actorID string) (transferScope, error) {
	scope := transferScope{actorID: actorID, ownerKey: actorID}
	if strings.TrimSpace(actorID) == "" {
		return scope, Unauthorized("请先登录")
	}
	return scope, nil
}

func (scope transferScope) write(repo *repository.Repository, fn func(*repository.Repository) error) error {
	return repo.Transaction(fn)
}

func (scope transferScope) storageWrite(repo *repository.Repository, fn func(*repository.Repository) error) error {
	return scope.write(repo, func(tx *repository.Repository) error { return tx.WithMtdadaTransferStorageLock(scope.ownerKey, fn) })
}
