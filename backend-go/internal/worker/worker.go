package worker

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"
	"time"

	"devnest/internal/cache"
	"devnest/internal/db"
	"devnest/internal/models"
)

const QueueName = "devpulse:jobs:v1"

// EnqueueJob creates a JobRun record in PostgreSQL and pushes its ID onto the Redis/Memory queue.
func EnqueueJob(jobType string, payloadObj interface{}) (*models.JobRun, error) {
	payloadBytes, _ := json.Marshal(payloadObj)
	job := &models.JobRun{
		JobType:     jobType,
		Payload:     string(payloadBytes),
		Status:      "queued",
		Attempts:    0,
		MaxAttempts: 3,
	}
	if err := db.DB.Create(job).Error; err != nil {
		return nil, err
	}

	if cache.Default != nil {
		cache.Default.Enqueue(QueueName, fmt.Sprintf("%d", job.ID))
	}
	return job, nil
}

// StartPool launches background worker goroutines that poll the queue and retry due jobs.
func StartPool(concurrency int) {
	if concurrency < 1 {
		concurrency = 2
	}
	log.Printf("Starting DevPulse background worker pool (%d workers)", concurrency)

	for i := 0; i < concurrency; i++ {
		go workerLoop(i + 1)
	}

	// Retry scheduler loop: checks for jobs in 'retrying' or 'queued' state that are due
	go retrySchedulerLoop()
}

func workerLoop(workerID int) {
	for {
		if cache.Default != nil {
			if jobIDStr, ok := cache.Default.Dequeue(QueueName); ok {
				var jobID uint
				if _, err := fmt.Sscanf(jobIDStr, "%d", &jobID); err == nil && jobID > 0 {
					ProcessJobByID(jobID)
					continue
				}
			}
		}
		time.Sleep(350 * time.Millisecond)
	}
}

func retrySchedulerLoop() {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	for range ticker.C {
		if db.DB == nil {
			continue
		}
		now := time.Now().UTC()
		var dueJobs []models.JobRun
		db.DB.Where(
			"(status = ? AND (next_retry_at IS NULL OR next_retry_at <= ?)) OR (status = ? AND created_at <= ?)",
			"retrying", now, "queued", now.Add(-3*time.Second),
		).Limit(10).Find(&dueJobs)

		for _, j := range dueJobs {
			ProcessJobByID(j.ID)
		}
	}
}

// ProcessJobByID executes a single JobRun with exponential backoff and dead-letter handling.
func ProcessJobByID(jobID uint) {
	var job models.JobRun
	if err := db.DB.First(&job, jobID).Error; err != nil {
		return
	}
	if job.Status == "completed" || job.Status == "dead_letter" || job.Status == "running" {
		return
	}

	now := time.Now().UTC()
	job.Status = "running"
	job.Attempts++
	job.StartedAt = &now
	db.DB.Save(&job)

	err := executeJobPayload(&job)
	finishTime := time.Now().UTC()

	if err != nil {
		job.Error = err.Error()
		if job.Attempts >= job.MaxAttempts {
			// Move permanently failing job to dead_letter state for inspection
			job.Status = "dead_letter"
			job.FinishedAt = &finishTime
			job.NextRetryAt = nil
			log.Printf("[Worker] Job #%d (%s) moved to dead_letter after %d attempts: %v", job.ID, job.JobType, job.Attempts, err)
		} else {
			// Exponential backoff: 2^attempts seconds
			backoffSeconds := int(math.Pow(2, float64(job.Attempts)))
			nextRetry := finishTime.Add(time.Duration(backoffSeconds) * time.Second)
			job.Status = "retrying"
			job.NextRetryAt = &nextRetry
			log.Printf("[Worker] Job #%d (%s) failed (attempt %d/%d), retrying in %ds: %v",
				job.ID, job.JobType, job.Attempts, job.MaxAttempts, backoffSeconds, err)
		}
		db.DB.Save(&job)
		return
	}

	job.Status = "completed"
	job.Error = ""
	job.FinishedAt = &finishTime
	job.NextRetryAt = nil
	db.DB.Save(&job)

	// Invalidate cached views after background job completes
	if cache.Default != nil {
		cache.Default.InvalidatePrefix("dashboard:")
		cache.Default.InvalidatePrefix("analytics:")
	}
}

