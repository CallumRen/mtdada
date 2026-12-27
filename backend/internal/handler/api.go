package handler

import (
	"net/http"

	"mtdada/backend/internal/service"

	"github.com/gin-gonic/gin"
)

// RegisterMtdadaAPI 注册当前公开 HTTP API。main 把它挂在 /api。前后端一起发布，不做路径版本前缀。
func RegisterMtdadaAPI(api *gin.RouterGroup, svc *service.Service) {
	// 必须先于所有业务路由挂载；Gin 只把中间件应用到之后注册的路由。
	api.Use(StorageReadOnlyGuard(svc))
	RegisterOpenAPIRoutes(api)
	RegisterAuthRoutes(api, svc)
	RegisterAppearanceRoutes(api, svc)
	RegisterFeatureAvailabilityRoutes(api, svc)
	RegisterResponseInterceptionRoutes(api, svc)
	RegisterAdminRoutes(api, svc)
	RegisterOfficialAssetRoutes(api, svc)
	RegisterOfficialAssetRecommendationRoutes(api, svc)
	RegisterAdminAnalyticsRoutes(api, svc)
	RegisterSiteTrafficRoutes(api, svc)
	RegisterAdminStorageRoutes(api, svc)
	RegisterAdminDatabaseBackupRoutes(api, svc)
	RegisterAdminSystemPerformanceRoutes(api, svc)
	RegisterAnnouncementRoutes(api, svc)
	RegisterFinanceRoutes(api, svc)
	RegisterCreationRoutes(api, svc)
	RegisterLibTVRoutes(api, svc)
	RegisterTapNowRoutes(api, svc)
	RegisterJimengRoutes(api, svc)
	RegisterChannelModelRoutes(api, svc)
	RegisterLogicalModelRoutes(api, svc)
	RegisterModelCatalogRoutes(api, svc)
	RegisterSystemProxyRoutes(api, svc)
	RegisterTaskRoutes(api, svc)
	RegisterWorkbenchRoutes(api, svc)
	RegisterRunningHubRoutes(api, svc)
	RegisterToolRoutes(api, svc)
	RegisterPoseLibraryRoutes(api, svc)
	RegisterUserDataRoutes(api, svc)
	RegisterMtdadaRealtimeRoutes(api, svc)
	RegisterChunkedUploadRoutes(api, svc)
	RegisterDiagnosticsRoutes(api, svc)
	RegisterPluginRoutes(api, svc)
	RegisterLibraryRoutes(api, svc)
	RegisterFeedbackRoutes(api, svc)
	RegisterFeishuFeedbackRoutes(api, svc)
	RegisterStorageGrantRoutes(api, svc)
	RegisterArkPortraitRoutes(api, svc)
	RegisterMtdadaShareRoutes(api, svc)
}

func RegisterOpenAPIRoutes(api *gin.RouterGroup) {
	api.GET("/openapi.yaml", func(c *gin.Context) {
		c.Data(http.StatusOK, "application/yaml; charset=utf-8", openAPISpec)
	})
}
