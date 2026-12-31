package app

import (
	"context"
	"testing"
	"time"

	"mtdada/backend/internal/model"
)

func TestOrdinaryFailedAndCancelledTasksKeepRetryIdentity(t *testing.T) {
	s, db := newGenerationTestService(t)
	for _, status := range []model.TaskStatus{model.TaskStatusFailed, model.TaskStatusCancelled} {
		task := model.Task{
			ID:        "ordinary-" + string(status),
			UserID:    "user",
			Type:      "mtdada_text",
			Operation: "text",
			Status:    status,
			InputJSON: `{}`,
			RouteRun:  3,
		}
		if err := db.Create(&task).Error; err != nil {
			t.Fatal(err)
		}

		retried, err := s.RetryTask(task.UserID, task.ID)
		if err != nil {
			t.Fatalf("ordinary %s task should remain retryable: %v", status, err)
		}
		if retried.ID != task.ID || retried.Status != model.TaskStatusQueued || retried.RouteRun != 4 {
			t.Fatalf("retry must reuse task execution identity: %+v", retried)
		}
		if _, err = s.RetryTask(task.UserID, task.ID); err == nil {
			t.Fatal("queued retry was accepted a second time")
		}
	}
}

func TestTaskCancellationPersistsFirstSourceAndDiagnostic(t *testing.T) {
	s, db := newGenerationTestService(t)
	task := model.Task{ID: "cancel-child", UserID: "user", Status: model.TaskStatusQueued}
	if err := db.Create(&task).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.taskLifecycle().cancelTaskWithIntent(context.Background(), "user", task.ID, model.TaskCancellationIntent{Source: model.TaskCancellationParentFailed}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CancelTask(context.Background(), "user", task.ID); err != nil {
		t.Fatal(err)
	}
	stored, err := s.repo.Task(task.ID)
	if err != nil {
		t.Fatal(err)
	}
	diagnostic := taskExecutionDiagnostic(stored)
	if stored.CancellationSource != model.TaskCancellationParentFailed || stored.CancellationRequestedAt == nil || diagnostic == nil || diagnostic.Phase != "cancellation" || diagnostic.SubmissionOutcome != "not_submitted" || diagnostic.TaskSubmitted {
		t.Fatalf("cancellation lost facts: %+v %+v", stored, diagnostic)
	}
}

// 用户重试后的首次领取属于新 route run，不能被上一次运行留下的 attempts 触发提交保护。
func TestUserRetryFirstDirectAttemptIsNotBlocked(t *testing.T) {
	s, db := newGenerationTestService(t)
	task := model.Task{
		ID: "direct-retry", UserID: "user", Type: "mtdada_video", Operation: "text_to_video",
		Status: model.TaskStatusFailed, Attempts: 2,
		InputJSON: `{"mode":"video","config":{"baseUrl":"https://provider.example","model":"seedance"}}`,
	}
	if err := db.Create(&task).Error; err != nil {
		t.Fatal(err)
	}
	retried, err := s.repo.RetryTaskWithBilling(task.UserID, &model.Task{ID: task.ID, InputJSON: task.InputJSON}, nil, 10)
	if err != nil {
		t.Fatal(err)
	}
	claimed, err := s.repo.ClaimNextTask("worker", time.Minute)
	if err != nil || claimed == nil {
		t.Fatalf("claim: task=%v err=%v", claimed, err)
	}
	if claimed.ID != retried.ID {
		t.Fatalf("claimed %s want %s", claimed.ID, retried.ID)
	}
	if _, err := s.beginTaskRouteAttempt(claimed); err != nil {
		t.Fatalf("first attempt of a user retry inherited the previous run's guard: %v", err)
	}
}
