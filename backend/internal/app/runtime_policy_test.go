package app

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"mtdada/backend/internal/kernel"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestVideoTaskTimeoutHasFiveMinuteSafetyFloor(t *testing.T) {
	policy := defaultRuntimePolicy().Task
	policy.VideoTimeoutMinutes = 1
	policy.ImageTimeoutMinutes = 1
	if got := taskExecutionTimeoutWithPolicy("mtdada_video", policy); got != 5*time.Minute {
		t.Fatalf("video timeout = %s, want 5m", got)
	}
	if got := taskExecutionTimeoutWithPolicy("mtdada_image", policy); got != time.Minute {
		t.Fatalf("image timeout = %s, want 1m", got)
	}
}

func TestDefaultVideoTaskTimeoutIsOneHour(t *testing.T) {
	policy := defaultRuntimePolicy().Task
	if policy.VideoTimeoutMinutes != 60 {
		t.Fatalf("default video timeout = %d minutes, want 60", policy.VideoTimeoutMinutes)
	}
	if got := taskExecutionTimeoutWithPolicy("mtdada_video", policy); got != time.Hour {
		t.Fatalf("video execution timeout = %s, want 1h", got)
	}
}

func TestProviderPollingDeadlineDefaultsToOneHour(t *testing.T) {
	startedAt := time.Now()
	deadline := providerPollingDeadline(context.Background())
	remaining := deadline.Sub(startedAt)
	if remaining < time.Hour || remaining > time.Hour+time.Second {
		t.Fatalf("provider polling deadline = %s, want approximately 1h", remaining)
	}
}

func TestOnlyResumableVideoDeadlinesStayRunning(t *testing.T) {
	svc, db := newMediaRecoveryTestService(t)
	input, err := json.Marshal(mtdadaGenerationInput{Mode: "video", Config: seedPollingChannel(t, db, "video", "newapi", "sora-2", "https://93.184.216.34")})
	if err != nil {
		t.Fatal(err)
	}
	startedAt := time.Now()
	base := model.Task{ID: "task-1", Type: "mtdada_video", ProviderRequestID: "provider-task-1", StartedAt: &startedAt}
	if !svc.shouldDeferVideoProviderTask(base, string(input), context.DeadlineExceeded) {
		t.Fatal("resumable deadline should remain running")
	}
	pendingErr := providerStatePendingError{TaskID: base.ProviderRequestID, Cause: providerHTTPError{StatusCode: 400, Body: `{"code":"task_not_exist"}`}}
	if !svc.shouldDeferVideoProviderTask(base, string(input), pendingErr) {
		t.Fatal("resumable provider sync delay should remain running")
	}
	expiredStartedAt := startedAt.Add(-providerTaskSyncMaxAge - time.Second)
	expiredTask := model.Task{ID: base.ID, Type: base.Type, ProviderRequestID: base.ProviderRequestID, StartedAt: &expiredStartedAt}
	if svc.shouldDeferVideoProviderTask(expiredTask, string(input), pendingErr) {
		t.Fatal("provider sync delay must stop after the bounded synchronization window")
	}
	if !svc.shouldDeferVideoProviderTask(expiredTask, string(input), context.DeadlineExceeded) {
		t.Fatal("a normal long-running provider task must remain resumable after the synchronization window")
	}
	if svc.shouldDeferVideoProviderTask(model.Task{ID: base.ID, Type: base.Type, ProviderRequestID: base.ProviderRequestID}, string(input), pendingErr) {
		t.Fatal("provider sync delay without a persisted start time must fail closed")
	}
	if svc.shouldDeferVideoProviderTask(model.Task{ID: "task-2", Type: "mtdada_video"}, string(input), context.DeadlineExceeded) {
		t.Fatal("missing provider task id must not be deferred")
	}
	if svc.shouldDeferVideoProviderTask(model.Task{ID: "task-2", Type: "mtdada_video"}, string(input), pendingErr) {
		t.Fatal("provider sync delay without persisted provider task id must not be deferred")
	}
	if svc.shouldDeferVideoProviderTask(base, string(input), context.Canceled) {
		t.Fatal("explicit cancellation must not be deferred")
	}
	if svc.shouldDeferVideoProviderTask(base, string(input), providerHTTPError{StatusCode: 400, Body: `{"code":"task_not_exist"}`}) {
		t.Fatal("untyped provider error must not be deferred")
	}
	other, err := json.Marshal(mtdadaGenerationInput{Mode: "video", Config: providerConfig{BaseURL: "https://93.184.216.34", InterfaceType: "legacy-unregistered-video"}})
	if err != nil {
		t.Fatal(err)
	}
	if svc.shouldDeferVideoProviderTask(base, string(other), context.DeadlineExceeded) {
		t.Fatal("providers without a verified query-only resume contract must fail closed")
	}
}

