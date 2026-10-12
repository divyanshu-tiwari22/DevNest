# Changelog & Project History

All notable changes and milestones for DevNest (DevPulse) are recorded in this file.

---

## [2026-10-08] — Full DevPulse Blueprint Implementation

### PostgreSQL Data Model (14 Tables + Indexes)
- Expanded `internal/models/user.go` and `internal/db/db.go` to migrate all 14 core relational tables: `users`, `organizations`, `organization_members` (RBAC), `projects`, `repositories`, `issues`, `pull_requests`, `reviews`, `github_events` (unique `delivery_id`), `tasks`, `inbox_items`, `notifications`, `daily_metrics`, and `job_runs`.
- Added automatic workspace provisioning and realistic engineering data seeding (`EnsureUserWorkspace`).

### Redis Cache-Aside, Rate Limiting & Queue Transport
- Implemented `internal/cache/redis.go` supporting Redis RESP over TCP (`localhost:6379`) with automatic fallback to an in-memory TTL cache and queue when Redis is unreachable.
- Implemented `dashboard:user:{id}:v1` cache-aside flow (60s TTL) with explicit event-driven cache invalidation and `X-Cache: HIT | MISS` headers.
- Implemented Fixed-Window Rate Limiting middleware (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`).

### Background Worker Pool & Retry Engine
- Implemented `internal/worker/worker.go` and standalone worker entrypoint `cmd/worker/main.go`.
- Added all 7 worker job types (`github.initial_sync`, `github.process_event`, `notifications.create`, `metrics.refresh_repo`, `metrics.refresh_user`, `ai.classify_issue`, `github.reconcile`).
- Implemented exponential backoff (`2^attempts` seconds) and `dead_letter` failure state inspection with manual operator retry (`POST /jobs/:id/retry`).

### GitHub Webhooks, Product Intelligence & Optional AI Layer
- Implemented 6-step GitHub Webhook security pipeline (`POST /webhooks/github`) with `X-Hub-Signature-256` HMAC-SHA256 verification and `X-GitHub-Delivery` idempotency guard, plus an interactive simulator (`POST /webhooks/github/simulate`).
- Implemented the Deterministic Priority Scoring Engine (`score = urgency + age_weight + direct_assignment + blocking_factor + repository_weight`) for the Developer Inbox (`GET /inbox`).
- Implemented Repository Health Analytics (`GET /analytics/repositories/:id`) computing PR Cycle Time, First Review Latency, Issue Aging, CI Reliability, Release Cadence, and Workload.
- Implemented async AI issue classification and Weekly Engineering Pulse summaries.

### React + TypeScript Frontend
- Built the complete 7-module DevPulse UI (`frontend/src/App.tsx`, `frontend/src/components/AnalyticsCharts.tsx`, `frontend/src/hooks/useDevPulse.ts`, `frontend/src/api/devpulse.ts`) with Dashboard, Developer Inbox (with visual factor breakdown bars), Repositories/Issues/PRs, Webhook HMAC & Idempotency Simulator, Tasks, SVG Velocity & Commit Analytics Charts, Worker/Queue Observability, and Workspace RBAC Settings.

---

## [2026-10-01] — Initial Go Conversion & Documentation Split
- Converted initial Python/FastAPI backend to Go 1.22 (`backend-go/`).
- Split project documentation into modular files under `docs/`.
