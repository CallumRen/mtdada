package handler

import (
	"net/http"
	"strings"

	"mtdada/backend/internal/service"

	"github.com/gin-gonic/gin"
)

func RegisterPluginRoutes(r *gin.RouterGroup, svc *service.Service) {
	registerRequestProtocolRoutes(r, svc)
	adminRoutes := r.Group("/admin/plugins")
	adminRoutes.GET("", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		states, err := svc.AdminPluginStates(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"plugins": svc.Plugins(), "states": states})
	})
	adminRoutes.PUT("/:id/availability", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var request struct {
			Available bool `json:"available"`
		}
		if err := c.ShouldBindJSON(&request); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		state, err := svc.SetPluginPlatformAvailability(user, c.Param("id"), request.Available)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"state": state})
	})
	pluginRoutes := r.Group("/plugins")
	pluginRoutes.Use(requirePluginCenterAccess(svc))
	pluginRoutes.GET("", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		plugins, err := svc.PluginsForUser(user)
		if err != nil {
			failService(c, err)
			return
		}
		states, err := svc.AdminPluginStates(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"plugins": plugins, "states": states})
	})
	pluginRoutes.GET("/catalog", func(c *gin.Context) {
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		scope := strings.TrimSpace(c.DefaultQuery("scope", "admin.system-channel"))
		capability := strings.TrimSpace(c.Query("capability"))
		ok(c, gin.H{"providers": svc.PluginProviderCatalog(scope, capability, false)})
	})
	pluginRoutes.GET("/:id/package", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		visiblePlugins, err := svc.PluginsForUser(user)
		if err != nil {
			failService(c, err)
			return
		}
		visible := false
		for _, plugin := range visiblePlugins {
			if plugin.Manifest.ID == c.Param("id") {
				visible = true
				break
			}
		}
		if !visible {
			failService(c, service.Forbidden("无权访问该插件包"))
			return
		}
		data, fileName, err := svc.PluginPackage(c.Param("id"))
		if err != nil {
			failService(c, err)
			return
		}
		if fileName == "" {
			fileName = c.Param("id") + ".mtdada-plugin"
		}
		c.Header("Cache-Control", "private, no-store")
		c.Header("Content-Disposition", "attachment; filename=\""+strings.ReplaceAll(fileName, "\"", "")+"\"")
		c.Data(http.StatusOK, "application/zip", data)
	})
	pluginRoutes.POST("/:id/enable", pluginToggle(svc, true))
	pluginRoutes.POST("/:id/disable", pluginToggle(svc, false))

}

func requirePluginCenterAccess(svc *service.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			c.Abort()
			return
		}
		if err := svc.RequireAdmin(user); err != nil {
			failService(c, err)
			c.Abort()
			return
		}
		c.Next()
	}
}

func pluginToggle(svc *service.Service, enabled bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if err := svc.RequireAdmin(user); err != nil {
			failService(c, err)
			return
		}
		state, err := svc.SetPluginPlatformAvailability(user, c.Param("id"), enabled)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"state": state})
	}
}
