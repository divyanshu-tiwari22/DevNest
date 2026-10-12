# Database Documentation (14 Core Tables)

DevNest (DevPulse) uses **PostgreSQL 17** managed via **GORM** in Go (`backend-go/internal/models/user.go` & `backend-go/internal/db/db.go`). All 14 tables from Section 4 of the DevPulse Blueprint are automatically migrated at startup.

---

## 1. Core Relational Schema Overview

| Table | Important Fields | Purpose |
|---|---|---|
| `users` | `id`, `email`, `username`, `name`, `github_username`, `created_at` | Developer identity |
| `organizations` | `id`, `name`, `slug`, `description`, `created_at` | Workspace / team boundary |
| `organization_members` | `id`, `org_id`, `user_id`, `role` (`owner`, `admin`, `member`) | Server-side RBAC |
| `projects` | `id`, `org_id`, `name`, `description`, `status` | Groups repositories and work items |
| `repositories` | `id`, `github_id`, `org_id`, `full_name`, `language`, `ci_reliability`, `importance`, `last_synced_at` | Connected GitHub repositories |
| `issues` | `id`, `repo_id`, `github_id`, `number`, `title`, `state`, `labels`, `ai_category`, `ai_priority`, `ai_summary`, `opened_at` | Repository issues & AI triage |
| `pull_requests` | `id`, `repo_id`, `github_id`, `number`, `title`, `author_login`, `requested_reviewer`, `state`, `ci_state`, `opened_at`, `first_review_at`, `merged_at` | PR lifecycle & review latency |
| `reviews` | `id`, `pr_id`, `reviewer_login`, `state`, `submitted_at` | PR review events |
| `github_events` | `id`, `repo_id`, `event_type`, `delivery_id` (unique), `action`, `payload_ref`, `processed` | Webhook audit log & idempotency |
| `tasks` | `id`, `org_id`, `project_id`, `assignee_id`, `title`, `status`, `priority`, `due_at` | Engineering tasks |
| `inbox_items` | `id`, `user_id`, `org_id`, `repo_id`, `signal_type`, `status`, `priority_score`, `urgency_score`, `age_weight`, `direct_assignment_score`, `blocking_factor`, `repo_weight`, `explanation` | Ranked Developer Inbox items |
| `notifications` | `id`, `user_id`, `event_id`, `title`, `message`, `type`, `read_at`, `created_at` | In-app notification alerts |
| `daily_metrics` | `id`, `repo_id`, `metric_date`, `metric_name`, `value` | 14-day derived repository analytics |
| `job_runs` | `id`, `job_type`, `payload`, `status`, `attempts`, `max_attempts`, `error`, `next_retry_at` | Worker observability & dead-letter queue |

---

## 2. Planned Indexes Implemented

- `users.email` & `users.username` — unique indexes
- `repositories.github_id` — unique index
- `github_events.delivery_id` — unique index for strict webhook idempotency
- `idx_issues_repo_state` on `issues(repo_id, state)`
- `idx_prs_repo_state_created` on `pull_requests(repo_id, state, created_at)`
- `idx_notifications_user_read_created` on `notifications(user_id, read_at, created_at)`
- `idx_tasks_assignee_status_due` on `tasks(assignee_id, status, due_at)`
- `idx_job_runs_status_retry` on `job_runs(status, next_retry_at)`
