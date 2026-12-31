package service

import "mtdada/backend/internal/app"

var (
	AppearanceAssetMaxBytes                 = app.AppearanceAssetMaxBytes
	ApplyDefaultOutboundHeaders             = app.ApplyDefaultOutboundHeaders
	ApplyOutboundHeaders                    = app.ApplyOutboundHeaders
	BadAuthRequest                          = app.BadAuthRequest
	CapabilitySpecFromModelCapabilityConfig = app.CapabilitySpecFromModelCapabilityConfig
	ChannelAPIURLForProtocol                = app.ChannelAPIURLForProtocol
	ChannelSlotFailureDetails               = app.ChannelSlotFailureDetails

	DecodeModelCapabilityConfig            = app.DecodeModelCapabilityConfig
	DecodeRelayOutboundHeaders             = app.DecodeRelayOutboundHeaders
	DefaultModelCapabilityConfig           = app.DefaultModelCapabilityConfig
	DefaultModelCapabilityConfigForModel   = app.DefaultModelCapabilityConfigForModel
	EnsureChatCompletionStreamUsageRequest = app.EnsureChatCompletionStreamUsageRequest
	Forbidden                              = app.Forbidden
	New                                    = app.New
	NewAppError                            = app.NewAppError
	NormalizeCapabilitySpec                = app.NormalizeCapabilitySpec
	ParseOutboundHeadersJSON               = app.ParseOutboundHeadersJSON
	QuotaExceeded                          = app.QuotaExceeded
	RateLimited                            = app.RateLimited
	ReasonForStatus                        = app.ReasonForStatus
	SanitizeAPICallPayload                 = app.SanitizeAPICallPayload
	StreamUsageOptionRejectedResponse      = app.StreamUsageOptionRejectedResponse
	SystemProxyChatCompletionPath          = app.SystemProxyChatCompletionPath
	Unauthorized                           = app.Unauthorized

	WrapAppError = app.WrapAppError
)
