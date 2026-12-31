package app

import (
	"fmt"
	"time"

	"mtdada/backend/internal/model"
	"mtdada/backend/internal/repository"
)

func structuredBytes(usage repository.UserStorageUsage) int64 {
	return usage.AssetBytes + usage.MtdadaBytes
}

func validateStructuredStorageQuotaWithPolicy(usage repository.UserStorageUsage, kind string, creating bool, deltaBytes int64, policy RuntimeResourcePolicy) error {
	if structuredBytes(usage)+deltaBytes > megabytes(policy.StructuredDataMB) {
		return QuotaExceeded(fmt.Sprintf("账号画布和素材数据已达到 %dMB 上限，请先删除不需要的内容", policy.StructuredDataMB))
	}
	if !creating {
		return nil
	}
	switch kind {
	case "asset":
		if usage.AssetCount >= policy.AssetCount {
			return QuotaExceeded(fmt.Sprintf("账号素材数量已达到 %d 个上限", policy.AssetCount))
		}
	case "mtdada":
		if usage.MtdadaCount >= policy.MtdadaCount {
			return QuotaExceeded(fmt.Sprintf("账号画布数量已达到 %d 个上限", policy.MtdadaCount))
		}
	}
	return nil
}

func validateTaskStorageQuotaWithPolicy(usage repository.UserStorageUsage, incomingBytes int64, policy RuntimeResourcePolicy) error {
	if usage.TaskCount >= policy.TaskCount {
		return QuotaExceeded(fmt.Sprintf("账号任务历史已达到 %d 条上限，请联系管理员归档", policy.TaskCount))
	}
	return validateTaskDataGrowthQuotaWithPolicy(usage, incomingBytes, policy)
}

func validateTaskDataGrowthQuotaWithPolicy(usage repository.UserStorageUsage, incomingBytes int64, policy RuntimeResourcePolicy) error {
	if usage.TaskBytes+incomingBytes > gigabytes(policy.TaskDataGB) {
		return QuotaExceeded(fmt.Sprintf("账号任务历史数据已达到 %dGB 上限，请联系管理员归档", policy.TaskDataGB))
	}
	return nil
}

func validateAPICallLogQuotaWithPolicy(usage repository.UserStorageUsage, incomingBytes int64, policy RuntimeResourcePolicy) error {
	if usage.APICallCount >= policy.APICallLogCount {
		return QuotaExceeded(fmt.Sprintf("账号上游请求日志已达到 %d 条上限，请联系管理员归档", policy.APICallLogCount))
	}
	return validateTaskDataGrowthQuotaWithPolicy(usage, incomingBytes, policy)
}

func validateStructuredReplacementQuotaWithPolicy(usage repository.UserStorageUsage, kind string, count int, bytes int64, policy RuntimeResourcePolicy) error {
	deltaBytes := bytes
	switch kind {
	case "asset":
		if int64(count) > policy.AssetCount {
			return QuotaExceeded(fmt.Sprintf("账号素材数量不能超过 %d 个", policy.AssetCount))
		}
		deltaBytes -= usage.AssetBytes
	case "mtdada":
		if int64(count) > policy.MtdadaCount {
			return QuotaExceeded(fmt.Sprintf("账号画布数量不能超过 %d 个", policy.MtdadaCount))
		}
		deltaBytes -= usage.MtdadaBytes
	}
	return validateStructuredStorageQuotaWithPolicy(usage, kind, false, deltaBytes, policy)
}

const taskStorageUsageCacheTTL = 15 * time.Second

type taskStorageUsageEntry struct {
	usage     repository.UserStorageUsage
	fetchedAt time.Time
}

func (s *Service) taskStorageUsageLocked(repo *repository.Repository, userID string, incomingBytes int64, policy RuntimeResourcePolicy) (repository.UserStorageUsage, error) {
	if s != nil && s.taskStorageUsageCache != nil {
		if entry, ok := s.taskStorageUsageCache[userID]; ok && time.Since(entry.fetchedAt) < taskStorageUsageCacheTTL {
			nearCount := policy.TaskCount > 0 && entry.usage.TaskCount+1 >= policy.TaskCount*3/4
			nearBytes := policy.TaskDataGB > 0 && entry.usage.TaskBytes+max(int64(0), incomingBytes) >= gigabytes(policy.TaskDataGB)*3/4
			if !nearCount && !nearBytes {
				return entry.usage, nil
			}
		}
	}
	usage, err := repo.UserTaskStorageUsage(userID)
	if err != nil {
		return usage, err
	}
	if s != nil {
		if s.taskStorageUsageCache == nil {
			s.taskStorageUsageCache = make(map[string]taskStorageUsageEntry)
		}
		s.taskStorageUsageCache[userID] = taskStorageUsageEntry{usage: usage, fetchedAt: time.Now()}
	}
	return usage, nil
}

