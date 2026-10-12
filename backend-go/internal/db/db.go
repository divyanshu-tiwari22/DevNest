package db

import (
	"fmt"
	"log"
	"strings"
	"time"

	"devnest/internal/models"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// DB is the global GORM database instance.
var DB *gorm.DB

// Connect initializes a GORM connection to PostgreSQL and auto-migrates all 14 DevPulse tables.
func Connect(dsn string) {
	var err error
	DB, err = gorm.Open(postgres.Open(dsn), &gorm.Config{
		DisableForeignKeyConstraintWhenMigrating: true,
	})
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}

	log.Println("Database connection established")

	// Drop legacy SQLAlchemy unique constraints on "users" (if present) so GORM's migrator
	// does not attempt to drop a non-existent "uni_users_*" constraint name.
	_ = DB.Exec(`
		DO $$
		DECLARE
			r RECORD;
		BEGIN
			FOR r IN (
				SELECT con.conname
				FROM pg_catalog.pg_constraint con
				INNER JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
				WHERE rel.relname = 'users' AND con.contype = 'u'
			) LOOP
				EXECUTE 'ALTER TABLE "users" DROP CONSTRAINT IF EXISTS ' || quote_ident(r.conname);
			END LOOP;
		END $$;
	`).Error
	_ = DB.Exec(`ALTER TABLE IF EXISTS "users" DROP CONSTRAINT IF EXISTS "users_username_key"`).Error
	_ = DB.Exec(`ALTER TABLE IF EXISTS "users" DROP CONSTRAINT IF EXISTS "users_email_key"`).Error

	err = DB.AutoMigrate(
		&models.User{},
		&models.Organization{},
		&models.OrganizationMember{},
		&models.Project{},
		&models.Repository{},
		&models.Issue{},
		&models.PullRequest{},
		&models.Review{},
		&models.GitHubEvent{},
		&models.Task{},
		&models.InboxItem{},
		&models.Notification{},
		&models.DailyMetric{},
		&models.JobRun{},
	)
	if err != nil {
		log.Fatalf("Auto-migration failed: %v", err)
	}

	// Ensure unique indexes exist without conflicting with pre-existing SQLAlchemy constraints
	uniqueIndexes := []string{
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (email)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique ON users (username)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_slug_unique ON organizations (slug)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_org_members_org_user_unique ON organization_members (org_id, user_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_repositories_github_id_unique ON repositories (github_id)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_github_events_delivery_id_unique ON github_events (delivery_id)`,
	}
	for _, stmt := range uniqueIndexes {
		_ = DB.Exec(stmt).Error
	}

	log.Println("Database migration complete (14 tables synced)")
}

// Ping checks whether the PostgreSQL connection is healthy.
func Ping() error {
	if DB == nil {
		return fmt.Errorf("database not initialized")
	}
	sqlDB, err := DB.DB()
	if err != nil {
		return err
	}
	return sqlDB.Ping()
}

// EnsureUserWorkspace ensures the given user belongs to at least one Organization/Workspace,
// and seeds rich initial repositories, issues, PRs, metrics, tasks, and inbox items if empty.
func EnsureUserWorkspace(user *models.User) (*models.Organization, error) {
	var member models.OrganizationMember
	if err := DB.Where("user_id = ?", user.ID).First(&member).Error; err == nil {
		var org models.Organization
		if err := DB.First(&org, member.OrgID).Error; err == nil {
			return &org, nil
		}
	}

	slug := strings.ToLower(strings.ReplaceAll(user.Username, " ", "-")) + "-workspace"
	org := models.Organization{
		Name:        fmt.Sprintf("%s Engineering", strings.Title(user.Username)),
		Slug:        fmt.Sprintf("%s-%d", slug, user.ID),
		Description: "Primary engineering workspace for repository intelligence, CI telemetry, and developer workflow",
	}
	if err := DB.Create(&org).Error; err != nil {
		return nil, err
	}

	membership := models.OrganizationMember{
		OrgID:  org.ID,
		UserID: user.ID,
		Role:   "owner",
	}
	_ = DB.Create(&membership).Error

	// Seed initial projects
	coreProj := models.Project{
		OrgID:       org.ID,
		Name:        "Core Platform & API",
		Description: "Backend services, webhook ingestion pipeline, and Redis worker fleet",
		Status:      "active",
	}
	uiProj := models.Project{
		OrgID:       org.ID,
		Name:        "Developer Experience UI",
		Description: "React + TypeScript dashboard, analytics charts, and attention feed",
		Status:      "active",
	}
	DB.Create(&coreProj)
	DB.Create(&uiProj)

	now := time.Now().UTC()
	syncTime := now.Add(-12 * time.Minute)

	// Seed 3 connected repositories
	repo1 := models.Repository{
		GitHubID:        int64(101000 + user.ID*10 + 1),
		OrgID:           org.ID,
		ProjectID:       &coreProj.ID,
		FullName:        fmt.Sprintf("%s/devpulse-api", user.Username),
		Name:            "devpulse-api",
		Owner:           user.Username,
		Description:     "Event-driven developer workflow & issue intelligence API service",
		DefaultBranch:   "main",
		HTMLURL:         fmt.Sprintf("https://github.com/%s/devpulse-api", user.Username),
		Language:        "Go",
		Stars:           142,
		OpenIssuesCount: 4,
		OpenPRsCount:    3,
		CIReliability:   94.5,
		Importance:      20,
		LastSyncedAt:    &syncTime,
	}
	repo2 := models.Repository{
		GitHubID:        int64(101000 + user.ID*10 + 2),
		OrgID:           org.ID,
		ProjectID:       &uiProj.ID,
		FullName:        fmt.Sprintf("%s/devpulse-web", user.Username),
		Name:            "devpulse-web",
		Owner:           user.Username,
		Description:     "React + TypeScript frontend for developer inbox and repository health metrics",
		DefaultBranch:   "main",
		HTMLURL:         fmt.Sprintf("https://github.com/%s/devpulse-web", user.Username),
		Language:        "TypeScript",
		Stars:           89,
		OpenIssuesCount: 2,
		OpenPRsCount:    2,
		CIReliability:   98.0,
		Importance:      15,
		LastSyncedAt:    &syncTime,
	}
	repo3 := models.Repository{
		GitHubID:        int64(101000 + user.ID*10 + 3),
		OrgID:           org.ID,
		ProjectID:       &coreProj.ID,
		FullName:        fmt.Sprintf("%s/worker-runtime", user.Username),
		Name:            "worker-runtime",
		Owner:           user.Username,
		Description:     "Asynchronous job processor with exponential backoff and dead-letter queue",
		DefaultBranch:   "main",
		HTMLURL:         fmt.Sprintf("https://github.com/%s/worker-runtime", user.Username),
		Language:        "Go",
		Stars:           64,
		OpenIssuesCount: 1,
		OpenPRsCount:    1,
		CIReliability:   88.2,
		Importance:      18,
		LastSyncedAt:    &syncTime,
	}
	DB.Create(&repo1)
	DB.Create(&repo2)
	DB.Create(&repo3)

	// Seed Issues with AI classifications
	issues := []models.Issue{
		{
			RepoID:      repo1.ID,
			GitHubID:    int64(5001 + user.ID*100),
			Number:      42,
			Title:       "Webhook signature verification fails when payload contains escaped unicode",
			Body:        "Raw request body must be hashed before JSON parsing so HMAC-SHA256 matches GitHub's X-Hub-Signature-256 header.",
			State:       "open",
			Labels:      "bug,security,webhooks",
			AssigneeID:  &user.ID,
			AuthorLogin: "sarah-chen",
			AICategory:  "security",
			AIPriority:  "P0",
			AISummary:   "Critical webhook HMAC validation edge case on raw byte stream; recommended immediate fix in webhook middleware.",
			OpenedAt:    now.Add(-96 * time.Hour),
		},
		{
			RepoID:      repo1.ID,
			GitHubID:    int64(5002 + user.ID*100),
			Number:      45,
			Title:       "Redis rate limiter counter should expose X-RateLimit-Reset header",
			Body:        "Clients need deterministic backoff windows when hitting 429 responses on sync endpoints.",
			State:       "open",
			Labels:      "enhancement,redis,api",
			AssigneeID:  &user.ID,
			AuthorLogin: "alex-k",
			AICategory:  "feature",
			AIPriority:  "P1",
			AISummary:   "Adds standard rate-limit headers from fixed-window Redis counters to improve client retry behavior.",
			OpenedAt:    now.Add(-52 * time.Hour),
		},
		{
			RepoID:      repo1.ID,
			GitHubID:    int64(5003 + user.ID*100),
			Number:      48,
			Title:       "Optimize PostgreSQL composite index on pull_requests(repo_id, state, created_at)",
			Body:        "Sequential scan observed when filtering open PRs across workspaces with >10k historical PR records.",
			State:       "open",
			Labels:      "performance,database",
			AssigneeID:  &user.ID,
			AuthorLogin: user.Username,
			AICategory:  "performance",
			AIPriority:  "P1",
			AISummary:   "Database query optimization using composite index to eliminate sequential scan during dashboard aggregation.",
			OpenedAt:    now.Add(-28 * time.Hour),
		},
		{
			RepoID:      repo2.ID,
			GitHubID:    int64(5004 + user.ID*100),
			Number:      19,
			Title:       "Add score breakdown tooltip in Developer Inbox row cards",
			Body:        "Show urgency, age_weight, direct_assignment, blocking_factor, and repo_weight on hover.",
			State:       "open",
			Labels:      "ui,ux,inbox",
			AssigneeID:  &user.ID,
			AuthorLogin: "priya-m",
			AICategory:  "feature",
			AIPriority:  "P2",
			AISummary:   "Frontend transparency enhancement displaying deterministic priority factors for each inbox signal.",
			OpenedAt:    now.Add(-18 * time.Hour),
		},
		{
			RepoID:      repo3.ID,
			GitHubID:    int64(5005 + user.ID*100),
			Number:      12,
			Title:       "Dead-letter queue jobs should support one-click manual retry",
			Body:        "When GitHub API recovers from outage, operators need to replay failed sync jobs without losing payload context.",
			State:       "open",
			Labels:      "worker,reliability",
			AssigneeID:  &user.ID,
			AuthorLogin: "marcus-v",
			AICategory:  "reliability",
			AIPriority:  "P1",
			AISummary:   "Worker observability control allowing dead-letter jobs to reset attempt counters and re-enter queue.",
			OpenedAt:    now.Add(-140 * time.Hour),
		},
	}
	for i := range issues {
		DB.Create(&issues[i])
	}

	// Seed Pull Requests (some merged for cycle time calculation, some open needing review / failing CI)
	revTime1 := now.Add(-40 * time.Hour)
	mergeTime1 := now.Add(-32 * time.Hour)
	revTime2 := now.Add(-20 * time.Hour)
	mergeTime2 := now.Add(-14 * time.Hour)
	revTime3 := now.Add(-6 * time.Hour)

	prs := []models.PullRequest{
		{
			RepoID:            repo1.ID,
			GitHubID:          int64(7001 + user.ID*100),
			Number:            112,
			Title:             "feat(webhooks): enforce unique delivery_id idempotency & HMAC verification",
			Body:              "Prevents duplicate state transitions when GitHub redelivers webhook events.",
			AuthorID:          &user.ID,
			AuthorLogin:       "sarah-chen",
			RequestedReviewer: user.Username,
			State:             "open",
			Draft:             false,
			FilesChanged:      8,
			Additions:         312,
			Deletions:         44,
			CIState:           "failure",
			AISummary:         "Adds HMAC-SHA256 verification and delivery_id unique constraint check.",
			AIRiskNotes:       "High priority: touches authentication & webhook ingestion pipeline; 1 integration test failing in CI.",
			OpenedAt:          now.Add(-16 * time.Hour),
		},
		{
			RepoID:            repo1.ID,
			GitHubID:          int64(7002 + user.ID*100),
			Number:            115,
			Title:             "perf(cache): implement Redis cache-aside for /dashboard with 60s TTL",
			Body:              "Reduces dashboard P95 latency from 48ms to 1.8ms with automatic invalidation on webhook events.",
			AuthorID:          &user.ID,
			AuthorLogin:       "alex-k",
			RequestedReviewer: user.Username,
			State:             "open",
			Draft:             false,
			FilesChanged:      5,
			Additions:         198,
			Deletions:         21,
			CIState:           "success",
			AISummary:         "Introduces cache-aside pattern with versioned keys and event-driven invalidation.",
			AIRiskNotes:       "Low risk: includes graceful fallback to PostgreSQL when Redis is unreachable.",
			OpenedAt:          now.Add(-9 * time.Hour),
			FirstReviewAt:     &revTime3,
		},
		{
			RepoID:            repo2.ID,
			GitHubID:          int64(7003 + user.ID*100),
			Number:            64,
			Title:             "feat(analytics): add PR cycle time and review latency SVG trend charts",
			Body:              "Visualizes 14-day engineering velocity and review responsiveness per repository.",
			AuthorID:          &user.ID,
			AuthorLogin:       "priya-m",
			RequestedReviewer: user.Username,
			State:             "open",
			Draft:             false,
			FilesChanged:      6,
			Additions:         275,
			Deletions:         38,
			CIState:           "success",
			AISummary:         "Adds repository health charts and workload distribution breakdown.",
			AIRiskNotes:       "Low risk: pure UI component update.",
			OpenedAt:          now.Add(-30 * time.Hour),
		},
		{
			RepoID:            repo1.ID,
			GitHubID:          int64(7004 + user.ID*100),
			Number:            108,
			Title:             "feat(rbac): enforce organization membership role checks on all repo queries",
			Body:              "Ensures owner/admin/member permissions are verified server-side.",
			AuthorID:          &user.ID,
			AuthorLogin:       user.Username,
			RequestedReviewer: "sarah-chen",
			State:             "merged",
			Draft:             false,
			FilesChanged:      9,
			Additions:         240,
			Deletions:         55,
			CIState:           "success",
			AISummary:         "Server-side RBAC enforcement across organization-scoped endpoints.",
			AIRiskNotes:       "Verified with integration tests.",
			OpenedAt:          now.Add(-44 * time.Hour),
			FirstReviewAt:     &revTime1,
			MergedAt:          &mergeTime1,
		},
		{
			RepoID:            repo3.ID,
			GitHubID:          int64(7005 + user.ID*100),
			Number:            29,
			Title:             "feat(worker): add exponential backoff retry policy for transient 429/5xx errors",
			Body:              "Implements 2^attempt backoff and transitions permanently failing jobs to dead_letter.",
			AuthorID:          &user.ID,
			AuthorLogin:       "marcus-v",
			RequestedReviewer: user.Username,
			State:             "merged",
			Draft:             false,
			FilesChanged:      4,
			Additions:         185,
			Deletions:         19,
			CIState:           "success",
			AISummary:         "Resilient worker retry engine with full database observability.",
			AIRiskNotes:       "Low risk.",
			OpenedAt:          now.Add(-24 * time.Hour),
			FirstReviewAt:     &revTime2,
			MergedAt:          &mergeTime2,
		},
	}
	for i := range prs {
		DB.Create(&prs[i])
	}

	// Seed Tasks
	due1 := now.Add(6 * time.Hour)
	due2 := now.Add(28 * time.Hour)
	due3 := now.Add(-12 * time.Hour)
	tasks := []models.Task{
		{
			OrgID:       org.ID,
			ProjectID:   &coreProj.ID,
			AssigneeID:  &user.ID,
			Title:       "Fix failing CI integration test on PR #112 (webhook signature)",
			Description: "Inspect raw body buffer before HMAC verification and re-run workflow.",
			Status:      "in_progress",
			Priority:    "urgent",
			DueAt:       &due1,
		},
		{
			OrgID:       org.ID,
			ProjectID:   &coreProj.ID,
			AssigneeID:  &user.ID,
			Title:       "Review PR #115: Redis cache-aside implementation",
			Description: "Verify cache key versioning and TTL settings before merge.",
			Status:      "todo",
			Priority:    "high",
			DueAt:       &due2,
		},
		{
			OrgID:       org.ID,
			ProjectID:   &uiProj.ID,
			AssigneeID:  &user.ID,
			Title:       "Configure production GitHub Webhook secret in workspace settings",
			Description: "Ensure X-Hub-Signature-256 secret is rotated and stored in environment.",
			Status:      "todo",
			Priority:    "medium",
			DueAt:       &due3,
		},
	}
	for i := range tasks {
		DB.Create(&tasks[i])
	}

	// Seed 14 days of DailyMetrics for repo1, repo2, repo3
	for d := 13; d >= 0; d-- {
		day := now.AddDate(0, 0, -d).Format("2006-01-02")
		cycleTime := 11.5 - float64(13-d)*0.3 + float64(d%3)*0.6
		reviewLat := 3.8 - float64(13-d)*0.12 + float64(d%2)*0.35
		ciRel := 91.0 + float64((13-d)%7)*1.1
		if ciRel > 99.5 {
			ciRel = 99.0
		}
		commits := float64(6 + (d*3)%11)

		metrics := []models.DailyMetric{
			{RepoID: repo1.ID, MetricDate: day, MetricName: "pr_cycle_time_hours", Value: cycleTime},
			{RepoID: repo1.ID, MetricDate: day, MetricName: "review_latency_hours", Value: reviewLat},
			{RepoID: repo1.ID, MetricDate: day, MetricName: "ci_reliability_pct", Value: ciRel},
			{RepoID: repo1.ID, MetricDate: day, MetricName: "commits_count", Value: commits},
			{RepoID: repo2.ID, MetricDate: day, MetricName: "pr_cycle_time_hours", Value: cycleTime * 0.85},
			{RepoID: repo2.ID, MetricDate: day, MetricName: "review_latency_hours", Value: reviewLat * 0.9},
			{RepoID: repo2.ID, MetricDate: day, MetricName: "ci_reliability_pct", Value: 97.5},
		}
		for _, m := range metrics {
			DB.Create(&m)
		}
	}

	// Seed GitHub webhook events & Job runs
	procAt := now.Add(-5 * time.Minute)
	events := []models.GitHubEvent{
		{
			RepoID:      repo1.ID,
			EventType:   "pull_request",
			DeliveryID:  fmt.Sprintf("deliv-init-pr-112-%d", user.ID),
			Action:      "opened",
			PayloadRef:  `{"number":112,"action":"opened","title":"feat(webhooks): enforce unique delivery_id idempotency"}`,
			Processed:   true,
			ProcessedAt: &procAt,
		},
		{
			RepoID:      repo1.ID,
			EventType:   "workflow_run",
			DeliveryID:  fmt.Sprintf("deliv-init-ci-112-%d", user.ID),
			Action:      "completed",
			PayloadRef:  `{"workflow":"CI Build & Test","conclusion":"failure","branch":"feat/webhooks"}`,
			Processed:   true,
			ProcessedAt: &procAt,
		},
	}
	for i := range events {
		DB.Create(&events[i])
	}

	started := now.Add(-4 * time.Minute)
	finished := now.Add(-4*time.Minute + 2*time.Second)
	jobs := []models.JobRun{
		{
			JobType:     "github.initial_sync",
			Payload:     fmt.Sprintf(`{"repo_id":%d,"full_name":"%s"}`, repo1.ID, repo1.FullName),
			Status:      "completed",
			Attempts:    1,
			MaxAttempts: 3,
			StartedAt:   &started,
			FinishedAt:  &finished,
		},
		{
			JobType:     "metrics.refresh_repo",
			Payload:     fmt.Sprintf(`{"repo_id":%d}`, repo1.ID),
			Status:      "completed",
			Attempts:    1,
			MaxAttempts: 3,
			StartedAt:   &started,
			FinishedAt:  &finished,
		},
		{
			JobType:     "ai.classify_issue",
			Payload:     fmt.Sprintf(`{"issue_id":%d,"repo_id":%d}`, issues[0].ID, repo1.ID),
			Status:      "completed",
			Attempts:    1,
			MaxAttempts: 3,
			StartedAt:   &started,
			FinishedAt:  &finished,
		},
	}
	for i := range jobs {
		DB.Create(&jobs[i])
	}

	// Seed Notifications
	notifs := []models.Notification{
		{
			UserID:  user.ID,
			Title:   "CI Failure on PR #112",
			Message: fmt.Sprintf("%s: workflow 'CI Build & Test' failed on branch feat/webhooks", repo1.FullName),
			Type:    "ci_failure",
			Link:    "/inbox",
		},
		{
			UserID:  user.ID,
			Title:   "Review Requested: PR #115",
			Message: fmt.Sprintf("alex-k requested your review on %s#115 (Redis cache-aside)", repo1.FullName),
			Type:    "review_requested",
			Link:    "/repositories",
		},
		{
			UserID:  user.ID,
			Title:   "Repository Sync Completed",
			Message: fmt.Sprintf("Imported 5 issues and 5 pull requests across 3 repositories in %s", org.Name),
			Type:    "sync_complete",
			Link:    "/dashboard",
		},
	}
	for i := range notifs {
		DB.Create(&notifs[i])
	}

	return &org, nil
}
