# Database Documentation (14 Core Tables)

DevPulse (DevNest) uses **PostgreSQL 17** managed via **Sequelize 6** (`pg` / `pg-hstore`) in Node.js (`backend/src/models/models.js` and `backend/src/db/database.js`). All 14 relational tables are automatically synchronized at startup via `sequelize.sync()`, with an optional `sqlite:` dialect supported for isolated automated testing.

---

## 1. Core Relational Schema Overview

| Table | Important Fields | Purpose |
|---|---|---|
| `users` | `id`, `email`, `username`, `name`, `github_username`, `avatar_url`, `created_at` | Developer identity (`password_hash` excluded from JSON output) |
| `organizations` | `id`, `name`, `slug`, `description`, `created_at` | Workspace / team boundary |
| `organization_members` | `id`, `org_id`, `user_id`, `role` (`owner`, `admin`, `member`), `created_at` | Server-side RBAC |
| `projects` | `id`, `org_id`, `name`, `description`, `status`, `created_at` | Groups repositories and engineering tasks |
| `repositories` | `id`, `github_id` (BIGINT), `org_id`, `full_name`, `language`, `ci_reliability`, `importance`, `last_synced_at` | Connected GitHub repositories |
| `issues` | `id`, `repo_id`, `github_id` (BIGINT), `number`, `title`, `state`, `labels`, `ai_category`, `ai_priority`, `ai_summary`, `opened_at` | Repository issues & AI triage |
| `pull_requests` | `id`, `repo_id`, `github_id` (BIGINT), `number`, `title`, `author_login`, `requested_reviewer`, `state`, `ci_state`, `opened_at`, `first_review_at`, `merged_at` | PR lifecycle & review latency |
| `reviews` | `id`, `pr_id`, `github_id` (BIGINT), `reviewer_login`, `state`, `submitted_at` | PR review events |
| `github_events` | `id`, `repo_id`, `event_type`, `delivery_id` (unique), `action`, `payload_ref`, `processed`, `processed_at` | Webhook audit log & idempotency |
| `tasks` | `id`, `org_id`, `project_id`, `assignee_id`, `title`, `status`, `priority`, `due_at` | Workspace engineering tasks |
| `inbox_items` | `id`, `user_id`, `org_id`, `repo_id`, `signal_type`, `status`, `priority_score`, `urgency_score`, `age_weight`, `direct_assignment_score`, `blocking_factor`, `repo_weight`, `explanation` | Ranked Developer Inbox items |
| `notifications` | `id`, `user_id`, `event_id`, `title`, `message`, `type`, `link`, `read_at`, `created_at` | In-app notification alerts |
| `daily_metrics` | `id`, `repo_id`, `metric_date`, `metric_name`, `value` | 14-day derived repository time-series analytics |
| `job_runs` | `id`, `job_type`, `payload`, `status`, `attempts`, `max_attempts`, `error`, `next_retry_at` | Worker observability & dead-letter queue |

---

## 2. Unique & Composite Indexes

- `idx_users_email_unique` & `idx_users_username_unique` on `users(email)` / `users(username)`
- `idx_organizations_slug_unique` on `organizations(slug)`
- `idx_org_members_org_user_unique` on `organization_members(org_id, user_id)`
- `idx_repositories_github_id_unique` on `repositories(github_id)`
- `idx_github_events_delivery_id_unique` on `github_events(delivery_id)` for strict webhook idempotency
- `idx_issues_repo_state` on `issues(repo_id, state)`
- `idx_prs_repo_state_created` on `pull_requests(repo_id, state, created_at)`
- `idx_notifications_user_read_created` on `notifications(user_id, read_at, created_at)`
- `idx_tasks_assignee_status_due` on `tasks(assignee_id, status, due_at)`
- `idx_daily_metrics_repo_date` on `daily_metrics(repo_id, metric_date)`
- `idx_job_runs_status_retry` on `job_runs(status, next_retry_at)`