func executeJobPayload(job *models.JobRun) error {
	var payload map[string]interface{}
	_ = json.Unmarshal([]byte(job.Payload), &payload)

	// Support simulated transient 429 failure for operational testing (Section 13 of blueprint)
	if simFail, ok := payload["simulate_fail"].(bool); ok && simFail {
		return errors.New("GitHub API 429 Too Many Requests: secondary rate limit exceeded (Retry-After: backoff)")
	}

	switch job.JobType {
	case "github.initial_sync":
		repoID := extractUint(payload, "repo_id")
		return runInitialSync(repoID)
	case "github.process_event":
		eventID := extractUint(payload, "event_id")
		return runProcessWebhookEvent(eventID)
	case "notifications.create":
		userID := extractUint(payload, "user_id")
		title, _ := payload["title"].(string)
		msg, _ := payload["message"].(string)
		nType, _ := payload["type"].(string)
		if userID > 0 && title != "" {
			n := models.Notification{
				UserID:  userID,
				Title:   title,
				Message: msg,
				Type:    nType,
				Link:    "/inbox",
			}
			db.DB.Create(&n)
		}
		return nil
	case "metrics.refresh_repo":
		repoID := extractUint(payload, "repo_id")
		return RefreshRepositoryMetrics(repoID)
	case "metrics.refresh_user":
		userID := extractUint(payload, "user_id")
		orgID := extractUint(payload, "org_id")
		if userID > 0 && orgID > 0 {
			RecomputeDeveloperInbox(userID, orgID)
		}
		return nil
	case "ai.classify_issue":
		issueID := extractUint(payload, "issue_id")
		return ClassifyIssueWithAI(issueID)
	case "github.reconcile":
		var repos []models.Repository
		db.DB.Find(&repos)
		for _, r := range repos {
			_ = RefreshRepositoryMetrics(r.ID)
		}
		return nil
	default:
		return nil
	}
}

func runInitialSync(repoID uint) error {
	if repoID == 0 {
		return nil
	}
	var repo models.Repository
	if err := db.DB.First(&repo, repoID).Error; err != nil {
		return err
	}

	now := time.Now().UTC()
	var issueCount int64
	db.DB.Model(&models.Issue{}).Where("repo_id = ?", repo.ID).Count(&issueCount)

	if issueCount == 0 {
		// Seed initial issues & PRs for newly connected repository
		newIssues := []models.Issue{
			{
				RepoID:      repo.ID,
				GitHubID:    time.Now().UnixNano()%900000 + 10000,
				Number:      1,
				Title:       fmt.Sprintf(" Investigate memory spike in %s under high webhook concurrency", repo.Name),
				Body:        "Observed p99 latency increase during burst webhook deliveries.",
				State:       "open",
				Labels:      "bug,performance",
				AuthorLogin: repo.Owner,
				OpenedAt:    now.Add(-36 * time.Hour),
			},
			{
				RepoID:      repo.ID,
				GitHubID:    time.Now().UnixNano()%900000 + 20000,
				Number:      2,
				Title:       fmt.Sprintf("Add automated integration test suite for %s", repo.Name),
				Body:        "Cover idempotency, rate limit headers, and fallback mode.",
				State:       "open",
				Labels:      "testing,enhancement",
				AuthorLogin: repo.Owner,
				OpenedAt:    now.Add(-14 * time.Hour),
			},
		}
		for i := range newIssues {
			ClassifyIssueStruct(&newIssues[i])
			db.DB.Create(&newIssues[i])
		}

		revAt := now.Add(-4 * time.Hour)
		pr := models.PullRequest{
			RepoID:            repo.ID,
			GitHubID:          time.Now().UnixNano()%900000 + 30000,
			Number:            10,
			Title:             fmt.Sprintf("feat(%s): add structured telemetry and health checks", repo.Name),
			Body:              "Adds /health and /ready probes along with job latency metrics.",
			AuthorLogin:       repo.Owner,
			RequestedReviewer: repo.Owner,
			State:             "open",
			FilesChanged:      4,
			Additions:         145,
			Deletions:         18,
			CIState:           "success",
			AISummary:         "Adds liveness/readiness probes and structured logging.",
			AIRiskNotes:       "Low risk; backwards-compatible endpoints.",
			OpenedAt:          now.Add(-8 * time.Hour),
			FirstReviewAt:     &revAt,
		}
		db.DB.Create(&pr)
	}

	repo.LastSyncedAt = &now
	db.DB.Save(&repo)

	_ = RefreshRepositoryMetrics(repo.ID)

	// Recompute inbox for all members of this organization
	var members []models.OrganizationMember
	db.DB.Where("org_id = ?", repo.OrgID).Find(&members)
	for _, m := range members {
		RecomputeDeveloperInbox(m.UserID, repo.OrgID)
	}
	return nil
}

