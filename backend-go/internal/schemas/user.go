package schemas

import "time"

// ---- Auth & User Schemas ----

type UserCreate struct {
	Email          string `json:"email"    binding:"required,email"`
	Username       string `json:"username" binding:"required"`
	Name           string `json:"name"`
	Password       string `json:"password" binding:"required"`
	GitHubUsername string `json:"github_username"`
}

type UserUpdate struct {
	Email          *string `json:"email"    binding:"omitempty,email"`
	Username       *string `json:"username" binding:"omitempty"`
	Name           *string `json:"name"`
	GitHubUsername *string `json:"github_username"`
}

type UserResponse struct {
	ID             uint      `json:"id"`
	Email          string    `json:"email"`
	Username       string    `json:"username"`
	Name           string    `json:"name"`
	GitHubUsername string    `json:"github_username"`
	AvatarURL      string    `json:"avatar_url"`
	CreatedAt      time.Time `json:"created_at"`
}

type UserListResponse struct {
	Items      []UserResponse `json:"items"`
	Page       int            `json:"page"`
	Limit      int            `json:"limit"`
	Total      int64          `json:"total"`
	TotalPages int            `json:"total_pages"`
}

type Token struct {
	AccessToken string       `json:"access_token"`
	TokenType   string       `json:"token_type"`
	User        UserResponse `json:"user"`
}

type LoginRequest struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// ---- Organization & RBAC Schemas ----

type OrganizationCreate struct {
	Name        string `json:"name" binding:"required"`
	Description string `json:"description"`
}

type OrganizationResponse struct {
	ID          uint      `json:"id"`
	Name        string    `json:"name"`
	Slug        string    `json:"slug"`
	Description string    `json:"description"`
	Role        string    `json:"role"`
	MemberCount int64     `json:"member_count"`
	RepoCount   int64     `json:"repo_count"`
	CreatedAt   time.Time `json:"created_at"`
}

type AddMemberRequest struct {
	Username string `json:"username" binding:"required"`
	Role     string `json:"role"     binding:"required"` // owner, admin, member
}

type MemberResponse struct {
	ID        uint      `json:"id"`
	UserID    uint      `json:"user_id"`
	Username  string    `json:"username"`
	Email     string    `json:"email"`
	Name      string    `json:"name"`
	Role      string    `json:"role"`
	CreatedAt time.Time `json:"created_at"`
}

// ---- Project & Task Schemas ----

type ProjectCreate struct {
	OrgID       uint   `json:"org_id" binding:"required"`
	Name        string `json:"name"   binding:"required"`
	Description string `json:"description"`
}

type ProjectUpdate struct {
	Name        *string `json:"name"`
	Description *string `json:"description"`
	Status      *string `json:"status"`
}

type TaskCreate struct {
	OrgID       uint    `json:"org_id" binding:"required"`
	ProjectID   *uint   `json:"project_id"`
	AssigneeID  *uint   `json:"assignee_id"`
	Title       string  `json:"title" binding:"required"`
	Description string  `json:"description"`
	Status      string  `json:"status"`   // todo, in_progress, blocked, done
	Priority    string  `json:"priority"` // low, medium, high, urgent
	DueAt       *string `json:"due_at"`   // ISO-8601 date or datetime
}

type TaskUpdate struct {
	Title       *string `json:"title"`
	Description *string `json:"description"`
	Status      *string `json:"status"`
	Priority    *string `json:"priority"`
	ProjectID   *uint   `json:"project_id"`
	AssigneeID  *uint   `json:"assignee_id"`
	DueAt       *string `json:"due_at"`
}

// ---- Repository, Issue & PR Schemas ----

type RepositoryConnectRequest struct {
	OrgID       uint   `json:"org_id"    binding:"required"`
	FullName    string `json:"full_name" binding:"required"` // e.g., "facebook/react" or "acme/devpulse-core"
	Description string `json:"description"`
	Language    string `json:"language"`
	Importance  int    `json:"importance"` // 5-25
}

type IssueCreate struct {
	Title       string `json:"title" binding:"required"`
	Body        string `json:"body"`
	Labels      string `json:"labels"`
	AuthorLogin string `json:"author_login"`
}

type IssueUpdate struct {
	State      *string `json:"state"`
	Labels     *string `json:"labels"`
	AICategory *string `json:"ai_category"`
	AIPriority *string `json:"ai_priority"`
}

// ---- Developer Inbox Schemas ----

type InboxUpdateRequest struct {
	Action       string `json:"action" binding:"required"` // read, unread, snooze, resolve
	SnoozeHours  int    `json:"snooze_hours"`
}

// ---- Webhook Simulation Schema ----

type WebhookSimulateRequest struct {
	RepoID    uint   `json:"repo_id"    binding:"required"`
	EventType string `json:"event_type" binding:"required"` // issues, pull_request, pull_request_review, workflow_run, release
	Action    string `json:"action"`                        // opened, closed, synchronize, requested, failed, published
	Title     string `json:"title"`
	Duplicate bool   `json:"duplicate"` // If true, re-sends the last delivery ID to test idempotency
}

// ---- Worker Job Trigger Schema ----

type JobTriggerRequest struct {
	JobType      string `json:"job_type" binding:"required"`
	RepoID       uint   `json:"repo_id"`
	IssueID      uint   `json:"issue_id"`
	SimulateFail bool   `json:"simulate_fail"` // Tests exponential backoff retry & dead-letter handling
}
