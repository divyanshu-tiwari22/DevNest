# REST API Reference

Base URL: `http://localhost:8000`
Interactive Docs: `/docs` (Swagger UI), `/redoc` (ReDoc), `/openapi.json` (OpenAPI 3.1 schema)

Every response includes fixed-window rate-limit headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset`. Errors use uniform `{"detail": "..."}` JSON payloads.

## System & Health

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | No | Liveness status, active database dialect (`PostgreSQL` / `SQLite`), cache mode |
| `GET` | `/ready` | No | Verifies live database connectivity (`SELECT 1`) |
| `GET` | `/docs`, `/redoc` | No | FastAPI Swagger UI and ReDoc documentation |

## Authentication, Password Reset & Users

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | No | Register user (`201`), verify strong password & confirmation match, bootstrap workspace |
| `POST` | `/auth/login` | No | Authenticate via JSON `{username, password}` or OAuth2 `application/x-www-form-urlencoded` |
| `POST` | `/auth/demo` | No | Provision/sign into the DevNest demo workspace |
| `POST` | `/auth/forgot-password` | No | Non-enumerating (`200`) reset email dispatch (rate-limited strictly per IP) |
| `POST` | `/auth/verify-reset-token` | No | Validates reset token format (`422`), status (`400`), or active expiry (`200`) |
| `POST` | `/auth/reset-password` | No | Atomically consumes token and resets BCrypt password hash |
| `GET` | `/auth/me`, `/me` | Bearer | Returns the authenticated `UserResponse` profile |
| `POST` | `/users` | No | Create user account (`201`) |
| `GET` | `/users` | Bearer | Paginated user listing (`?page=1&limit=20`) |
| `GET` | `/users/{user_id}` | Bearer | Fetch user by positive numeric ID (`400` if malformed) |
| `PATCH` | `/users/{user_id}` | Bearer | Self-only profile & GitHub username/PAT update (`403` for other users) |
| `DELETE` | `/users/{user_id}` | Bearer | Self-only account removal |

## Workspaces, Projects & Tasks

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/organizations` | Bearer | List organizations for current user (auto-creates workspace on first call) |
| `POST` | `/organizations` | Bearer | Create organization (`201`) owned by caller |
| `GET` | `/organizations/{org_id}/members` | Bearer | List organization members (membership required) |
| `POST` | `/organizations/{org_id}/members` | Bearer | Invite/add user by username or email (`owner` / `admin` required) |
| `GET` | `/projects` | Bearer | List projects filtered optionally by `org_id` |
| `POST` | `/projects` | Bearer | Create project inside an organization (`201`) |
| `GET` | `/tasks` | Bearer | List tasks filtered by `org_id` and `status` |
| `POST` | `/tasks` | Bearer | Create task (`201`) and recompute Priority Inbox |
| `PATCH` | `/tasks/{task_id}` | Bearer | Update task status, priority, assignee, or due timestamp |
| `DELETE` | `/tasks/{task_id}` | Bearer | Delete task and associated inbox signals |

## Repositories, GitHub Sync, Issues, Pull Requests & Webhooks

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/repositories` | Bearer | List connected repositories for workspace |
| `POST` | `/repositories` | Bearer | Connect and immediately sync (`owner/repo`, HTTPS, or SSH URL) (`201`) |
| `POST` | `/repositories/import-github` | Bearer | Fetch profile & public/accessible repos from GitHub account/PAT |
| `DELETE` | `/repositories/{repo_id}` | Bearer | Disconnect repository and delete synced records |
| `POST` | `/repositories/{repo_id}/sync` | Bearer | Re-sync commits, PRs, issues, CI runs, and daily metrics |
| `GET` | `/repositories/{repo_id}/commits` | Bearer | List recent commits (`?limit=50`) |
| `GET` | `/repositories/{repo_id}/issues` | Bearer | List paginated issues (`?state=all&page=1&limit=30`) |
| `POST` | `/repositories/{repo_id}/issues` | Bearer | Create tracked issue with automatic deterministic classification (`201`) |
| `PATCH` | `/issues/{issue_id}` | Bearer | Close/reopen issue or override category/priority |
| `GET` | `/repositories/{repo_id}/pulls` | Bearer | List pull requests (`?state=all`) |
| `POST` | `/webhooks/github` | HMAC | Verify `X-Hub-Signature-256` on exact raw bytes + enforce `X-GitHub-Delivery` idempotency (`202` accepted, `200` duplicate) |
| `POST` | `/webhooks/simulate` | Bearer | Emit an internally signed webhook delivery for pipeline testing |
| `GET` | `/webhooks/events` | Bearer | Inspect stored webhook delivery records |

## Intelligence, Dashboard, Analytics, Notifications & Workers

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/dashboard` | Bearer | Cached engineering dashboard (`X-Cache: HIT` or `MISS`), KPIs, 16x7 heatmap, streaks, activity feed |
| `POST` | `/dashboard/invalidate-cache` | Bearer | Flush current user's cached dashboard entries |
| `GET` | `/github/status` | Bearer | Live GitHub handle, PAT flag, remote `.git` origin, and profile |
| `GET` | `/analytics/repositories/{repo_id}` | Bearer | PR cycle time, review latency, issue aging, category breakdown, 14-day metrics |
| `GET` | `/inbox` | Bearer | Ranked Priority Inbox items (`?status=unread&signal_type=all`) |
| `PATCH` | `/inbox/{item_id}` | Bearer | Apply `resolve`, `snooze` (`snooze_hours`), or `reopen` |
| `GET` | `/notifications` | Bearer | Recent notifications and `unread_count` |
| `PATCH` | `/notifications/{notif_id}/read` | Bearer | Mark notification read |
| `POST` | `/notifications/read-all` | Bearer | Mark all user notifications read |
| `GET` | `/jobs` | Bearer | List background `JobRun` records |
| `POST` | `/jobs/trigger` | Bearer | Queue background job (`202`), supports `simulate_fail: true` for DLQ testing |
| `POST` | `/jobs/{job_id}/retry` | Bearer | Clear failure flag and re-queue job for immediate worker retry |
| `POST` | `/ai/classify-issue/{issue_id}` | Bearer | Classify issue deterministically and log audit `JobRun` |
