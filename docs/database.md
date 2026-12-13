# Database & Schema Reconciliation

DevNest uses **SQLAlchemy 2.0** (`backend/app/models/models.py`, `backend/app/core/database.py`) supporting PostgreSQL 17 as its primary database and automatic local SQLite persistence (`backend/data/devpulse.sqlite`) when PostgreSQL is unavailable and `ALLOW_SQLITE_FALLBACK=true`.

## All 16 Relational Tables

1. `users`: Account credentials (`BCrypt` hashes), GitHub handle/PAT, avatar URL.
2. `password_reset_tokens`: SHA-256 hashed single-use reset tokens, expiry timestamps, requester IP.
3. `organizations`: Multi-tenant workspaces (`slug` unique index).
4. `organization_members`: RBAC membership roles (`owner`, `admin`, `member`, `viewer`).
5. `projects`: Logical projects grouped under organizations.
6. `repositories`: Connected GitHub repositories (`(org_id, github_id)` composite unique index).
7. `commits`: Synced commit SHAs, messages, authors, diff stats (`(repo_id, sha)` unique index).
8. `issues`: GitHub/workspace issues with deterministic AI triage columns (`ai_category`, `ai_priority`, `ai_summary`).
9. `pull_requests`: Open/merged PRs, diff counts, CI state, first-review and merge timestamps.
10. `reviews`: PR review submissions.
11. `github_events`: Inbound webhook logs enforced for delivery idempotency (`delivery_id` unique index).
12. `tasks`: Workspace tasks with due-date tracking synced to Priority Inbox.
13. `inbox_items`: Ranked Priority Inbox attention signals with transparent score breakdown.
14. `notifications`: In-app notification stream populated by webhook & job workers.
15. `daily_metrics`: 14-day rolling time-series rows per repository for analytics charts.
16. `job_runs`: Durable background worker queue ledger (`queued`, `running`, `retrying`, `completed`, `dead_letter`).

## Automatic Legacy Schema Reconciliation

When starting against an existing SQLite or PostgreSQL database created by older DevNest backends (Node/Sequelize, Go/GORM, or Spring/Hibernate), `reconcile_legacy_schema()` + `_sync_missing_columns()` + `ensure_unique_indexes()` safely perform:
- Renaming legacy split columns (`git_hub_username` -> `github_username`, `git_hub_token` -> `github_token`, `git_hub_id` -> `github_id`, `c_i_reliability` -> `ci_reliability`, `c_i_state` -> `ci_state`, `a_i_category` -> `ai_category`, etc.).
- Normalizing mixed SQLite timestamp formats (`+00:00` / ISO `T...Z`) into standard UTC strings parsed cleanly by `UTCDateTime`.
- Adding newly introduced nullable/defaulted ORM columns via `ALTER TABLE ... ADD COLUMN` without dropping existing user data.
- Dropping overly restrictive legacy constraints on `users` and creating scoped composite unique indexes.