func (s *Service) recordTaskStorageDeltaLocked(userID string, countDelta int64, bytesDelta int64) {
	if s == nil || s.taskStorageUsageCache == nil {
		return
	}
	entry, ok := s.taskStorageUsageCache[userID]
	if !ok {
		return
	}
	entry.usage.TaskCount = max(int64(0), entry.usage.TaskCount+countDelta)
	entry.usage.TaskBytes = max(int64(0), entry.usage.TaskBytes+bytesDelta)
	s.taskStorageUsageCache[userID] = entry
}

func (s *Service) createTaskWithStorageQuotaLocked(repo *repository.Repository, task *model.Task, billingOrder *model.BillingOrder, policy RuntimePolicySetting) error {
	incomingBytes := int64(len([]byte(task.Prompt)) + len([]byte(task.InputJSON)) + len([]byte(task.Error)))
	usage, err := s.taskStorageUsageLocked(repo, task.UserID, incomingBytes, policy.Resource)
	if err != nil {
		return err
	}
	if err := validateTaskStorageQuotaWithPolicy(usage, incomingBytes, policy.Resource); err != nil {
		return err
	}
	if billingOrder != nil {
		err = repo.CreateTaskWithCreditReservation(task, billingOrder, policy.Task.ActiveTaskLimit)
	} else {
		err = repo.CreateTaskWithActiveLimit(task, policy.Task.ActiveTaskLimit)
	}
	if err == nil {
		s.recordTaskStorageDeltaLocked(task.UserID, 1, incomingBytes)
	}
	return err
}

func (s *Service) createTaskWithinStorageQuota(task *model.Task, billingOrder *model.BillingOrder, policy RuntimePolicySetting) error {
	s.storageMu.Lock()
	err := func() error {
		defer s.storageMu.Unlock()
		return s.createTaskWithStorageQuotaLocked(s.repo, task, billingOrder, policy)
	}()
	if err == nil {
		s.wakeTaskDispatcher()
	}
	return err
}

// 任务完成会同时扩张任务历史和画布操作数据，必须在同一临界区核算并原子写入。
func (s *Service) saveTaskCompletionWithinStorageQuota(task *model.Task, resultJSON []byte, opsJSON []byte, hasMtdadaOps bool) error {
	policy, err := s.RuntimePolicy()
	if err != nil {
		return err
	}
	s.storageMu.Lock()
	defer s.storageMu.Unlock()

	publicInputJSON := publicTaskInputJSON(task.InputJSON)
	taskDelta := int64(len(resultJSON) + len(publicInputJSON) - len(task.ResultJSON) - len(task.InputJSON))

	results := make([]model.Result, 0, 2)
	if hasMtdadaOps {
		results = append(results, model.Result{ID: newID(), UserID: task.UserID, TaskID: task.ID, Kind: "mtdada_ops", Payload: string(opsJSON)})
	}
	for index := range results {
		taskDelta += int64(len(results[index].URL) + len(results[index].Payload))
	}

	usage, err := s.taskStorageUsageLocked(s.repo, task.UserID, taskDelta, policy.Resource)
	if err != nil {
		return err
	}
	var register func(*repository.Repository) error
	if err := validateTaskDataGrowthQuotaWithPolicy(usage, taskDelta, policy.Resource); err != nil {
		return err
	}
	expectedStatus := task.Status
	completed := *task
	completed.Status = model.TaskStatusSucceeded
	completed.Stage = "任务完成"
	completed.Progress = 100
	completed.ResultJSON = string(resultJSON)
	completed.InputJSON = publicInputJSON
	completed.CompletedAt = ptr(time.Now())
	if task.MediaRecoveryJSON != "" {
		completed.MediaStage = "completed"
		register = func(repo *repository.Repository) error {
			writer := &Service{repo: repo, dataDir: s.dataDir}
			return writer.registerRecoveredMediaAssets(completed)
		}
	}
	if err := s.repo.SaveTaskCompletionWithRegistration(&completed, expectedStatus, results, register); err != nil {
		return err
	}
	s.recordTaskStorageDeltaLocked(task.UserID, 0, taskDelta)
	*task = completed
	return nil
}
