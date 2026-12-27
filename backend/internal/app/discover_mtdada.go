package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"mtdada/backend/internal/assets"
	"mtdada/backend/internal/kernel"
	"mtdada/backend/internal/model"
	"mtdada/backend/internal/mtdada"
	"mtdada/backend/internal/repository"

	"gorm.io/gorm"
)

const (
	discoverDefaultCategory = "短剧分镜"
	discoverTitleMaxRunes   = 120
	discoverTagMaxCount     = 12
	discoverTagMaxRunes     = 32
)

type DiscoverMtdadaFilter struct {
	Category string `json:"category"`
	Query    string `json:"query"`
	Status   string `json:"status"`
	Sort     string `json:"sort"`
}

type DiscoverMtdadaItem struct {
	ID              string                     `json:"id"`
	SourceMtdadaID  string                     `json:"sourceMtdadaId,omitempty"`
	Title           string                     `json:"title"`
	Description     string                     `json:"description"`
	CoverResourceID string                     `json:"coverResourceId"`
	CoverURL        string                     `json:"coverUrl"`
	Category        string                     `json:"category"`
	Tags            []string                   `json:"tags"`
	NodeCount       int                        `json:"nodeCount"`
	AssetCount      int                        `json:"assetCount"`
	TotalBytes      int64                      `json:"totalBytes"`
	Status          model.DiscoverMtdadaStatus `json:"status"`
	SortOrder       int                        `json:"sortOrder"`
	ViewCount       int64                      `json:"viewCount"`
	LikeCount       int64                      `json:"likeCount"`
	CloneCount      int64                      `json:"cloneCount"`
	Liked           bool                       `json:"liked"`
	PublishedAt     *time.Time                 `json:"publishedAt,omitempty"`
	CreatedAt       time.Time                  `json:"createdAt"`
	UpdatedAt       time.Time                  `json:"updatedAt"`
}

type DiscoverCategoryFacet struct {
	Category string `json:"category"`
	Count    int64  `json:"count"`
}

type DiscoverMtdadaPage struct {
	Items      []DiscoverMtdadaItem    `json:"items"`
	Categories []DiscoverCategoryFacet `json:"categories"`
	Page       int                     `json:"page"`
	PageSize   int                     `json:"pageSize"`
	Total      int64                   `json:"total"`
	HasMore    bool                    `json:"hasMore"`
}

type PublicDiscoverMtdadaDetail struct {
	Item    DiscoverMtdadaItem `json:"item"`
	Project map[string]any     `json:"project"`
}

