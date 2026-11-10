# API Reference (DevPulse Express Backend)

The DevPulse Node.js + Express backend serves REST endpoints on port `8000` with Redis-backed fixed-window rate limiting (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`) and cache-aside telemetry (`X-Cache: HIT | MISS`). Errors consistently return JSON `{ "detail": "..." }`.

---

## 1. Health & Readiness Probes

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | No | Liveness check (`status`, `service`, `version`, `cache_mode`) |
| `GET` | `/ready` | No | Readiness check (verifies PostgreSQL connectivity + Redis `cache_stats`; returns `503` if degraded) |

---

## 2. Authentication & Identity

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/auth/register` | No | Register account (`201 Created`) & provision initial workspace |
| `POST` | `/auth/login` | No | Authenticate via JSON or `application/x-www-form-urlencoded` using username or email; returns JWT `access_token` |
| `POST` | `/auth/demo` | No | One-click Demo Engineer login (`@alex-dev`) with pre-seeded workspace |
| `GET` | `/auth/me` or `/me` | Bearer | Current authenticated user profile |

---

## 3. Users CRUD

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/users` | No | Create user (`201`) |
| `GET` | `/users` | No | Paginated user list (`page`, `limit`, `search`, `sort_by`, `order`) |
| `GET` | `/users/:id` | No | Fetch single user by ID |
| `PATCH` | `/users/:id` | No | Partial user update |
| `DELETE` | `/users/:id` | No | Delete user (`204 No Content`) |

---

## 4. Organizations (Workspaces), RBAC, Projects & Tasks

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/organizations` | Bearer | List user's workspaces with role (`owner`, `admin`, `member`), member counts, and repo counts |
| `POST` | `/organizations` | Bearer | Create a new organization workspace (`201`) |
| `GET` | `/organizations/:id/members` | Bearer | List workspace members and RBAC roles |
| `POST` | `/organizations/:id/members` | Bearer | Add member (`owner` / `admin` required) |
| `GET` | `/projects` | Bearer | List projects in organization (`?org_id=`) |
| `POST` | `/projects` | Bearer | Create project (`201`) |
| `GET` | `/tasks` | Bearer | List tasks (filter by `org_id`, `status`, `priority`, `search`) |
| `POST` | `/tasks` | Bearer | Create task & recompute Developer Inbox (`201`) |
| `PATCH` | `/tasks/:id` | Bearer | Partial task update (marking `done` resolves linked inbox item) |
| `DELETE` | `/tasks/:id` | Bearer | Delete task & linked inbox entries (`204`) |

---

## 5. Repositories, Sync, Issues & Pull Requests

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/repositories` | Bearer | List connected GitHub repositories ordered by `importance DESC` |
| `POST` | `/repositories` | Bearer | Connect repository & enqueue `github.initial_sync` job (`201`) |
| `GET` | `/repositories/:id` | Bearer | Get single repository details |
| `POST` | `/repositories/:id/sync` | Bearer | Enqueue background sync job (`202 Accepted`) |
| `GET` | `/repositories/:id/issues` | Bearer | Paginated issues with `state`, `category`, and `search` filters |
| `POST` | `/repositories/:id/issues` | Bearer | Create issue, run AI triage classifier, and update metrics (`201`) |
| `PATCH` | `/repositories/:id/issues/:issueId` | Bearer | Close/reopen or update issue labels & AI fields |
| `GET` | `/repositories/:id/pull-requests` | Bearer | List pull requests with `state` and `ci_state` filters |

---

## 6. GitHub Webhooks (HMAC Security & Idempotency)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/webhooks/github` | HMAC `X-Hub-Signature-256` | Reads raw request buffer (`express.raw`), verifies HMAC-SHA256, validates `X-GitHub-Event` / `X-GitHub-Delivery`, enforces `delivery_id` idempotency, persists event, and enqueues worker job (`202` or `200 duplicate_ignored`) |
| `POST` | `/webhooks/github/simulate` | Bearer | Signs a synthetic payload with HMAC-SHA256 and runs it through the webhook pipeline (`duplicate: true` tests idempotency) |
| `GET` | `/webhooks/events` | Bearer | List last 30 ingested webhook events |

---

## 7. Product Intelligence: Developer Inbox, Dashboard, Analytics, Workers & AI

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/inbox` | Bearer | Ranked developer signals (`signal_type`, `status`, `search`) with priority factor breakdown |
| `PATCH` | `/inbox/:id` | Bearer | Update status via `action`: `read`, `unread`, `snooze` (`snooze_hours`), or `resolve` |
| `POST` | `/inbox/recompute` | Bearer | Recompute deterministic priority scores across workspace |
| `GET` | `/dashboard` | Bearer | Aggregated KPIs, repos, top inbox, recent jobs/events, AI recap cached via `dashboard:user:{id}:v1` (`?refresh=true` bypasses cache) |
| `POST` | `/dashboard/invalidate-cache` | Bearer | Explicitly invalidate `dashboard:` and `analytics:` cache keys |
| `GET` | `/analytics/repositories/:id` | Bearer | PR cycle time, first review latency, issue aging, workload, category breakdown, and 14-day time series |
| `GET` | `/notifications` | Bearer | Last 40 in-app notifications + `unread_count` |
| `PATCH` or `POST` | `/notifications/:id/read` | Bearer | Mark single notification as read |
| `POST` | `/notifications/read-all` or `/notifications/mark-all-read` | Bearer | Mark all user notifications as read |
| `GET` | `/jobs` | Bearer | List last 40 `job_runs`, status counters, and `cache_stats` |
| `POST` | `/jobs/trigger` | Bearer | Enqueue worker job (`simulate_fail: true` tests 429 exponential backoff & DLQ) (`202`) |
| `POST` | `/jobs/:id/retry` | Bearer | Reset failed or `dead_letter` job and re-enqueue |
| `POST` | `/ai/classify-issue/:id` | Bearer | Run keyword-based AI triage (`security`/`P0`, `performance`/`P1`, `bug`/`P1`, `reliability`/`P1`, `feature`/`P2`) |
