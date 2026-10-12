# API Reference (DevPulse Blueprint)

The DevPulse Go backend serves REST endpoints on port `8000` with Redis-backed rate limiting (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`) and cache-aside telemetry (`X-Cache: HIT | MISS`).

---

## 1. Health & Readiness Probes

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | No | Liveness check (`status`, `cache_mode`) |
| `GET` | `/ready` | No | Readiness check (verifies PostgreSQL + Redis connectivity) |

---

## 2. Authentication & Identity

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/auth/register` | No | Register account & provision initial workspace |
| `POST` | `/auth/login` | No | Authenticate and receive JWT token |
| `POST` | `/auth/demo` | No | 1-click Demo Engineer login (`@alex-dev`) with pre-seeded workspace |
| `GET` | `/auth/me` or `/me` | Bearer | Current authenticated user profile |

---

## 3. Organizations (Workspaces), RBAC, Projects & Tasks

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/organizations` | Bearer | List user's workspaces with role (`owner`, `admin`, `member`) |
| `POST` | `/organizations` | Bearer | Create a new organization workspace |
| `GET` | `/organizations/:id/members` | Bearer | List workspace members and RBAC roles |
| `POST` | `/organizations/:id/members` | Bearer | Add member (`owner` / `admin` required) |
| `GET` | `/projects` | Bearer | List projects in organization |
| `POST` | `/projects` | Bearer | Create project |
| `GET` | `/tasks` | Bearer | List tasks (filter by `status`, `priority`, `search`) |
| `POST` | `/tasks` | Bearer | Create task & recompute Developer Inbox |
| `PATCH` | `/tasks/:id` | Bearer | Update task status/priority/due date |
| `DELETE` | `/tasks/:id` | Bearer | Delete task |

---

## 4. Repositories, Sync, Issues & Pull Requests

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/repositories` | Bearer | List connected GitHub repositories |
| `POST` | `/repositories` | Bearer | Connect repository & enqueue `github.initial_sync` job |
| `GET` | `/repositories/:id` | Bearer | Get single repository details |
| `POST` | `/repositories/:id/sync` | Bearer | Enqueue background sync job (`202 Accepted`) |
| `GET` | `/repositories/:id/issues` | Bearer | Paginated issues with `state`, `category`, and `search` filters |
| `POST` | `/repositories/:id/issues` | Bearer | Create issue & run AI issue classifier |
| `PATCH` | `/repositories/:id/issues/:issueId` | Bearer | Close/reopen or update issue |
| `GET` | `/repositories/:id/pull-requests` | Bearer | List pull requests with CI state & review latency |

---

## 5. GitHub Webhooks (HMAC Security & Idempotency)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `POST` | `/webhooks/github` | HMAC `X-Hub-Signature-256` | Verifies signature, checks `X-GitHub-Delivery` idempotency, persists event, and enqueues worker job |
| `POST` | `/webhooks/github/simulate` | Bearer | Signs a test payload with HMAC-SHA256 and runs it through the webhook pipeline (supports `duplicate: true` to test idempotency) |
| `GET` | `/webhooks/events` | Bearer | List ingested webhook events audit log |

---

## 6. Product Intelligence: Developer Inbox, Dashboard, Analytics, Workers & AI

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/inbox` | Bearer | Ranked developer attention feed with priority factor breakdown |
| `PATCH` | `/inbox/:id` | Bearer | Mark `read`, `unread`, `snooze`, or `resolve` |
| `POST` | `/inbox/recompute` | Bearer | Recompute deterministic priority scores across workspace |
| `GET` | `/dashboard` | Bearer | Aggregated dashboard cached via Redis (`dashboard:user:{id}:v1`) |
| `POST` | `/dashboard/invalidate-cache` | Bearer | Explicitly invalidate Redis dashboard & analytics cache |
| `GET` | `/analytics/repositories/:id` | Bearer | PR cycle time, review latency, issue aging, CI reliability & 14-day series |
| `GET` | `/notifications` | Bearer | In-app notification feed |
| `PATCH` | `/notifications/:id/read` | Bearer | Mark single notification as read |
| `POST` | `/notifications/read-all` | Bearer | Mark all notifications as read |
| `GET` | `/jobs` | Bearer | List background worker `job_runs` & queue telemetry |
| `POST` | `/jobs/trigger` | Bearer | Enqueue worker job (supports `simulate_fail: true` to test 429 exponential backoff) |
| `POST` | `/jobs/:id/retry` | Bearer | Reset and retry a `dead_letter` or failed job |
| `POST` | `/ai/classify-issue/:id` | Bearer | Re-run AI classification (`security`, `bug`, `performance`, `feature`) |
