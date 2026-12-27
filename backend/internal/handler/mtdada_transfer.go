package handler

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"mtdada/backend/internal/service"
)

func registerMtdadaTransferRoutes(r *gin.RouterGroup, svc *service.Service) {
	group := r.Group("/mtdada-transfers")
	group.Use(func(c *gin.Context) {
		if c.Param("teamId") == "" {
			c.Next()
			return
		}
		user, err := currentUser(c, svc)
		if err == nil {
			err = svc.RequireMtdadaTransferAccess(user.ID, c.Param("teamId"))
		}
		if err != nil {
			failService(c, err)
			c.Abort()
			return
		}
		c.Next()
	})
	group.GET("/exports", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		result, err := svc.MtdadaTransferExports(user.ID, c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"items": result})
	})
	group.POST("/exports", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if !enforceRateLimit(c, "mtdada-transfer-export:"+user.ID, 30, time.Hour) {
			return
		}
		var req service.MtdadaTransferExportRequest
		if err := bindTransferBody(c, &req, 33<<20); err != nil {
			failService(c, err)
			return
		}
		result, err := svc.CreateMtdadaTransferExport(user.ID, req, c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	group.GET("/exports/:id/file", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		c.Header("Content-Type", "application/zip")
		c.Header("Content-Disposition", `attachment; filename="mtdada.zip"`)
		c.Header("Cache-Control", "private, no-store")
		if err := svc.WriteMtdadaTransferExport(user.ID, c.Param("id"), c.Writer, c.Param("teamId")); err != nil && !c.Writer.Written() {
			c.Header("Content-Disposition", "")
			c.Header("Content-Type", "")
			failService(c, err)
		}
	})
	group.DELETE("/exports/:id", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if err := svc.CloseMtdadaTransferExport(user.ID, c.Param("id"), c.Param("teamId")); err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"closed": true})
	})
	group.POST("/imports", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var req service.MtdadaTransferImportRequest
		if err := bindTransferBody(c, &req, 33<<20); err != nil {
			failService(c, err)
			return
		}
		result, err := svc.PrepareMtdadaTransferImport(user.ID, req, c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	group.GET("/imports", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		result, err := svc.MtdadaTransferImportList(user.ID, c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"items": result})
	})
	group.GET("/imports/:id", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		result, err := svc.MtdadaTransferImportStatus(user.ID, c.Param("id"), c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	group.POST("/imports/:id/files/:fileId", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		limit, err := svc.MtdadaTransferFileUploadLimit()
		if err != nil {
			failService(c, err)
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit+(1<<20))
		if err := c.Request.ParseMultipartForm(8 << 20); err != nil {
			failService(c, service.BadAuthRequest("上传文件无效或超过限制"))
			return
		}
		defer c.Request.MultipartForm.RemoveAll()
		file, err := c.FormFile("file")
		if err != nil {
			failService(c, service.BadAuthRequest("请选择媒体文件"))
			return
		}
		result, err := svc.UploadMtdadaTransferFile(user.ID, c.Param("id"), c.Param("fileId"), file, c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	group.POST("/imports/:id/commit", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		result, err := svc.CommitMtdadaTransferImport(user.ID, c.Param("id"), c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	group.PATCH("/imports/:id/target", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var target service.MtdadaTransferTarget
		if err := bindTransferBody(c, &target, 4<<10); err != nil {
			failService(c, err)
			return
		}
		result, err := svc.RefreshMtdadaTransferTarget(user.ID, c.Param("id"), target, c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	group.POST("/imports/:id/cancel", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		result, err := svc.CancelMtdadaTransferImport(user.ID, c.Param("id"), c.Param("teamId"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
}

func bindTransferBody(c *gin.Context, value any, limit int64) error {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
	if err := c.ShouldBindJSON(value); err != nil {
		return service.BadAuthRequest("请求内容无效或超过大小限制")
	}
	return nil
}
