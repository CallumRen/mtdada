package handler

import (
	"github.com/gin-gonic/gin"
	"mtdada/backend/internal/service"
)

func registerRequestProtocolRoutes(r *gin.RouterGroup, svc *service.Service) {
	routes := r.Group("/admin/request-protocols")
	routes.GET("", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		items, err := svc.AdminRequestProtocols(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"protocols": items})
	})
}