type DiscoverSourceMtdadaSummary struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Title     string    `json:"title"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type AdminCreateDiscoverMtdadaRequest struct {
	SourceMtdadaID  string   `json:"sourceMtdadaId"`
	Title           string   `json:"title"`
	Description     string   `json:"description"`
	CoverResourceID string   `json:"coverResourceId"`
	Category        string   `json:"category"`
	Tags            []string `json:"tags"`
	SortOrder       int      `json:"sortOrder"`
	PublishNow      bool     `json:"publishNow"`
}

type AdminUpdateDiscoverMtdadaRequest struct {
	Title           *string  `json:"title"`
	Description     *string  `json:"description"`
	CoverResourceID *string  `json:"coverResourceId"`
	Category        *string  `json:"category"`
	Tags            []string `json:"tags"`
	TagsSet         bool     `json:"-"`
	SortOrder       *int     `json:"sortOrder"`
	RefreshSnapshot bool     `json:"refreshSnapshot"`
}

func normalizeDiscoverTitle(raw string, fallback string) (string, error) {
	title := strings.TrimSpace(raw)
	if title == "" {
		title = strings.TrimSpace(fallback)
	}
	if title == "" {
		title = "未命名画布模板"
	}
	if utf8.RuneCountInString(title) > discoverTitleMaxRunes {
		return "", BadAuthRequest(fmt.Sprintf("画布模板标题不能超过 %d 个字符", discoverTitleMaxRunes))
	}
	return title, nil
}

func normalizeDiscoverCategory(raw string) string {
	category := strings.TrimSpace(raw)
	if category == "" {
		return discoverDefaultCategory
	}
	if utf8.RuneCountInString(category) > 40 {
		runes := []rune(category)
		category = string(runes[:40])
	}
	return category
}

func normalizeDiscoverTags(tags []string) ([]string, error) {
	seen := make(map[string]struct{}, len(tags))
	out := make([]string, 0, len(tags))
	for _, raw := range tags {
		tag := strings.TrimSpace(raw)
		if tag == "" {
			continue
		}
		if utf8.RuneCountInString(tag) > discoverTagMaxRunes {
			return nil, BadAuthRequest(fmt.Sprintf("单个标签不能超过 %d 个字符", discoverTagMaxRunes))
		}
		if _, ok := seen[tag]; ok {
			continue
		}
		seen[tag] = struct{}{}
		out = append(out, tag)
		if len(out) > discoverTagMaxCount {
			return nil, BadAuthRequest(fmt.Sprintf("标签最多只能设置 %d 个", discoverTagMaxCount))
		}
	}
	return out, nil
}

func discoverAdminMtdadaResourceURL(discoverID string, resourceID string) string {
	return "/api/admin/discover/mtdada-boards/" + discoverID + "/resources/" + resourceID + "/file"
}

func discoverMtdadaItem(row model.DiscoverMtdada, liked bool, includeSource bool) DiscoverMtdadaItem {
	coverURL := ""
	if strings.TrimSpace(row.CoverResourceID) != "" {
		if includeSource && row.Status != model.DiscoverMtdadaStatusPublished {
			coverURL = discoverAdminMtdadaResourceURL(row.ID, row.CoverResourceID)
		} else {
			coverURL = mtdada.DiscoverMtdadaResourceURL(row.ID, row.CoverResourceID)
		}
	}
	item := DiscoverMtdadaItem{
		ID:              row.ID,
		Title:           row.Title,
		Description:     row.Description,
		CoverResourceID: row.CoverResourceID,
		CoverURL:        coverURL,
		Category:        row.Category,
		Tags:            model.DecodeDiscoverStringSlice(row.TagsJSON),
		NodeCount:       row.NodeCount,
		AssetCount:      row.AssetCount,
		TotalBytes:      row.TotalBytes,
		Status:          row.Status,
		SortOrder:       row.SortOrder,
		ViewCount:       row.ViewCount,
		LikeCount:       row.LikeCount,
		CloneCount:      row.CloneCount,
		Liked:           liked,
		PublishedAt:     row.PublishedAt,
		CreatedAt:       row.CreatedAt,
		UpdatedAt:       row.UpdatedAt,
	}
	if includeSource {
		item.SourceMtdadaID = row.SourceMtdadaID
	}
	return item
}

func (s *Service) resolveDiscoverSnapshotStats(project *model.MtdadaProject, actorID, requestedCoverID, previousCoverID string) (snapshotJSON string, resourceIDs []string, nodeCount int, assetCount int, totalBytes int64, coverID string, err error) {
	snapshotJSON, resourceIDs, nodeCount, err = mtdada.BuildDiscoverSnapshot(project)
	if err != nil {
		return "", nil, 0, 0, 0, "", err
	}
	resList := make([]model.Resource, 0, len(resourceIDs))
	if len(resourceIDs) > 0 {
		for _, resourceID := range resourceIDs {
			resource, resourceErr := s.discoverSourceResource(project, resourceID)
			if resourceErr != nil {
				if errors.Is(resourceErr, gorm.ErrRecordNotFound) {
					return "", nil, 0, 0, 0, "", BadAuthRequest("源画布引用了不存在或无权访问的资源")
				}
				return "", nil, 0, 0, 0, "", resourceErr
			}
			resList = append(resList, *resource)
		}
	}
	firstImageID := ""
	for _, res := range resList {
		if res.Status != model.ResourceStatusReady {
			continue
		}
		assetCount++
		totalBytes += res.Size
		if firstImageID == "" && res.Kind == "image" {
			firstImageID = res.ID
		}
	}
	coverID = strings.TrimSpace(requestedCoverID)
	if coverID == "" {
		coverID = firstImageID
	} else if err := s.validateDiscoverCoverResource(coverID, actorID, previousCoverID, resourceIDs); err != nil {
		return "", nil, 0, 0, 0, "", err
	}
	return snapshotJSON, resourceIDs, nodeCount, assetCount, totalBytes, coverID, nil
}

func (s *Service) validateDiscoverCoverResource(resourceID, actorID, previousCoverID string, snapshotIDs []string) error {
	var resource *model.Resource
	var err error
	switch {
	case containsString(snapshotIDs, resourceID):
		resource, err = s.repo.Resource(resourceID)
	case resourceID == previousCoverID:
		resource, err = s.discoverStandaloneCover(resourceID)
	default:
		resource, err = s.repo.ResourceForUser(actorID, resourceID)
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return BadAuthRequest("指定的封面资源不存在或无权使用")
	}
	if err != nil {
		return err
	}
	if resource.Status != model.ResourceStatusReady {
		return BadAuthRequest("封面资源尚未就绪")
	}
	if resource.Kind != "image" {
		return BadAuthRequest("封面资源必须是图片")
	}
	return nil
}

func (s *Service) discoverStandaloneCover(resourceID string) (*model.Resource, error) {
	resource, err := s.repo.Resource(resourceID)
	if err != nil {
		return nil, err
	}
	if resource.Kind != "image" {
		return nil, gorm.ErrRecordNotFound
	}
	// 旧版本允许按任意资源 ID 保存封面。公开读取仅放行管理员自己上传的独立图片。
	owner, err := s.repo.User(resource.UserID)
	if err != nil {
		return nil, err
	}
	if owner.Role != model.UserRoleAdmin {
		return nil, gorm.ErrRecordNotFound
	}
	return resource, nil
}

func (s *Service) discoverSourceResource(project *model.MtdadaProject, resourceID string) (*model.Resource, error) {
	if project == nil {
		return nil, gorm.ErrRecordNotFound
	}
	resourceID = strings.TrimSpace(resourceID)
	resource, err := s.repo.ResourceForUser(project.UserID, resourceID)
	if err == nil {
		return resource, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	published, err := s.repo.PublishedOfficialResource(resourceID)
	if err != nil {
		return nil, err
	}
	if published {
		return s.repo.Resource(resourceID)
	}
	retained, err := s.repo.RetainedMtdadaOfficialResource(project.UserID, project.ID, resourceID)
	if err != nil {
		return nil, err
	}
	if retained {
		return s.repo.Resource(resourceID)
	}
	return nil, gorm.ErrRecordNotFound
}

func (s *Service) ListPublicDiscoverMtdadaBoards(userID string, page int, pageSize int, filter DiscoverMtdadaFilter) (DiscoverMtdadaPage, error) {
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 60 {
		pageSize = 20
	}
	repoFilter := repository.DiscoverMtdadaFilter{
		Category: filter.Category,
		Query:    filter.Query,
		Sort:     filter.Sort,
	}
	rows, total, err := s.repo.DiscoverMtdadaBoardsPage(page, pageSize, repoFilter, true)
	if err != nil {
		return DiscoverMtdadaPage{}, err
	}
	ids := make([]string, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.ID)
	}
	likedMap, err := s.repo.DiscoverLikedMap(userID, ids)
	if err != nil {
		return DiscoverMtdadaPage{}, err
	}
	items := make([]DiscoverMtdadaItem, 0, len(rows))
	for _, row := range rows {
		items = append(items, discoverMtdadaItem(row, likedMap[row.ID], false))
	}
	facetRows, err := s.repo.DiscoverMtdadaCategories(true)
	if err != nil {
		return DiscoverMtdadaPage{}, err
	}
	categories := make([]DiscoverCategoryFacet, 0, len(facetRows))
	for _, facet := range facetRows {
		if strings.TrimSpace(facet.Key) == "" {
			continue
		}
		categories = append(categories, DiscoverCategoryFacet{Category: facet.Key, Count: facet.Count})
	}
	return DiscoverMtdadaPage{
		Items:      items,
		Categories: categories,
		Page:       page,
		PageSize:   pageSize,
		Total:      total,
		HasMore:    int64(page*pageSize) < total,
	}, nil
}

func (s *Service) GetPublicDiscoverMtdada(userID string, id string) (PublicDiscoverMtdadaDetail, error) {
	row, err := s.repo.DiscoverMtdadaByID(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return PublicDiscoverMtdadaDetail{}, NotFound("发现画布不存在或已下架")
		}
		return PublicDiscoverMtdadaDetail{}, err
	}
	if row.Status != model.DiscoverMtdadaStatusPublished {
		return PublicDiscoverMtdadaDetail{}, NotFound("发现画布不存在或已下架")
	}
	var (
		project   map[string]any
		renderErr error
	)
	if row.Status != model.DiscoverMtdadaStatusPublished {
		project, _, renderErr = mtdada.RenderDiscoverSnapshotWithURLBuilder(row.SnapshotPayloadJSON, func(resourceID string) string {
			return discoverAdminMtdadaResourceURL(row.ID, resourceID)
		})
	} else {
		project, _, renderErr = mtdada.RenderDiscoverSnapshotForPreview(row.ID, row.SnapshotPayloadJSON)
	}
	if renderErr != nil {
		return PublicDiscoverMtdadaDetail{}, renderErr
	}
	_ = s.repo.IncrementDiscoverMtdadaViews(row.ID)
	row.ViewCount++
	likedMap, err := s.repo.DiscoverLikedMap(userID, []string{row.ID})
	if err != nil {
		return PublicDiscoverMtdadaDetail{}, err
	}
	return PublicDiscoverMtdadaDetail{
		Item:    discoverMtdadaItem(*row, likedMap[row.ID], false),
		Project: project,
	}, nil
}

func (s *Service) PrepareDiscoverMtdadaResourceDelivery(discoverID string, resourceID string, options assets.AccessOptions, rangeHeader string) (*ResourceDelivery, error) {
	row, err := s.repo.DiscoverMtdadaByID(discoverID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, NotFound("发现画布资源不存在")
		}
		return nil, err
	}
	if row.Status != model.DiscoverMtdadaStatusPublished {
		return nil, NotFound("发现画布资源不存在")
	}
	return s.deliverDiscoverMtdadaResource(row, resourceID, options, rangeHeader)
}

func (s *Service) PrepareAdminDiscoverMtdadaResourceDelivery(actor *model.User, discoverID string, resourceID string, options assets.AccessOptions, rangeHeader string) (*ResourceDelivery, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	row, err := s.repo.DiscoverMtdadaByID(discoverID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, NotFound("发现画布资源不存在")
		}
		return nil, err
	}
	return s.deliverDiscoverMtdadaResource(row, resourceID, options, rangeHeader)
}

func (s *Service) deliverDiscoverMtdadaResource(row *model.DiscoverMtdada, resourceID string, options assets.AccessOptions, rangeHeader string) (*ResourceDelivery, error) {
	options, err := assets.NormalizeAccessOptions(options, false)
	if err != nil {
		return nil, err
	}
	resourceID = strings.TrimSpace(resourceID)
	if resourceID == "" {
		return nil, NotFound("发现画布资源不存在")
	}
	var resource *model.Resource
	switch {
	case containsString(model.DecodeDiscoverStringSlice(row.SnapshotResourceIDsJSON), resourceID):
		resource, err = s.discoverSnapshotResource(row, resourceID)
	case resourceID == strings.TrimSpace(row.CoverResourceID):
		resource, err = s.discoverStandaloneCover(resourceID)
	default:
		return nil, NotFound("发现画布资源不存在")
	}
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, NotFound("发现画布资源不存在")
		}
		return nil, err
	}
	if resource.Status != model.ResourceStatusReady {
		return nil, NotFound("发现画布资源尚未就绪")
	}
	return s.prepareResourceDelivery(resource.UserID, resource, options, rangeHeader)
}

func (s *Service) discoverSnapshotResource(row *model.DiscoverMtdada, resourceID string) (*model.Resource, error) {
	resource, err := s.repo.Resource(resourceID)
	if err != nil {
		return nil, err
	}
	if resource.UserID == row.SourceUserID {
		return resource, nil
	}
	published, err := s.repo.PublishedOfficialResource(resourceID)
	if err != nil {
		return nil, err
	}
	if published {
		return resource, nil
	}
	if row.SourceMtdadaID != "" {
		retained, retainedErr := s.repo.RetainedMtdadaOfficialResource(row.SourceUserID, row.SourceMtdadaID, resourceID)
		if retainedErr != nil {
			return nil, retainedErr
		}
		if retained {
			return resource, nil
		}
	}
	// A published official resource may be unpublished after the snapshot was
	// created. The discover row protects that retained reference even when the
	// source mtdada has since been removed.
	official, officialErr := s.repo.OfficialAssetByResourceID(resourceID)
	if officialErr == nil && official.PublishedAt != nil {
		return resource, nil
	}
	if officialErr != nil && !errors.Is(officialErr, gorm.ErrRecordNotFound) {
		return nil, officialErr
	}
	return nil, gorm.ErrRecordNotFound
}

func (s *Service) ToggleDiscoverMtdadaLike(userID string, discoverID string) (bool, int64, error) {
	if strings.TrimSpace(userID) == "" {
		return false, 0, Unauthorized("请先登录")
	}
	liked, count, err := s.repo.ToggleDiscoverMtdadaLike(strings.TrimSpace(discoverID), userID, newID())
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, 0, NotFound("发现画布不存在或已下架")
	}
	return liked, count, err
}

func (s *Service) AdminListDiscoverSourceMtdadaBoards(actor *model.User, queryText string, limit int) ([]DiscoverSourceMtdadaSummary, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return nil, err
	}
	projects, err := s.repo.AdminListSourceMtdadaProjects(queryText, limit)
	if err != nil {
		return nil, err
	}
	out := make([]DiscoverSourceMtdadaSummary, 0, len(projects))
	for _, project := range projects {
		out = append(out, DiscoverSourceMtdadaSummary{
			ID:        project.ID,
			UserID:    project.UserID,
			Title:     kernel.DefaultString(project.Title, "未命名画布"),
			UpdatedAt: project.UpdatedAt,
		})
	}
	return out, nil
}

func (s *Service) AdminListDiscoverMtdadaBoards(actor *model.User, page int, pageSize int, filter DiscoverMtdadaFilter) (DiscoverMtdadaPage, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return DiscoverMtdadaPage{}, err
	}
	if page <= 0 {
		page = 1
	}
	if pageSize <= 0 || pageSize > 100 {
		pageSize = 20
	}
	rows, total, err := s.repo.DiscoverMtdadaBoardsPage(page, pageSize, repository.DiscoverMtdadaFilter{
		Category: filter.Category,
		Query:    filter.Query,
		Status:   filter.Status,
		Sort:     filter.Sort,
	}, false)
	if err != nil {
		return DiscoverMtdadaPage{}, err
	}
	items := make([]DiscoverMtdadaItem, 0, len(rows))
	for _, row := range rows {
		items = append(items, discoverMtdadaItem(row, false, true))
	}
	facetRows, err := s.repo.DiscoverMtdadaCategories(false)
	if err != nil {
		return DiscoverMtdadaPage{}, err
	}
	categories := make([]DiscoverCategoryFacet, 0, len(facetRows))
	for _, facet := range facetRows {
		if strings.TrimSpace(facet.Key) == "" {
			continue
		}
		categories = append(categories, DiscoverCategoryFacet{Category: facet.Key, Count: facet.Count})
	}
	return DiscoverMtdadaPage{
		Items:      items,
		Categories: categories,
		Page:       page,
		PageSize:   pageSize,
		Total:      total,
		HasMore:    int64(page*pageSize) < total,
	}, nil
}

func (s *Service) AdminGetDiscoverMtdada(actor *model.User, id string) (PublicDiscoverMtdadaDetail, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return PublicDiscoverMtdadaDetail{}, err
	}
	row, err := s.repo.DiscoverMtdadaByID(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return PublicDiscoverMtdadaDetail{}, NotFound("发现画布不存在")
		}
		return PublicDiscoverMtdadaDetail{}, err
	}
	var (
		project   map[string]any
		renderErr error
	)
	if row.Status != model.DiscoverMtdadaStatusPublished {
		project, _, renderErr = mtdada.RenderDiscoverSnapshotWithURLBuilder(row.SnapshotPayloadJSON, func(resourceID string) string {
			return discoverAdminMtdadaResourceURL(row.ID, resourceID)
		})
	} else {
		project, _, renderErr = mtdada.RenderDiscoverSnapshotForPreview(row.ID, row.SnapshotPayloadJSON)
	}
	if renderErr != nil {
		return PublicDiscoverMtdadaDetail{}, renderErr
	}
	return PublicDiscoverMtdadaDetail{
		Item:    discoverMtdadaItem(*row, false, true),
		Project: project,
	}, nil
}

func (s *Service) AdminCreateDiscoverMtdada(actor *model.User, req AdminCreateDiscoverMtdadaRequest) (DiscoverMtdadaItem, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return DiscoverMtdadaItem{}, err
	}
	sourceID := strings.TrimSpace(req.SourceMtdadaID)
	if sourceID == "" {
		return DiscoverMtdadaItem{}, BadAuthRequest("请选择要上架的源画布")
	}
	project, err := s.repo.MtdadaProjectByID(sourceID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return DiscoverMtdadaItem{}, NotFound("源画布不存在")
		}
		return DiscoverMtdadaItem{}, err
	}
	title, err := normalizeDiscoverTitle(req.Title, project.Title)
	if err != nil {
		return DiscoverMtdadaItem{}, err
	}
	tags, err := normalizeDiscoverTags(req.Tags)
	if err != nil {
		return DiscoverMtdadaItem{}, err
	}
	snapshotJSON, resourceIDs, nodeCount, assetCount, totalBytes, coverID, err := s.resolveDiscoverSnapshotStats(project, actor.ID, req.CoverResourceID, "")
	if err != nil {
		return DiscoverMtdadaItem{}, err
	}
	now := time.Now().UTC()
	status := model.DiscoverMtdadaStatusDraft
	var publishedAt *time.Time
	if req.PublishNow {
		status = model.DiscoverMtdadaStatusPublished
		publishedAt = &now
	}
	row := &model.DiscoverMtdada{
		ID:                      newID(),
		SourceMtdadaID:          project.ID,
		SourceUserID:            project.UserID,
		Title:                   title,
		Description:             strings.TrimSpace(req.Description),
		CoverResourceID:         coverID,
		Category:                normalizeDiscoverCategory(req.Category),
		TagsJSON:                model.EncodeDiscoverStringSlice(tags),
		SnapshotPayloadJSON:     snapshotJSON,
		SnapshotResourceIDsJSON: model.EncodeDiscoverStringSlice(resourceIDs),
		NodeCount:               nodeCount,
		AssetCount:              assetCount,
		TotalBytes:              totalBytes,
		Status:                  status,
		SortOrder:               req.SortOrder,
		CreatedBy:               actor.ID,
		PublishedAt:             publishedAt,
		CreatedAt:               now,
		UpdatedAt:               now,
	}
	if err := s.repo.CreateDiscoverMtdada(row); err != nil {
		return DiscoverMtdadaItem{}, err
	}
	_ = s.appendAdminAudit(actor, "discover_mtdada.create", "discover_mtdada", row.ID, "创建发现画布快照："+row.Title, map[string]any{
		"sourceMtdadaId": row.SourceMtdadaID,
		"publishNow":     req.PublishNow,
	})
	return discoverMtdadaItem(*row, false, true), nil
}

func (s *Service) AdminUpdateDiscoverMtdada(actor *model.User, id string, req AdminUpdateDiscoverMtdadaRequest) (DiscoverMtdadaItem, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return DiscoverMtdadaItem{}, err
	}
	row, err := s.repo.DiscoverMtdadaByID(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return DiscoverMtdadaItem{}, NotFound("发现画布不存在")
		}
		return DiscoverMtdadaItem{}, err
	}
	fields := map[string]any{}
	if req.Title != nil {
		title, titleErr := normalizeDiscoverTitle(*req.Title, row.Title)
		if titleErr != nil {
			return DiscoverMtdadaItem{}, titleErr
		}
		fields["title"] = title
	}
	if req.Description != nil {
		fields["description"] = strings.TrimSpace(*req.Description)
	}
	if req.Category != nil {
		fields["category"] = normalizeDiscoverCategory(*req.Category)
	}
	if req.TagsSet {
		tags, tagErr := normalizeDiscoverTags(req.Tags)
		if tagErr != nil {
			return DiscoverMtdadaItem{}, tagErr
		}
		fields["tags_json"] = model.EncodeDiscoverStringSlice(tags)
	}
	if req.SortOrder != nil {
		fields["sort_order"] = *req.SortOrder
	}
	if req.RefreshSnapshot {
		project, projErr := s.repo.MtdadaProjectByID(row.SourceMtdadaID)
		if projErr != nil {
			if errors.Is(projErr, gorm.ErrRecordNotFound) {
				return DiscoverMtdadaItem{}, NotFound("源画布已被删除，无法刷新快照")
			}
			return DiscoverMtdadaItem{}, projErr
		}
		requestedCover := row.CoverResourceID
		if req.CoverResourceID != nil {
			requestedCover = *req.CoverResourceID
		}
		snapshotJSON, resourceIDs, nodeCount, assetCount, totalBytes, coverID, snapErr := s.resolveDiscoverSnapshotStats(project, actor.ID, requestedCover, row.CoverResourceID)
		if snapErr != nil {
			return DiscoverMtdadaItem{}, snapErr
		}
		fields["snapshot_payload_json"] = snapshotJSON
		fields["snapshot_resource_ids_json"] = model.EncodeDiscoverStringSlice(resourceIDs)
		fields["node_count"] = nodeCount
		fields["asset_count"] = assetCount
		fields["total_bytes"] = totalBytes
		fields["cover_resource_id"] = coverID
	} else if req.CoverResourceID != nil {
		coverID := strings.TrimSpace(*req.CoverResourceID)
		if coverID != "" {
			if err := s.validateDiscoverCoverResource(coverID, actor.ID, row.CoverResourceID, model.DecodeDiscoverStringSlice(row.SnapshotResourceIDsJSON)); err != nil {
				return DiscoverMtdadaItem{}, err
			}
		}
		fields["cover_resource_id"] = coverID
	}
	if len(fields) == 0 {
		return discoverMtdadaItem(*row, false, true), nil
	}
	fields["updated_at"] = time.Now().UTC()
	if err := s.repo.UpdateDiscoverMtdadaFields(row.ID, fields); err != nil {
		return DiscoverMtdadaItem{}, err
	}
	updated, err := s.repo.DiscoverMtdadaByID(row.ID)
	if err != nil {
		return DiscoverMtdadaItem{}, err
	}
	_ = s.appendAdminAudit(actor, "discover_mtdada.update", "discover_mtdada", row.ID, "更新发现画布："+updated.Title, nil)
	return discoverMtdadaItem(*updated, false, true), nil
}

func (s *Service) setDiscoverMtdadaStatus(actor *model.User, id string, target model.DiscoverMtdadaStatus) (DiscoverMtdadaItem, error) {
	if err := s.RequireAdmin(actor); err != nil {
		return DiscoverMtdadaItem{}, err
	}
	row, err := s.repo.DiscoverMtdadaByID(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return DiscoverMtdadaItem{}, NotFound("发现画布不存在")
		}
		return DiscoverMtdadaItem{}, err
	}
	now := time.Now().UTC()
	fields := map[string]any{
		"status":     target,
		"updated_at": now,
	}
	if target == model.DiscoverMtdadaStatusPublished && row.PublishedAt == nil {
		fields["published_at"] = &now
	}
	if err := s.repo.UpdateDiscoverMtdadaFields(row.ID, fields); err != nil {
		return DiscoverMtdadaItem{}, err
	}
	updated, err := s.repo.DiscoverMtdadaByID(row.ID)
	if err != nil {
		return DiscoverMtdadaItem{}, err
	}
	action := "discover_mtdada.unpublish"
	summary := "下架发现画布：" + updated.Title
	if target == model.DiscoverMtdadaStatusPublished {
		action = "discover_mtdada.publish"
		summary = "上架发现画布：" + updated.Title
	}
	_ = s.appendAdminAudit(actor, action, "discover_mtdada", row.ID, summary, nil)
	return discoverMtdadaItem(*updated, false, true), nil
}

func (s *Service) AdminPublishDiscoverMtdada(actor *model.User, id string) (DiscoverMtdadaItem, error) {
	return s.setDiscoverMtdadaStatus(actor, id, model.DiscoverMtdadaStatusPublished)
}

func (s *Service) AdminUnpublishDiscoverMtdada(actor *model.User, id string) (DiscoverMtdadaItem, error) {
	return s.setDiscoverMtdadaStatus(actor, id, model.DiscoverMtdadaStatusUnpublished)
}

func (s *Service) AdminDeleteDiscoverMtdada(actor *model.User, id string) error {
	if err := s.RequireAdmin(actor); err != nil {
		return err
	}
	row, err := s.repo.DiscoverMtdadaByID(id)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return NotFound("发现画布不存在")
		}
		return err
	}
	if row.Status == model.DiscoverMtdadaStatusPublished {
		return BadAuthRequest("已上架的发现画布不能直接删除，请先下架")
	}
	if err := s.repo.SoftDeleteDiscoverMtdada(row.ID, time.Now().UTC()); err != nil {
		return err
	}
	_ = s.appendAdminAudit(actor, "discover_mtdada.delete", "discover_mtdada", row.ID, "删除发现画布："+row.Title, nil)
	return nil
}

// unused helper prevention if needed
var _ = json.Marshal