// 声明式视频插件恢复时只回查原任务、不会再次 create，声明了 poll 就要在单次执行时限后继续回查，
// 而不是判“等待超时”；总等待时长仍受分离式回查的上限约束。
func TestDeclarativeVideoDeadlinesResumeByDeclaredPoll(t *testing.T) {
	svc, db := newMediaRecoveryTestService(t)
	startedAt := time.Now()
	task := model.Task{ID: "task-1", Type: "mtdada_video", ProviderRequestID: "provider-task-1", StartedAt: &startedAt}
	for _, interfaceType := range []string{string(model.ChannelInterfaceNewAPIVideo), "kling-video", "minimax-video", "dashscope-wan-video"} {
		input, err := json.Marshal(mtdadaGenerationInput{Mode: "video", Config: seedPollingChannel(t, db, "video", interfaceType, "model-video", "https://93.184.216.34")})
		if err != nil {
			t.Fatal(err)
		}
		if !svc.shouldDeferVideoProviderTask(task, string(input), context.DeadlineExceeded) {
			t.Fatalf("%s declares poll and must keep polling the existing upstream task", interfaceType)
		}
		expiredStartedAt := startedAt.Add(-detachedProviderTaskMaxAge - time.Second)
		expired := model.Task{ID: task.ID, Type: task.Type, ProviderRequestID: task.ProviderRequestID, StartedAt: &expiredStartedAt}
		if svc.shouldDeferVideoProviderTask(expired, string(input), context.DeadlineExceeded) {
			t.Fatalf("%s must stop polling after the bounded total wait", interfaceType)
		}
	}
}

func TestResumableImageProviderDeadlineOnlyForAsyncProtocols(t *testing.T) {
	svc, db := newMediaRecoveryTestService(t)
	imageInput, err := json.Marshal(mtdadaGenerationInput{
		Mode:   "image",
		Config: seedPollingChannel(t, db, "image", "volcengine-jimeng-image", "image", "https://93.184.216.34"),
	})
	if err != nil {
		t.Fatal(err)
	}
	startedAt := time.Now()
	task := model.Task{ID: "image-task-1", Type: "mtdada_image", ProviderRequestID: "image-provider-task-1", StartedAt: &startedAt}
	if !svc.shouldDeferProviderTask(task, string(imageInput), context.DeadlineExceeded) {
		t.Fatal("async image provider with a persisted task ID should remain queued for recovery")
	}

	syncInput, err := json.Marshal(mtdadaGenerationInput{
		Mode:   "image",
		Config: seedPollingChannel(t, db, "image", "openai-image", "gpt-image-2", "https://93.184.216.34"),
	})
	if err != nil {
		t.Fatal(err)
	}
	if svc.shouldDeferProviderTask(task, string(syncInput), context.DeadlineExceeded) {
		t.Fatal("synchronous image provider must fail on its execution deadline")
	}
}

func TestResumableVideoDeadlineUsesResolvedSystemChannelProtocol(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+kernel.NewID()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.SystemSetting{}, &model.ModelChannel{}, &model.ChannelModel{}); err != nil {
		t.Fatal(err)
	}
	channel := model.ModelChannel{
		ID: "channel-video", UserID: "admin", Scope: model.ChannelScopeSystem, Enabled: true, Name: "Video",
		BaseURL: "https://93.184.216.34", APIKey: "test-key", APIFormat: "openai", ModelsJSON: `["video-model"]`,
	}
	channelModel := model.ChannelModel{
		ID: "model-video", ChannelID: channel.ID, ModelKey: "video-model", Capability: "video",
		Protocol: model.ChannelInterfaceNewAPIVideo, Enabled: true, PriceConfigured: true,
	}
	if err := db.Create(&channel).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&channelModel).Error; err != nil {
		t.Fatal(err)
	}
	input, err := json.Marshal(mtdadaGenerationInput{Mode: "video", Config: providerConfig{ChannelID: channel.ID, Model: "video-model"}})
	if err != nil {
		t.Fatal(err)
	}
	svc := New(repository.New(db), t.TempDir())
	task := model.Task{ID: "task-system", Type: "mtdada_video", ProviderRequestID: "provider-task-1"}
	if !svc.shouldDeferVideoProviderTask(task, string(input), context.DeadlineExceeded) {
		t.Fatal("system-channel task must use the resolved model protocol when deciding query-only recovery")
	}
}

