package app

type modelCapabilityArgumentError struct {
	*AppError
	Field         string
	Issue         string
	AllowedValues any
}

func (e *modelCapabilityArgumentError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.AppError
}

func newModelCapabilityArgumentError(field, issue string, cause error) *modelCapabilityArgumentError {
	if cause == nil {
		cause = BadAuthRequest("模型能力参数无效")
	}
	return &modelCapabilityArgumentError{AppError: BadAuthRequest(cause.Error()), Field: field, Issue: issue}
}

func (e *modelCapabilityArgumentError) withAllowed(values any) *modelCapabilityArgumentError {
	e.AllowedValues = values
	return e
}

func modelCapabilityMismatchError(match CapabilityMatch) error {
	details := map[string]any{"capabilityIssues": match.Issues}
	for _, issue := range match.Issues {
		if issue.Kind != "option" && issue.Kind != "image_parameter" {
			continue
		}
		field := issue.Name
		switch field {
		case "vquality":
			field = "quality"
		case "videoSeconds":
			field = "durationSeconds"
		}
		details["field"] = field
		details["issue"] = "unsupported_value"
		details["message"] = issue.Reason
		if issue.Allowed != nil {
			details["allowedValues"] = issue.Allowed
		}
		break
	}
	return NewModelError(ErrCodeModelCapabilityNotSupported, "所选模型不支持当前请求").WithDetails(details)
}
