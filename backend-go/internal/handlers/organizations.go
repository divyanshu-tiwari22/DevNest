package handlers

import (
	"fmt"
	"net/http"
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

type WorkspaceHandler struct{}

func NewWorkspaceHandler() *WorkspaceHandler {
	return &WorkspaceHandler{}
}

// ListOrganizations handles GET /organizations
func (h *WorkspaceHandler) ListOrganizations(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	if user == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"detail": "Unauthorized"})
		return
	}

	_, _ = db.EnsureUserWorkspace(user)

	var memberships []models.OrganizationMember
	db.DB.Where("user_id = ?", user.ID).Find(&memberships)

	result := make([]schemas.OrganizationResponse, 0, len(memberships))
	for _, m := range memberships {
		var org models.Organization
		if err := db.DB.First(&org, m.OrgID).Error; err != nil {
			continue
		}
		var memberCount int64
		var repoCount int64
		db.DB.Model(&models.OrganizationMember{}).Where("org_id = ?", org.ID).Count(&memberCount)
		db.DB.Model(&models.Repository{}).Where("org_id = ?", org.ID).Count(&repoCount)

		result = append(result, schemas.OrganizationResponse{
			ID:          org.ID,
			Name:        org.Name,
			Slug:        org.Slug,
			Description: org.Description,
			Role:        m.Role,
			MemberCount: memberCount,
			RepoCount:   repoCount,
			CreatedAt:   org.CreatedAt,
		})
	}

	c.JSON(http.StatusOK, result)
}

// CreateOrganization handles POST /organizations
func (h *WorkspaceHandler) CreateOrganization(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	var body schemas.OrganizationCreate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	slug := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(body.Name), " ", "-"))
	slug = fmt.Sprintf("%s-%d", slug, time.Now().Unix()%10000)

	org := models.Organization{
		Name:        body.Name,
		Slug:        slug,
		Description: body.Description,
	}
	if err := db.DB.Create(&org).Error; err != nil {
		c.JSON(http.StatusConflict, gin.H{"detail": "Could not create organization"})
		return
	}

	member := models.OrganizationMember{
		OrgID:  org.ID,
		UserID: user.ID,
		Role:   "owner",
	}
	db.DB.Create(&member)

	c.JSON(http.StatusCreated, schemas.OrganizationResponse{
		ID:          org.ID,
		Name:        org.Name,
		Slug:        org.Slug,
		Description: org.Description,
		Role:        "owner",
		MemberCount: 1,
		RepoCount:   0,
		CreatedAt:   org.CreatedAt,
	})
}

// ListMembers handles GET /organizations/:id/members
func (h *WorkspaceHandler) ListMembers(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	orgID, err := parseID(c)
	if err != nil {
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, uint(orgID)); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Not a member of this organization"})
		return
	}

	var members []models.OrganizationMember
	db.DB.Where("org_id = ?", orgID).Find(&members)

	resp := make([]schemas.MemberResponse, 0, len(members))
	for _, m := range members {
		var u models.User
		if err := db.DB.First(&u, m.UserID).Error; err == nil {
			resp = append(resp, schemas.MemberResponse{
				ID:        m.ID,
				UserID:    u.ID,
				Username:  u.Username,
				Email:     u.Email,
				Name:      u.Name,
				Role:      m.Role,
				CreatedAt: m.CreatedAt,
			})
		}
	}

	c.JSON(http.StatusOK, resp)
}

// AddMember handles POST /organizations/:id/members
func (h *WorkspaceHandler) AddMember(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	orgID, err := parseID(c)
	if err != nil {
		return
	}

	role, ok := middleware.CheckOrgMembership(user.ID, uint(orgID))
	if !ok || (role != "owner" && role != "admin") {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Only organization owners or admins can add members"})
		return
	}

	var body schemas.AddMemberRequest
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	var targetUser models.User
	if err := db.DB.Where("username = ? OR email = ?", body.Username, body.Username).First(&targetUser).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "User not found"})
		return
	}

	memberRole := body.Role
	if memberRole != "owner" && memberRole != "admin" && memberRole != "member" {
		memberRole = "member"
	}

	m := models.OrganizationMember{
		OrgID:  uint(orgID),
		UserID: targetUser.ID,
		Role:   memberRole,
	}
	if err := db.DB.Create(&m).Error; err != nil {
		c.JSON(http.StatusConflict, gin.H{"detail": "User is already a member of this organization"})
		return
	}

	c.JSON(http.StatusCreated, schemas.MemberResponse{
		ID:        m.ID,
		UserID:    targetUser.ID,
		Username:  targetUser.Username,
		Email:     targetUser.Email,
		Name:      targetUser.Name,
		Role:      m.Role,
		CreatedAt: m.CreatedAt,
	})
}

// ListProjects handles GET /projects
func (h *WorkspaceHandler) ListProjects(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	orgID := uint(queryInt(c, "org_id", 0))
	if orgID == 0 {
		org, _ := db.EnsureUserWorkspace(user)
		if org != nil {
			orgID = org.ID
		}
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, orgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden: not a member of organization"})
		return
	}

	var projects []models.Project
	db.DB.Where("org_id = ?", orgID).Order("created_at DESC").Find(&projects)
	c.JSON(http.StatusOK, projects)
}

