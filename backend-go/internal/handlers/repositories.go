package handlers

import (
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"devnest/internal/cache"
	"devnest/internal/db"
	"devnest/internal/middleware"
	"devnest/internal/models"
	"devnest/internal/schemas"
	"devnest/internal/worker"

	"github.com/gin-gonic/gin"
)

type RepositoryHandler struct{}

func NewRepositoryHandler() *RepositoryHandler {
	return &RepositoryHandler{}
}

// ListRepositories handles GET /repositories
func (h *RepositoryHandler) ListRepositories(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	orgID := uint(queryInt(c, "org_id", 0))
	if orgID == 0 {
		org, _ := db.EnsureUserWorkspace(user)
		if org != nil {
			orgID = org.ID
		}
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, orgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Not a member of this organization"})
		return
	}

	var repos []models.Repository
	db.DB.Where("org_id = ?", orgID).Order("importance DESC, created_at DESC").Find(&repos)
	c.JSON(http.StatusOK, repos)
}

// ConnectRepository handles POST /repositories
func (h *RepositoryHandler) ConnectRepository(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	var body schemas.RepositoryConnectRequest
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, body.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Not a member of this organization"})
		return
	}

	parts := strings.Split(strings.TrimSpace(body.FullName), "/")
	owner := user.Username
	name := strings.TrimSpace(body.FullName)
	fullName := fmt.Sprintf("%s/%s", owner, name)
	if len(parts) >= 2 {
		owner = parts[0]
		name = parts[1]
		fullName = fmt.Sprintf("%s/%s", owner, name)
	}

	lang := body.Language
	if lang == "" {
		lang = "Go"
	}
	imp := body.Importance
	if imp <= 0 {
		imp = 18
	}
	desc := body.Description
	if desc == "" {
		desc = fmt.Sprintf("Connected GitHub repository %s monitored by DevPulse", fullName)
	}

	now := time.Now().UTC()
	repo := models.Repository{
		GitHubID:      now.UnixNano()%9000000 + 200000,
		OrgID:         body.OrgID,
		FullName:      fullName,
		Name:          name,
		Owner:         owner,
		Description:   desc,
		DefaultBranch: "main",
		HTMLURL:       fmt.Sprintf("https://github.com/%s", fullName),
		Language:      lang,
		Stars:         42,
		CIReliability: 96.0,
		Importance:    imp,
		LastSyncedAt:  &now,
	}

	if err := db.DB.Create(&repo).Error; err != nil {
		c.JSON(http.StatusConflict, gin.H{"detail": "Repository already connected"})
		return
	}

	// Enqueue asynchronous initial sync job
	job, _ := worker.EnqueueJob("github.initial_sync", map[string]interface{}{
		"repo_id":   repo.ID,
		"full_name": repo.FullName,
	})

	if cache.Default != nil {
		cache.Default.InvalidatePrefix("dashboard:")
	}

	c.JSON(http.StatusCreated, gin.H{
		"repository": repo,
		"sync_job":   job,
	})
}