func runProcessWebhookEvent(eventID uint) error {
	if eventID == 0 {
		return nil
	}
	var ev models.GitHubEvent
	if err := db.DB.First(&ev, eventID).Error; err != nil {
		return err
	}
	if ev.Processed {
		return nil // Idempotent guard
	}

	now := time.Now().UTC()
	var payload map[string]interface{}
	_ = json.Unmarshal([]byte(ev.PayloadRef), &payload)

	title, _ := payload["title"].(string)
	if title == "" {
		title = fmt.Sprintf("Webhook %s (%s)", ev.EventType, ev.Action)
	}

	var repo models.Repository
	if ev.RepoID > 0 {
		_ = db.DB.First(&repo, ev.RepoID).Error
	}

	switch ev.EventType {
	case "issues":
		issue := models.Issue{
			RepoID:      ev.RepoID,
			GitHubID:    now.UnixNano() % 1000000,
			Number:      int(now.Unix() % 500),
			Title:       title,
			Body:        "Ingested in near real-time via GitHub Webhook delivery " + ev.DeliveryID,
			State:       "open",
			Labels:      "webhook,triage",
			AuthorLogin: "github-webhook",
			OpenedAt:    now,
		}
		ClassifyIssueStruct(&issue)
		db.DB.Create(&issue)
	case "pull_request":
		ciState := "success"
		if ev.Action == "failed" || strings.Contains(strings.ToLower(title), "fail") {
			ciState = "failure"
		}
		pr := models.PullRequest{
			RepoID:            ev.RepoID,
			GitHubID:          now.UnixNano() % 1000000,
			Number:            int(now.Unix() % 300),
			Title:             title,
			Body:              "Pull request synchronized via GitHub webhook " + ev.DeliveryID,
			AuthorLogin:       "contributor",
			RequestedReviewer: repo.Owner,
			State:             "open",
			FilesChanged:      6,
			Additions:         164,
			Deletions:         29,
			CIState:           ciState,
			AISummary:         "Webhook-ingested pull request awaiting review.",
			AIRiskNotes:       "Automated webhook ingestion.",
			OpenedAt:          now,
		}
		db.DB.Create(&pr)
	case "workflow_run":
		// Mark open PR CI state if workflow failed
		var openPR models.PullRequest
		if err := db.DB.Where("repo_id = ? AND state = ?", ev.RepoID, "open").Order("created_at DESC").First(&openPR).Error; err == nil {
			if ev.Action == "failed" {
				openPR.CIState = "failure"
			} else {
				openPR.CIState = "success"
			}
			db.DB.Save(&openPR)
		}
	}

	ev.Processed = true
	ev.ProcessedAt = &now
	db.DB.Save(&ev)

	if repo.ID > 0 {
		_ = RefreshRepositoryMetrics(repo.ID)
		var members []models.OrganizationMember
		db.DB.Where("org_id = ?", repo.OrgID).Find(&members)
		for _, m := range members {
			RecomputeDeveloperInbox(m.UserID, repo.OrgID)
			notif := models.Notification{
				UserID:  m.UserID,
				EventID: &ev.ID,
				Title:   fmt.Sprintf("GitHub %s: %s", ev.EventType, ev.Action),
				Message: fmt.Sprintf("[%s] %s", repo.FullName, title),
				Type:    ev.EventType,
				Link:    "/inbox",
			}
			db.DB.Create(&notif)
		}
	}
	return nil
}