// CreateProject handles POST /projects
func (h *WorkspaceHandler) CreateProject(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	var body schemas.ProjectCreate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, body.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden: not a member of organization"})
		return
	}

	proj := models.Project{
		OrgID:       body.OrgID,
		Name:        body.Name,
		Description: body.Description,
		Status:      "active",
	}
	if err := db.DB.Create(&proj).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}

	c.JSON(http.StatusCreated, proj)
}

// ListTasks handles GET /tasks
func (h *WorkspaceHandler) ListTasks(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	orgID := uint(queryInt(c, "org_id", 0))
	if orgID == 0 {
		org, _ := db.EnsureUserWorkspace(user)
		if org != nil {
			orgID = org.ID
		}
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, orgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden: not a member of organization"})
		return
	}

	query := db.DB.Model(&models.Task{}).Where("org_id = ?", orgID)
	if status := c.Query("status"); status != "" && status != "all" {
		query = query.Where("status = ?", status)
	}
	if priority := c.Query("priority"); priority != "" && priority != "all" {
		query = query.Where("priority = ?", priority)
	}
	if search := c.Query("search"); search != "" {
		like := "%" + strings.ToLower(search) + "%"
		query = query.Where("LOWER(title) LIKE ? OR LOWER(description) LIKE ?", like, like)
	}

	var tasks []models.Task
	query.Order("created_at DESC").Find(&tasks)
	c.JSON(http.StatusOK, tasks)
}

// CreateTask handles POST /tasks
func (h *WorkspaceHandler) CreateTask(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	var body schemas.TaskCreate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, body.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden: not a member of organization"})
		return
	}

	status := body.Status
	if status == "" {
		status = "todo"
	}
	priority := body.Priority
	if priority == "" {
		priority = "medium"
	}
	assigneeID := body.AssigneeID
	if assigneeID == nil {
		assigneeID = &user.ID
	}

	var dueAt *time.Time
	if body.DueAt != nil && *body.DueAt != "" {
		if parsed, err := time.Parse(time.RFC3339, *body.DueAt); err == nil {
			dueAt = &parsed
		} else if parsed, err := time.Parse("2006-01-02", *body.DueAt); err == nil {
			dueAt = &parsed
		}
	}

	task := models.Task{
		OrgID:       body.OrgID,
		ProjectID:   body.ProjectID,
		AssigneeID:  assigneeID,
		Title:       body.Title,
		Description: body.Description,
		Status:      status,
		Priority:    priority,
		DueAt:       dueAt,
	}

	if err := db.DB.Create(&task).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": err.Error()})
		return
	}

	worker.RecomputeDeveloperInbox(user.ID, body.OrgID)
	if cache.Default != nil {
		cache.Default.InvalidatePrefix("dashboard:")
	}

	c.JSON(http.StatusCreated, task)
}

// UpdateTask handles PATCH /tasks/:id
func (h *WorkspaceHandler) UpdateTask(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	id, err := parseID(c)
	if err != nil {
		return
	}

	var task models.Task
	if err := db.DB.First(&task, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Task not found"})
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, task.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	var body schemas.TaskUpdate
	if err := c.ShouldBindJSON(&body); err != nil {
		c.JSON(http.StatusUnprocessableEntity, gin.H{"detail": err.Error()})
		return
	}

	if body.Title != nil {
		task.Title = *body.Title
	}
	if body.Description != nil {
		task.Description = *body.Description
	}
	if body.Status != nil {
		task.Status = *body.Status
	}
	if body.Priority != nil {
		task.Priority = *body.Priority
	}
	if body.DueAt != nil {
		if *body.DueAt == "" {
			task.DueAt = nil
		} else if parsed, err := time.Parse(time.RFC3339, *body.DueAt); err == nil {
			task.DueAt = &parsed
		} else if parsed, err := time.Parse("2006-01-02", *body.DueAt); err == nil {
			task.DueAt = &parsed
		}
	}

	db.DB.Save(&task)

	// If task is marked done, resolve any corresponding inbox item
	if task.Status == "done" {
		db.DB.Model(&models.InboxItem{}).
			Where("ref_type = ? AND ref_id = ?", "task", task.ID).
			Update("status", "resolved")
	} else {
		worker.RecomputeDeveloperInbox(user.ID, task.OrgID)
	}

	if cache.Default != nil {
		cache.Default.InvalidatePrefix("dashboard:")
	}

	c.JSON(http.StatusOK, task)
}

// DeleteTask handles DELETE /tasks/:id
func (h *WorkspaceHandler) DeleteTask(c *gin.Context) {
	user := middleware.GetCurrentUser(c)
	id, err := parseID(c)
	if err != nil {
		return
	}

	var task models.Task
	if err := db.DB.First(&task, id).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"detail": "Task not found"})
		return
	}

	if _, ok := middleware.CheckOrgMembership(user.ID, task.OrgID); !ok {
		c.JSON(http.StatusForbidden, gin.H{"detail": "Forbidden"})
		return
	}

	db.DB.Where("ref_type = ? AND ref_id = ?", "task", task.ID).Delete(&models.InboxItem{})
	db.DB.Delete(&task)

	if cache.Default != nil {
		cache.Default.InvalidatePrefix("dashboard:")
	}

	c.Status(http.StatusNoContent)
}

