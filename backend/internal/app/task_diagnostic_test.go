package app

import (
	"mtdada/backend/internal/model"
	"testing"
)

func TestTaskDiagnosticKeepsSubmissionAndRedactsErrors(t *testing.T) {
	task := model.Task{ID: "task", Status: model.TaskStatusFailed, Error: "https://private.example/sensitive"}
	recordTaskDiagnostic(&task, "execution", "request_failed", "accepted", "never", nil)
	d := taskExecutionDiagnostic(&task)
	if d == nil || !d.TaskSubmitted || d.SafeMessage == task.Error || d.SafeMessage == "" {
		t.Fatalf("diagnostic: %+v", d)
	}
	task.Status = model.TaskStatusSucceeded
	if taskExecutionDiagnostic(&task).SafeMessage != "" {
		t.Fatal("successful task exposed stale error")
	}
}