// RefreshRepositoryMetrics computes repository health metrics (Section 10 of Blueprint).
func RefreshRepositoryMetrics(repoID uint) error {
	if repoID == 0 {
		return nil
	}
	var repo models.Repository
	if err := db.DB.First(&repo, repoID).Error; err != nil {
		return err
	}

	var openIssues int64
	db.DB.Model(&models.Issue{}).Where("repo_id = ? AND state = ?", repo.ID, "open").Count(&openIssues)

	var prs []models.PullRequest
	db.DB.Where("repo_id = ?", repo.ID).Find(&prs)

	openPRs := 0
	totalPRs := len(prs)
	ciSuccessCount := 0
	for _, pr := range prs {
		if pr.State == "open" {
			openPRs++
		}
		if pr.CIState == "success" {
			ciSuccessCount++
		}
	}

	ciRel := 100.0
	if totalPRs > 0 {
		ciRel = math.Round((float64(ciSuccessCount)*100.0/float64(totalPRs))*10) / 10
	}

	now := time.Now().UTC()
	repo.OpenIssuesCount = int(openIssues)
	repo.OpenPRsCount = openPRs
	repo.CIReliability = ciRel
	repo.LastSyncedAt = &now
	db.DB.Save(&repo)

	return nil
}

// RecomputeDeveloperInbox implements the Deterministic Priority Scoring Engine (Section 10 of Blueprint):
// score = urgency + age_weight + direct_assignment + blocking_factor + repository_weight
func RecomputeDeveloperInbox(userID, orgID uint) {
	var user models.User
	if err := db.DB.First(&user, userID).Error; err != nil {
		return
	}

	var repos []models.Repository
	db.DB.Where("org_id = ?", orgID).Find(&repos)
	repoMap := make(map[uint]models.Repository)
	var repoIDs []uint
	for _, r := range repos {
		repoMap[r.ID] = r
		repoIDs = append(repoIDs, r.ID)
	}

	now := time.Now().UTC()

	// 1. Evaluate open Pull Requests (CI failures & PRs needing review)
	if len(repoIDs) > 0 {
		var openPRs []models.PullRequest
		db.DB.Where("repo_id IN ? AND state = ?", repoIDs, "open").Find(&openPRs)

		for _, pr := range openPRs {
			repo := repoMap[pr.RepoID]
			ageHours := int(now.Sub(pr.OpenedAt).Hours())
			ageWeight := minInt(25, maxInt(5, ageHours/3))
			repoWeight := repo.Importance
			if repoWeight == 0 {
				repoWeight = 15
			}

			// Signal A: CI Failure on Open PR
			if pr.CIState == "failure" {
				urgency := 35
				directAssign := 20
				blocking := 25
				score := urgency + ageWeight + directAssign + blocking + repoWeight
				explanation := fmt.Sprintf("Urgency(%d) + Age(%d) + DirectAssignment(%d) + BlockingCI(%d) + RepoWeight(%d) = %d",
					urgency, ageWeight, directAssign, blocking, repoWeight, score)

				upsertInboxItem(models.InboxItem{
					UserID:                userID,
					OrgID:                 orgID,
					RepoID:                &repo.ID,
					RepoFullName:          repo.FullName,
					SignalType:            "ci_failure",
					Title:                 fmt.Sprintf("CI Failing on PR #%d: %s", pr.Number, pr.Title),
					Subtitle:              fmt.Sprintf("%s • Branch blocked by failing CI checks (%d files touched)", repo.FullName, pr.FilesChanged),
					SourceURL:             fmt.Sprintf("%s/pull/%d", repo.HTMLURL, pr.Number),
					RefType:               "pr",
					RefID:                 pr.ID,
					PriorityScore:         score,
					UrgencyScore:          urgency,
					AgeWeight:             ageWeight,
					DirectAssignmentScore: directAssign,
					BlockingFactor:        blocking,
					RepoWeight:            repoWeight,
					Explanation:           explanation,
				})
			}

			// Signal B: PR Needs Review
			urgency := 25
			directAssign := 15
			if strings.EqualFold(pr.RequestedReviewer, user.Username) || pr.RequestedReviewer != "" {
				directAssign = 25
			}
			blocking := 10
			if pr.FilesChanged > 5 {
				blocking = 18
			}
			score := urgency + ageWeight + directAssign + blocking + repoWeight
			explanation := fmt.Sprintf("Urgency(%d) + Age(%d) + ReviewerRequested(%d) + ScopeBlocking(%d) + RepoWeight(%d) = %d",
				urgency, ageWeight, directAssign, blocking, repoWeight, score)

			upsertInboxItem(models.InboxItem{
				UserID:                userID,
				OrgID:                 orgID,
				RepoID:                &repo.ID,
				RepoFullName:          repo.FullName,
				SignalType:            "pr_needs_review",
				Title:                 fmt.Sprintf("Review Requested on PR #%d: %s", pr.Number, pr.Title),
				Subtitle:              fmt.Sprintf("%s • Author: @%s • +%d/-%d across %d files", repo.FullName, pr.AuthorLogin, pr.Additions, pr.Deletions, pr.FilesChanged),
				SourceURL:             fmt.Sprintf("%s/pull/%d", repo.HTMLURL, pr.Number),
				RefType:               "pr_review",
				RefID:                 pr.ID,
				PriorityScore:         score,
				UrgencyScore:          urgency,
				AgeWeight:             ageWeight,
				DirectAssignmentScore: directAssign,
				BlockingFactor:        blocking,
				RepoWeight:            repoWeight,
				Explanation:           explanation,
			})
		}

		// 2. Evaluate Open Issues (Aging or High-Priority Issues)
		var openIssues []models.Issue
		db.DB.Where("repo_id IN ? AND state = ?", repoIDs, "open").Find(&openIssues)
		for _, iss := range openIssues {
			repo := repoMap[iss.RepoID]
			ageHours := int(now.Sub(iss.OpenedAt).Hours())
			ageWeight := minInt(30, maxInt(5, ageHours/4))
			urgency := 15
			blocking := 10
			if strings.Contains(iss.Labels, "security") || iss.AIPriority == "P0" {
				urgency = 35
				blocking = 25
			} else if strings.Contains(iss.Labels, "bug") || iss.AIPriority == "P1" {
				urgency = 25
				blocking = 15
			}
			directAssign := 15
			if iss.AssigneeID != nil && *iss.AssigneeID == userID {
				directAssign = 20
			}
			repoWeight := repo.Importance
			if repoWeight == 0 {
				repoWeight = 15
			}
			score := urgency + ageWeight + directAssign + blocking + repoWeight
			explanation := fmt.Sprintf("Urgency(%d) + IssueAge(%d) + Assigned(%d) + Severity(%d) + RepoWeight(%d) = %d",
				urgency, ageWeight, directAssign, blocking, repoWeight, score)

			upsertInboxItem(models.InboxItem{
				UserID:                userID,
				OrgID:                 orgID,
				RepoID:                &repo.ID,
				RepoFullName:          repo.FullName,
				SignalType:            "old_issue",
				Title:                 fmt.Sprintf("Issue #%d (%s): %s", iss.Number, defaultStr(iss.AIPriority, "P2"), iss.Title),
				Subtitle:              fmt.Sprintf("%s • Opened %dh ago • Labels: %s", repo.FullName, ageHours, defaultStr(iss.Labels, "none")),
				SourceURL:             fmt.Sprintf("%s/issues/%d", repo.HTMLURL, iss.Number),
				RefType:               "issue",
				RefID:                 iss.ID,
				PriorityScore:         score,
				UrgencyScore:          urgency,
				AgeWeight:             ageWeight,
				DirectAssignmentScore: directAssign,
				BlockingFactor:        blocking,
				RepoWeight:            repoWeight,
				Explanation:           explanation,
			})
		}
	}

	// 3. Evaluate Tasks Due Soon
	var tasks []models.Task
	db.DB.Where("org_id = ? AND status != ?", orgID, "done").Find(&tasks)
	for _, t := range tasks {
		urgency := 20
		if t.Priority == "urgent" {
			urgency = 35
		} else if t.Priority == "high" {
			urgency = 28
		}
		ageWeight := 10
		if t.DueAt != nil {
			hoursUntilDue := int(t.DueAt.Sub(now).Hours())
			if hoursUntilDue <= 0 {
				ageWeight = 30 // Overdue!
			} else if hoursUntilDue <= 24 {
				ageWeight = 22
			}
		}
		directAssign := 20
		blocking := 12
		if t.Status == "blocked" {
			blocking = 25
		}
		repoWeight := 15
		score := urgency + ageWeight + directAssign + blocking + repoWeight
		explanation := fmt.Sprintf("TaskPriority(%d) + DueUrgency(%d) + Assigned(%d) + StatusFactor(%d) + WorkspaceWeight(%d) = %d",
			urgency, ageWeight, directAssign, blocking, repoWeight, score)

		upsertInboxItem(models.InboxItem{
			UserID:                userID,
			OrgID:                 orgID,
			RepoFullName:          "Workspace Task",
			SignalType:            "task_due_soon",
			Title:                 fmt.Sprintf("Task [%s]: %s", strings.ToUpper(t.Priority), t.Title),
			Subtitle:              fmt.Sprintf("Status: %s • %s", t.Status, t.Description),
			SourceURL:             "/tasks",
			RefType:               "task",
			RefID:                 t.ID,
			PriorityScore:         score,
			UrgencyScore:          urgency,
			AgeWeight:             ageWeight,
			DirectAssignmentScore: directAssign,
			BlockingFactor:        blocking,
			RepoWeight:            repoWeight,
			Explanation:           explanation,
		})
	}
}