// GetRepository handles GET /repositories/:id
func (h *RepositoryHandler) GetRepository(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	id, err := parseID(c)
	if err != nil {
		return
	}

	var repo models.Repository
	if err := db.DB.First(&repo, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Repository not found"})
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, repo.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	c.JSON(http.StatusOK, repo)
}

// SyncRepository handles POST /repositories/:id/sync
func (h *RepositoryHandler) SyncRepository(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	id, err := parseID(c)
	if err != nil {
		return
	}

	var repo models.Repository
	if err := db.DB.First(&repo, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Repository not found"})
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, repo.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	job, err := worker.EnqueueJob("github.initial_sync", map[string]interface{}{
		"repo_id":   repo.ID,
		"full_name": repo.FullName,
		"user_id":   user.ID,
	})
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}

	c.JSON(http.StatusAccepted, gin.H{
		"status":  "queued",
		"message": fmt.Sprintf("Sync job #%d queued for %s", job.ID, repo.FullName),
		"job":     job,
	})
}

// ListIssues handles GET /repositories/:id/issues
func (h *RepositoryHandler) ListIssues(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	repoID, err := parseID(c)
	if err != nil {
		return
	}

	var repo models.Repository
	if err := db.DB.First(&repo, repoID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Repository not found"})
		return
	}
	if _, ok := middleware.CheckOrgMembership(user.ID, repo.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	page := queryInt(c, "page", 1)
	limit := queryInt(c, "limit", 20)
	state := c.Query("state")
	search := c.Query("search")
	category := c.Query("category")

	query := db.DB.Model(&models.Issue{}).Where("repo_id = ?", repoID)
	if state != "" && state != "all" {
		query = query.Where("state = ?", state)
	}
	if category != "" && category != "all" {
		query = query.Where("ai_category = ?", category)
	}
	if search != "" {
		like := "%" + strings.ToLower(search) + "%"
		query = query.Where("LOWER(title) LIKE ? OR LOWER(labels) LIKE ?", like, like)
	}

	var total int64
	query.Count(&total)

	var issues []models.Issue
	offset := (page - 1) * limit
	query.Order("opened_at DESC").Offset(offset).Limit(limit).Find(&issues)

	totalPages := int(math.Ceil(float64(total) / float64(limit)))
	if totalPages < 1 {
		totalPages = 1
	}

	c.JSON(http.StatusOK, gin.H{
		"items":       issues,
		"page":        page,
		"limit":       limit,
		"total":       total,
		"total_pages": totalPages,
	})
}

// CreateIssue handles POST /repositories/:id/issues
func (h *RepositoryHandler) CreateIssue(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	repoID, err := parseID(c)
	if err != nil {
		return
	}

	var repo models.Repository
	if err := db.DB.First(&repo, repoID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Repository not found"})
		return
	}
	if _, ok := middleware.CheckOrgMembership(user.ID, repo.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	var body schemas.IssueCreate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	var count int64
	db.DB.Model(&models.Issue{}).Where("repo_id = ?", repo.ID).Count(&count)

	now := time.Now().UTC()
	author := body.AuthorLogin
	if author == "" {
		author = user.Username
	}
	issue := models.Issue{
		RepoID:      repo.ID,
		GitHubID:    now.UnixNano() % 9000000,
		Number:      int(count) + 50,
		Title:       body.Title,
		Body:        body.Body,
		State:       "open",
		Labels:      body.Labels,
		AssigneeID:  &user.ID,
		AuthorLogin: author,
		OpenedAt:    now,
	}
	worker.ClassifyIssueStruct(&issue)
	db.DB.Create(&issue)

	_, _ = worker.EnqueueJob("ai.classify_issue", map[string]interface{}{
		"issue_id": issue.ID,
		"repo_id":  repo.ID,
	})
	_ = worker.RefreshRepositoryMetrics(repo.ID)
	worker.RecomputeDeveloperInbox(user.ID, repo.OrgID)

	if cache.Default != nil {
		cache.Default.InvalidatePrefix("dashboard:")
		cache.Default.InvalidatePrefix("analytics:")
	}

	c.JSON(http.StatusCreated, issue)
}

// UpdateIssue handles PATCH /repositories/:id/issues/:issueId
func (h *RepositoryHandler) UpdateIssue(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	repoID, err := parseID(c)
	if err != nil {
		return
	}
	issueID, err := strconv.ParseInt(c.Param("issueId"), 10, 64)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"detail": "Invalid issue ID"})
		return
	}

	var repo models.Repository
	if err := db.DB.First(&repo, repoID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Repository not found"})
		return
	}
	if _, ok := middleware.CheckOrgMembership(user.ID, repo.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	var issue models.Issue
	if err := db.DB.Where("id = ? AND repo_id = ?", issueID, repo.ID).First(&issue).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Issue not found"})
		return
	}

	var body schemas.IssueUpdate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	if body.State != nil {
		issue.State = *body.State
		if issue.State == "closed" {
			now := time.Now().UTC()
			issue.ClosedAt = &now
			db.DB.Model(&models.InboxItem{}).
				Where("ref_type = ? AND ref_id = ?", "issue", issue.ID).
				Update("status", "resolved")
		}
	}
	if body.Labels != nil {
		issue.Labels = *body.Labels
	}
	if body.AICategory != nil {
		issue.AICategory = *body.AICategory
	}
	if body.AIPriority != nil {
		issue.AIPriority = *body.AIPriority
	}

	db.DB.Save(&issue)
	_ = worker.RefreshRepositoryMetrics(repo.ID)
	worker.RecomputeDeveloperInbox(user.ID, repo.OrgID)

	if cache.Default != nil {
		cache.Default.InvalidatePrefix("dashboard:")
		cache.Default.InvalidatePrefix("analytics:")
	}

	c.JSON(http.StatusOK, issue)
}

// ListPullRequests handles GET /repositories/:id/pull-requests
func (h *RepositoryHandler) ListPullRequests(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	repoID, err := parseID(c)
	if err != nil {
		return
	}

	var repo models.Repository
	if err := db.DB.First(&repo, repoID).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Repository not found"})
		return
	}
	if _, ok := middleware.CheckOrgMembership(user.ID, repo.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	state := c.Query("state")
	ciState := c.Query("ci_state")

	query := db.DB.Model(&models.PullRequest{}).Where("repo_id = ?", repoID)
	if state != "" && state != "all" {
		query = query.Where("state = ?", state)
	}
	if ciState != "" && ciState != "all" {
		query = query.Where("ci_state = ?", ciState)
	}

	var prs []models.PullRequest
	query.Order("opened_at DESC").Find(&prs)

	c.JSON(http.StatusOK, gin.H{
		"items": prs,
		"total": len(prs),
	})
}

