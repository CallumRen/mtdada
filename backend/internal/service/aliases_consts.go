package service

import "mtdada/backend/internal/app"

const (
	AnnouncementImageMaxBytes = app.AnnouncementImageMaxBytes
	AppearanceAssetDarkLogo   = app.AppearanceAssetDarkLogo
	AppearanceAssetLogo       = app.AppearanceAssetLogo
	CodeBadGateway            = app.CodeBadGateway
	CodeConflict              = app.CodeConflict
	CodeOK                    = app.CodeOK
	CodeQuotaExceeded         = app.CodeQuotaExceeded
	CodeRateLimited           = app.CodeRateLimited

	ReasonUpstreamDNSFailed   = app.ReasonUpstreamDNSFailed
	ReasonProjectNameConflict = app.ReasonProjectNameConflict
	ReasonQuotaExceeded       = app.ReasonQuotaExceeded
	ReasonRateLimited         = app.ReasonRateLimited
	SessionCookieName         = app.SessionCookieName
)