func upsertInboxItem(item models.InboxItem) {
	var existing models.InboxItem
	err := db.DB.Where("user_id = ? AND ref_type = ? AND ref_id = ? AND signal_type = ?",
		item.UserID, item.RefType, item.RefID, item.SignalType).First(&existing).Error
	if err == nil {
		// Preserve user's read/resolved/snoozed status while updating priority score
		existing.PriorityScore = item.PriorityScore
		existing.UrgencyScore = item.UrgencyScore
		existing.AgeWeight = item.AgeWeight
		existing.DirectAssignmentScore = item.DirectAssignmentScore
		existing.BlockingFactor = item.BlockingFactor
		existing.RepoWeight = item.RepoWeight
		existing.Explanation = item.Explanation
		existing.Title = item.Title
		existing.Subtitle = item.Subtitle
		db.DB.Save(&existing)
		return
	}
	item.Status = "unread"
	db.DB.Create(&item)
}

// ClassifyIssueWithAI classifies an issue in the database and saves AI suggestions (Section 17).
func ClassifyIssueWithAI(issueID uint) error {
	var issue models.Issue
	if err := db.DB.First(&issue, issueID).Error; err != nil {
		return err
	}
	ClassifyIssueStruct(&issue)
	return db.DB.Save(&issue).Error
}

