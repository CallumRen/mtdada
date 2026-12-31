package handler

import (
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/gin-gonic/gin"
	"mtdada/backend/internal/service"
)

// WorkspaceHandler serves the Vite output from a dedicated directory. API
// misses stay in the existing JSON handler, including short model proxy URLs.
func WorkspaceHandler(svc *service.Service) gin.HandlerFunc {
	proxy := SystemProxyNoRouteHandler(svc)
	index := strings.TrimSpace(os.Getenv("MTDADA_WEB_INDEX_PATH"))
	if index == "" {
		return proxy
	}
	root := filepath.Dir(index)
	template := &indexTemplate{path: index}
	return func(c *gin.Context) {
		p := c.Request.URL.Path
		if p == "/api" || strings.HasPrefix(p, "/api/") || strings.HasPrefix(p, "/oauth/") {
			proxy(c)
			return
		}
		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			c.Status(http.StatusNotFound)
			return
		}
		name := strings.TrimSuffix(strings.TrimPrefix(p, "/"), "/")
		if !fs.ValidPath(name) || strings.Contains(name, "\\") || strings.Contains("/"+name, "/.") {
			c.Status(http.StatusNotFound)
			return
		}
		c.Header("X-Content-Type-Options", "nosniff")
		if path.Ext(name) == "" && !strings.HasPrefix(name, "assets/") {
			// Paths such as /assets and /mtdada coincide with static folders.
			serveSiteIndex(c, svc, template)
			return
		}
		file, err := os.OpenInRoot(root, filepath.FromSlash(name))
		if err != nil {
			c.Status(http.StatusNotFound)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || !info.Mode().IsRegular() {
			c.Status(http.StatusNotFound)
			return
		}
		if strings.EqualFold(path.Ext(name), ".svg") {
			c.Header("Content-Type", "image/svg+xml")
		}
		switch {
		case strings.HasPrefix(name, "assets/"):
			c.Header("Cache-Control", "public, max-age=31536000, immutable")
		case name == "logo.svg", name == "apple-touch-icon.png", name == "apple-touch-icon-precomposed.png", name == "favicon.ico", strings.HasPrefix(name, "favicon-"):
			// 品牌图标沿用固定文件名，避免浏览器按 Last-Modified 推算过期时间。
			c.Header("Cache-Control", "no-cache, must-revalidate")
		}
		c.Status(http.StatusOK)
		http.ServeContent(c.Writer, c.Request, name, info.ModTime(), file)
	}
}