func TestRuntimePolicyDefaultsAndSelfUseModeValidate(t *testing.T) {
	if err := validateRuntimePolicy(defaultRuntimePolicy()); err != nil {
		t.Fatalf("default runtime policy error = %v", err)
	}
	selfUse := selfUseRuntimePolicy()
	if err := validateRuntimePolicy(selfUse); err != nil {
		t.Fatalf("self-use runtime policy error = %v", err)
	}
	if selfUse.Task.WorkerConcurrency != 999 || selfUse.Resource.ResourceUploadMB != 999 {
		t.Fatalf("self-use maxima = worker %d, upload %d", selfUse.Task.WorkerConcurrency, selfUse.Resource.ResourceUploadMB)
	}
}

func TestRuntimePolicyRejectsSingleFileAboveAccountCapacity(t *testing.T) {
	policy := defaultRuntimePolicy()
	policy.Resource.StoredFileGB = 1
	policy.Resource.ResourceUploadMB = 999
	if err := validateRuntimePolicy(policy); err != nil {
		t.Fatalf("999MB should fit in 1GB: %v", err)
	}
	policy.Resource.StoredFileGB = 0
	if err := validateRuntimePolicy(policy); err == nil {
		t.Fatal("zero account capacity should be rejected")
	}
}

func TestRuntimePolicySaveAndResetTakeEffectImmediately(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.SystemSetting{}, &model.AdminAuditEvent{}); err != nil {
		t.Fatal(err)
	}
	svc := New(repository.New(db), t.TempDir())
	actor := &model.User{ID: "admin", Role: model.UserRoleAdmin}
	policy := defaultRuntimePolicy()
	policy.Task.ActiveTaskLimit = 17
	if _, err := svc.UpdateRuntimePolicySetting(actor, policy); err != nil {
		t.Fatal(err)
	}
	effective, err := svc.RuntimePolicy()
	if err != nil || effective.Task.ActiveTaskLimit != 17 {
		t.Fatalf("effective active task limit = %d, error = %v", effective.Task.ActiveTaskLimit, err)
	}
	if _, err := svc.ResetRuntimePolicySetting(actor); err != nil {
		t.Fatal(err)
	}
	effective, err = svc.RuntimePolicy()
	if err != nil || effective.Task.ActiveTaskLimit != 5 {
		t.Fatalf("reset active task limit = %d, error = %v", effective.Task.ActiveTaskLimit, err)
	}
}

func TestRuntimePolicyBackfillsRecycleBinRetentionForLegacyJSON(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.SystemSetting{}); err != nil {
		t.Fatal(err)
	}
	legacy := defaultRuntimePolicy()
	encoded, err := json.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	var value map[string]any
	if err := json.Unmarshal(encoded, &value); err != nil {
		t.Fatal(err)
	}
	resource := value["resource"].(map[string]any)
	delete(resource, "recycleBinRetentionDays")
	encoded, err = json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.SystemSetting{Key: runtimePolicySettingKey, ValueJSON: string(encoded), UpdatedBy: "admin"}).Error; err != nil {
		t.Fatal(err)
	}

	policy, err := New(repository.New(db), t.TempDir()).RuntimePolicy()
	if err != nil {
		t.Fatal(err)
	}
	if policy.Resource.RecycleBinRetentionDays != 30 {
		t.Fatalf("legacy recycle bin retention = %d, want 30", policy.Resource.RecycleBinRetentionDays)
	}
}

func seedPollingChannel(t *testing.T, db *gorm.DB, capability, protocolID, modelKey, baseURL string) providerConfig {
	t.Helper()
	channel := model.ModelChannel{ID: newID(), UserID: "admin", Scope: model.ChannelScopeSystem, Enabled: true, Name: protocolID, BaseURL: baseURL, APIKey: "channel-key", APIFormat: "openai"}
	item := model.ChannelModel{ID: newID(), ChannelID: channel.ID, ModelKey: modelKey, Capability: capability, Protocol: model.ChannelInterfaceType(protocolID), Enabled: true, PriceConfigured: true}
	if err := db.Create(&channel).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&item).Error; err != nil {
		t.Fatal(err)
	}
	return providerConfig{ChannelID: channel.ID, BaseURL: channel.BaseURL, APIKey: channel.APIKey, Model: modelKey, InterfaceType: protocolID}
}
