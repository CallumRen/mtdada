package app

import (
	"context"
	"errors"
	"gorm.io/gorm"
	"net/http"

	"mtdada/backend/internal/kernel"
	"mtdada/backend/internal/mtdada"
)

type MtdadaRealtimeSession = mtdada.RealtimeSession
type MtdadaPresence = mtdada.MtdadaPresence
type MtdadaPresencePoint = mtdada.PresencePoint
type MtdadaPresenceNode = mtdada.PresenceNode

func (s *Service) OpenMtdadaRealtime(ctx context.Context, userID, mtdadaID string) (*MtdadaRealtimeSession, []MtdadaPresence, error) {
	if _, err := s.UserMtdadaProjectMetadata(userID, mtdadaID); err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil, kernel.NotFound("画布不存在或无权访问")
		}
		return nil, nil, err
	}
	if s.mtdadaRealtime == nil {
		return nil, nil, kernel.NewAppError(http.StatusServiceUnavailable, "画布实时服务尚未就绪")
	}
	session, peers, err := s.mtdadaRealtime.Open(ctx, userID, mtdadaID)
	if err != nil {
		return nil, nil, kernel.NewAppError(http.StatusServiceUnavailable, "画布实时连接暂不可用，请稍后重试")
	}
	return session, peers, nil
}
