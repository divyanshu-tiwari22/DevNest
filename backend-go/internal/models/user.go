package models

import "time"

// User represents a platform developer identity.
type User struct {
	ID             uint      `gorm:"primaryKey;autoIncrement;index" json:"id"`
	Email          string    `gorm:"type:varchar(255);index;not null" json:"email"`
	Username       string    `gorm:"type:varchar(50);index;not null" json:"username"`
	Name           string    `gorm:"type:varchar(120)" json:"name"`
	PasswordHash   string    `gorm:"type:varchar(255);not null" json:"-"`
	GitHubUsername string    `gorm:"type:varchar(100)" json:"github_username"`
	AvatarURL      string    `gorm:"type:varchar(500)" json:"avatar_url"`
	CreatedAt      time.Time `gorm:"autoCreateTime;not null;index" json:"created_at"`
}

func (User) TableName() string {
	return "users"
}

// Organization represents a workspace / team boundary.
type Organization struct {
	ID          uint      `gorm:"primaryKey;autoIncrement" json:"id"`
	Name        string    `gorm:"type:varchar(120);not null" json:"name"`
	Slug        string    `gorm:"type:varchar(120);index;not null" json:"slug"`
	Description string    `gorm:"type:varchar(500)" json:"description"`
	CreatedAt   time.Time `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (Organization) TableName() string {
	return "organizations"
}

// OrganizationMember links users to organizations with RBAC roles (owner, admin, member).
type OrganizationMember struct {
	ID        uint      `gorm:"primaryKey;autoIncrement" json:"id"`
	OrgID     uint      `gorm:"not null;index:idx_org_user" json:"org_id"`
	UserID    uint      `gorm:"not null;index:idx_org_user;index" json:"user_id"`
	Role      string    `gorm:"type:varchar(30);not null;default:'member'" json:"role"` // owner, admin, member
	CreatedAt time.Time `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (OrganizationMember) TableName() string {
	return "organization_members"
}

// Project groups repositories and work items inside an organization.
type Project struct {
	ID          uint      `gorm:"primaryKey;autoIncrement" json:"id"`
	OrgID       uint      `gorm:"not null;index" json:"org_id"`
	Name        string    `gorm:"type:varchar(120);not null" json:"name"`
	Description string    `gorm:"type:varchar(500)" json:"description"`
	Status      string    `gorm:"type:varchar(30);default:'active'" json:"status"` // active, archived
	CreatedAt   time.Time `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (Project) TableName() string {
	return "projects"
}

// Repository represents a connected GitHub repository.
type Repository struct {
	ID              uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	GitHubID        int64      `gorm:"column:github_id;index;not null" json:"github_id"`
	OrgID           uint       `gorm:"not null;index" json:"org_id"`
	ProjectID       *uint      `gorm:"index" json:"project_id"`
	FullName        string     `gorm:"type:varchar(255);not null;index" json:"full_name"`
	Name            string     `gorm:"type:varchar(120);not null" json:"name"`
	Owner           string     `gorm:"type:varchar(120);not null" json:"owner"`
	Description     string     `gorm:"type:varchar(500)" json:"description"`
	DefaultBranch   string     `gorm:"type:varchar(80);default:'main'" json:"default_branch"`
	HTMLURL         string     `gorm:"type:varchar(500)" json:"html_url"`
	Language        string     `gorm:"type:varchar(60)" json:"language"`
	Stars           int        `gorm:"default:0" json:"stars"`
	OpenIssuesCount int        `gorm:"default:0" json:"open_issues_count"`
	OpenPRsCount    int        `gorm:"default:0" json:"open_prs_count"`
	CIReliability   float64    `gorm:"default:100" json:"ci_reliability"`
	Importance      int        `gorm:"default:15" json:"importance"` // 5-25 weight for inbox scoring
	LastSyncedAt    *time.Time `json:"last_synced_at"`
	CreatedAt       time.Time  `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (Repository) TableName() string {
	return "repositories"
}

// Issue tracks a repository issue and its optional AI classification.
type Issue struct {
	ID          uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	RepoID      uint       `gorm:"not null;index:idx_issues_repo_state" json:"repo_id"`
	GitHubID    int64      `gorm:"column:github_id;not null;index" json:"github_id"`
	Number      int        `gorm:"not null" json:"number"`
	Title       string     `gorm:"type:varchar(300);not null" json:"title"`
	Body        string     `gorm:"type:text" json:"body"`
	State       string     `gorm:"type:varchar(30);not null;default:'open';index:idx_issues_repo_state" json:"state"` // open, closed
	Labels      string     `gorm:"type:varchar(500)" json:"labels"`                                                   // comma-separated labels
	AssigneeID  *uint      `gorm:"index" json:"assignee_id"`
	AuthorLogin string     `gorm:"type:varchar(100)" json:"author_login"`
	AICategory  string     `gorm:"type:varchar(60)" json:"ai_category"` // bug, feature, security, performance, tech-debt, docs
	AIPriority  string     `gorm:"type:varchar(30)" json:"ai_priority"` // P0, P1, P2, P3
	AISummary   string     `gorm:"type:text" json:"ai_summary"`
	OpenedAt    time.Time  `gorm:"not null" json:"opened_at"`
	ClosedAt    *time.Time `json:"closed_at"`
	CreatedAt   time.Time  `gorm:"autoCreateTime;not null" json:"created_at"`
	UpdatedAt   time.Time  `gorm:"autoUpdateTime;not null" json:"updated_at"`
}

func (Issue) TableName() string {
	return "issues"
}

// PullRequest tracks PR lifecycle, review latency, CI status, and cycle time.
type PullRequest struct {
	ID                uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	RepoID            uint       `gorm:"not null;index:idx_prs_repo_state_created" json:"repo_id"`
	GitHubID          int64      `gorm:"column:github_id;not null;index" json:"github_id"`
	Number            int        `gorm:"not null" json:"number"`
	Title             string     `gorm:"type:varchar(300);not null" json:"title"`
	Body              string     `gorm:"type:text" json:"body"`
	AuthorID          *uint      `gorm:"index" json:"author_id"`
	AuthorLogin       string     `gorm:"type:varchar(100)" json:"author_login"`
	RequestedReviewer string     `gorm:"type:varchar(100)" json:"requested_reviewer"`
	State             string     `gorm:"type:varchar(30);not null;default:'open';index:idx_prs_repo_state_created" json:"state"` // open, merged, closed
	Draft             bool       `gorm:"default:false" json:"draft"`
	FilesChanged      int        `gorm:"default:1" json:"files_changed"`
	Additions         int        `gorm:"default:0" json:"additions"`
	Deletions         int        `gorm:"default:0" json:"deletions"`
	CIState           string     `gorm:"column:ci_state;type:varchar(30);default:'success'" json:"ci_state"` // success, failure, pending
	AISummary         string     `gorm:"type:text" json:"ai_summary"`
	AIRiskNotes       string     `gorm:"type:text" json:"ai_risk_notes"`
	OpenedAt          time.Time  `gorm:"not null" json:"opened_at"`
	FirstReviewAt     *time.Time `json:"first_review_at"`
	MergedAt          *time.Time `json:"merged_at"`
	ClosedAt          *time.Time `json:"closed_at"`
	CreatedAt         time.Time  `gorm:"autoCreateTime;not null;index:idx_prs_repo_state_created" json:"created_at"`
}

func (PullRequest) TableName() string {
	return "pull_requests"
}

// Review records a pull request review event.
type Review struct {
	ID            uint      `gorm:"primaryKey;autoIncrement" json:"id"`
	PRID          uint      `gorm:"column:pr_id;not null;index" json:"pr_id"`
	GitHubID      int64     `gorm:"column:github_id;index" json:"github_id"`
	ReviewerID    *uint     `gorm:"index" json:"reviewer_id"`
	ReviewerLogin string    `gorm:"type:varchar(100)" json:"reviewer_login"`
	State         string    `gorm:"type:varchar(40);not null" json:"state"` // APPROVED, CHANGES_REQUESTED, COMMENTED
	Body          string    `gorm:"type:text" json:"body"`
	SubmittedAt   time.Time `gorm:"not null" json:"submitted_at"`
	CreatedAt     time.Time `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (Review) TableName() string {
	return "reviews"
}

// GitHubEvent stores webhook delivery metadata for audit and strict idempotency.
type GitHubEvent struct {
	ID          uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	RepoID      uint       `gorm:"index" json:"repo_id"`
	EventType   string     `gorm:"type:varchar(80);not null;index" json:"event_type"`
	DeliveryID  string     `gorm:"type:varchar(120);index;not null" json:"delivery_id"`
	Action      string     `gorm:"type:varchar(80)" json:"action"`
	PayloadRef  string     `gorm:"type:text" json:"payload_ref"`
	Processed   bool       `gorm:"default:false" json:"processed"`
	ProcessedAt *time.Time `json:"processed_at"`
	CreatedAt   time.Time  `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (GitHubEvent) TableName() string {
	return "github_events"
}

// Task represents a personal or project engineering task.
type Task struct {
	ID          uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	OrgID       uint       `gorm:"not null;index" json:"org_id"`
	ProjectID   *uint      `gorm:"index" json:"project_id"`
	AssigneeID  *uint      `gorm:"index:idx_tasks_assignee_status_due" json:"assignee_id"`
	Title       string     `gorm:"type:varchar(255);not null" json:"title"`
	Description string     `gorm:"type:text" json:"description"`
	Status      string     `gorm:"type:varchar(30);not null;default:'todo';index:idx_tasks_assignee_status_due" json:"status"` // todo, in_progress, blocked, done
	Priority    string     `gorm:"type:varchar(30);not null;default:'medium'" json:"priority"`                                 // low, medium, high, urgent
	DueAt       *time.Time `gorm:"index:idx_tasks_assignee_status_due" json:"due_at"`
	CreatedAt   time.Time  `gorm:"autoCreateTime;not null" json:"created_at"`
	UpdatedAt   time.Time  `gorm:"autoUpdateTime;not null" json:"updated_at"`
}

func (Task) TableName() string {
	return "tasks"
}

// InboxItem represents a prioritized developer attention item in the Developer Inbox.
// Stores individual scoring factors separately so the priority score is transparent and explainable.
type InboxItem struct {
	ID                    uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	UserID                uint       `gorm:"not null;index" json:"user_id"`
	OrgID                 uint       `gorm:"not null;index" json:"org_id"`
	RepoID                *uint      `gorm:"index" json:"repo_id"`
	RepoFullName          string     `gorm:"type:varchar(255)" json:"repo_full_name"`
	SignalType            string     `gorm:"type:varchar(50);not null;index" json:"signal_type"` // pr_needs_review, ci_failure, old_issue, mention, release_activity, task_due_soon
	Title                 string     `gorm:"type:varchar(300);not null" json:"title"`
	Subtitle              string     `gorm:"type:varchar(500)" json:"subtitle"`
	SourceURL             string     `gorm:"type:varchar(500)" json:"source_url"`
	RefType               string     `gorm:"type:varchar(40)" json:"ref_type"` // pr, issue, task, workflow, release
	RefID                 uint       `gorm:"index" json:"ref_id"`
	Status                string     `gorm:"type:varchar(30);not null;default:'unread';index" json:"status"` // unread, read, snoozed, resolved
	PriorityScore         int        `gorm:"not null;default:0;index" json:"priority_score"`
	UrgencyScore          int        `gorm:"not null;default:0" json:"urgency_score"`
	AgeWeight             int        `gorm:"not null;default:0" json:"age_weight"`
	DirectAssignmentScore int        `gorm:"not null;default:0" json:"direct_assignment_score"`
	BlockingFactor        int        `gorm:"not null;default:0" json:"blocking_factor"`
	RepoWeight            int        `gorm:"not null;default:0" json:"repo_weight"`
	Explanation           string     `gorm:"type:varchar(500)" json:"explanation"`
	SnoozedUntil          *time.Time `json:"snoozed_until"`
	CreatedAt             time.Time  `gorm:"autoCreateTime;not null" json:"created_at"`
	UpdatedAt             time.Time  `gorm:"autoUpdateTime;not null" json:"updated_at"`
}

func (InboxItem) TableName() string {
	return "inbox_items"
}

// Notification represents an in-app notification alert.
type Notification struct {
	ID        uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	UserID    uint       `gorm:"not null;index:idx_notifications_user_read_created" json:"user_id"`
	EventID   *uint      `gorm:"index" json:"event_id"`
	Title     string     `gorm:"type:varchar(255);not null" json:"title"`
	Message   string     `gorm:"type:varchar(500)" json:"message"`
	Type      string     `gorm:"type:varchar(50);default:'info'" json:"type"` // ci_failure, review_requested, issue_assigned, sync_complete, release
	Link      string     `gorm:"type:varchar(500)" json:"link"`
	ReadAt    *time.Time `gorm:"index:idx_notifications_user_read_created" json:"read_at"`
	CreatedAt time.Time  `gorm:"autoCreateTime;not null;index:idx_notifications_user_read_created" json:"created_at"`
}

func (Notification) TableName() string {
	return "notifications"
}

// DailyMetric stores derived repository health and engineering analytics per day.
type DailyMetric struct {
	ID         uint      `gorm:"primaryKey;autoIncrement" json:"id"`
	RepoID     uint      `gorm:"not null;index:idx_daily_metrics_repo_date" json:"repo_id"`
	MetricDate string    `gorm:"type:varchar(20);not null;index:idx_daily_metrics_repo_date" json:"metric_date"` // YYYY-MM-DD
	MetricName string    `gorm:"type:varchar(80);not null;index" json:"metric_name"`                             // pr_cycle_time_hours, review_latency_hours, issue_age_hours, ci_reliability_pct, commits_count, releases_count
	Value      float64   `gorm:"not null;default:0" json:"value"`
	CreatedAt  time.Time `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (DailyMetric) TableName() string {
	return "daily_metrics"
}

// JobRun provides worker observability, retry tracking, exponential backoff, and dead-letter visibility.
type JobRun struct {
	ID          uint       `gorm:"primaryKey;autoIncrement" json:"id"`
	JobType     string     `gorm:"type:varchar(80);not null;index" json:"job_type"`
	Payload     string     `gorm:"type:text" json:"payload"`
	Status      string     `gorm:"type:varchar(30);not null;default:'queued';index:idx_job_runs_status_retry" json:"status"` // queued, running, retrying, completed, dead_letter
	Attempts    int        `gorm:"not null;default:0" json:"attempts"`
	MaxAttempts int        `gorm:"not null;default:3" json:"max_attempts"`
	Error       string     `gorm:"type:text" json:"error"`
	NextRetryAt *time.Time `gorm:"index:idx_job_runs_status_retry" json:"next_retry_at"`
	StartedAt   *time.Time `json:"started_at"`
	FinishedAt  *time.Time `json:"finished_at"`
	CreatedAt   time.Time  `gorm:"autoCreateTime;not null" json:"created_at"`
}

func (JobRun) TableName() string {
	return "job_runs"
}