// ClassifyIssueStruct populates AICategory, AIPriority, and AISummary from title, body, and labels.
func ClassifyIssueStruct(issue *models.Issue) {
	text := strings.ToLower(issue.Title + " " + issue.Body + " " + issue.Labels)
	switch {
	case strings.Contains(text, "security") || strings.Contains(text, "hmac") || strings.Contains(text, "auth") || strings.Contains(text, "vuln"):
		issue.AICategory = "security"
		issue.AIPriority = "P0"
		issue.AISummary = "AI Suggestion: Security/Authentication boundary issue. Verify signature validation and token scopes immediately."
	case strings.Contains(text, "perf") || strings.Contains(text, "index") || strings.Contains(text, "slow") || strings.Contains(text, "spike") || strings.Contains(text, "latency"):
		issue.AICategory = "performance"
		issue.AIPriority = "P1"
		issue.AISummary = "AI Suggestion: Performance & query optimization opportunity. Check database composite indexes and cache TTLs."
	case strings.Contains(text, "bug") || strings.Contains(text, "fail") || strings.Contains(text, "error") || strings.Contains(text, "crash"):
		issue.AICategory = "bug"
		issue.AIPriority = "P1"
		issue.AISummary = "AI Suggestion: Functional defect impacting reliability. Add regression test coverage alongside fix."
	case strings.Contains(text, "worker") || strings.Contains(text, "retry") || strings.Contains(text, "dead-letter") || strings.Contains(text, "queue"):
		issue.AICategory = "reliability"
		issue.AIPriority = "P1"
		issue.AISummary = "AI Suggestion: Asynchronous worker resilience task. Ensure idempotency and exponential backoff guards."
	default:
		issue.AICategory = "feature"
		issue.AIPriority = "P2"
		issue.AISummary = "AI Suggestion: Product enhancement aligned with developer workflow roadmap."
	}
}

func extractUint(m map[string]interface{}, key string) uint {
	if v, ok := m[key]; ok {
		switch val := v.(type) {
		case float64:
			return uint(val)
		case int:
			return uint(val)
		case uint:
			return val
		}
	}
	return 0
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func defaultStr(s, def string) string {
	if strings.TrimSpace(s) == "" {
		return def
	}
	return s
}

