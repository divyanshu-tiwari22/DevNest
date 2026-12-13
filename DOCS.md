# DevNest Engineering Documentation

DevNest is a full-stack GitHub Activity and Engineering Intelligence platform backed by **Python 3.11 + FastAPI + SQLAlchemy 2.0 + Pydantic v2** (`backend/app/`) and a **React 19 + TypeScript + Vite 8** SPA (`frontend/`).

## 1. Architecture Summary

```
React 19 SPA (:5173)
   | HTTP JSON + Bearer JWT + X-Cache / X-RateLimit-*
   v
FastAPI ASGI Server (:8000, uvicorn)
   |-- Middleware: CORSMiddleware -> RateLimitMiddleware (global + strict pwreset bucket)
   |-- Exception Handlers: ApiError + RequestValidationError -> uniform {"detail": "..."}
   |-- Routers: common, auth, workspace, github, intelligence
   |-- Services: UserService, WorkspaceService, GitHubSyncService, WebhookService,
   |             DashboardService, AnalyticsService, InboxScoringService,
   |             BackgroundWorkerService (AsyncIO worker & retry loops)
   |
   +---> PostgreSQL 17 (primary) OR SQLite fallback (./data/devpulse.sqlite)
   +---> Redis 7 (HybridCacheStore) OR thread-safe in-memory fallback
   +---> GitHub REST API v3 (httpx) + Local .git inspection
   +---> Resend HTTP API / SMTP / Dev log (password reset email delivery)
```

## 2. Backend Module Structure (`backend/app/`)

```
backend/
|-- requirements.txt
|-- pyproject.toml
|-- Dockerfile
|-- app/
|   |-- main.py                  # FastAPI create_app(), lifespan worker hooks, middleware
|   |-- core/
|   |   |-- config.py            # Environment settings & .env loader
|   |   |-- container.py         # AppContainer DI container + get_db + get_current_user
|   |   |-- database.py          # Postgres/SQLite engine builder, UTCDateTime, schema reconciler
|   |   |-- cache.py             # HybridCacheStore (Redis + in-memory cache, queue, rate-limit)
|   |   |-- rate_limit.py        # Pure ASGI fixed-window IP rate limiter
|   |   |-- security.py          # BCrypt cost-10, PyJWT HS256, HMAC-SHA256, reset tokens
|   |   |-- validation.py        # Strict email, username, GitHub handle, password, positive ID
|   |   |-- exceptions.py        # Structured HTTP ApiError classes & FastAPI handlers
|   |-- models/models.py         # 16 SQLAlchemy 2.0 ORM tables
|   |-- schemas/dtos.py          # Pydantic v2 request/response schemas & UTC serialization
|   |-- common/router.py         # /health, /ready, /swagger-ui.html redirect
|   |-- auth/
|   |   |-- email_service.py     # Resend / SMTP / dev fallback password reset emails
|   |   |-- service.py           # Registration, JSON+form login, demo login, reset tokens, user CRUD
|   |   |-- router.py            # /auth/*, /me, /users/*
|   |-- workspace/
|   |   |-- service.py           # WorkspaceService (RBAC, orgs, members, projects) & TaskService
|   |   |-- router.py            # /organizations/*, /projects, /tasks/*
|   |-- github/
|   |   |-- repo_parser.py       # Parse owner/repo, HTTPS, SSH URLs + deterministic fallback ID
|   |   |-- api_client.py        # httpx GitHub REST API client + mock hook
|   |   |-- local_git.py         # Local .git origin, language, and git log commit reader
|   |   |-- ai_classifier.py     # Deterministic issue categorization, priority, summary
|   |   |-- sync_service.py      # Concurrent repo sync, import-github, daily metrics, CRUD
|   |   |-- webhook_service.py   # Raw-byte HMAC-SHA256 webhook verification & delivery idempotency
|   |   |-- router.py            # /repositories/*, /issues/*, /webhooks/*
|   |-- intelligence/
|   |   |-- inbox_scoring.py     # Deterministic priority scoring (PRs, CI failures, issues, tasks)
|   |   |-- inbox_actions.py     # Inbox snooze/resolve/reopen & notifications read management
|   |   |-- dashboard_service.py # 60s cached /dashboard telemetry, 16x7 heatmap, streaks, activity
|   |   |-- analytics_service.py # PR cycle time, review latency, issue age, 14-day metrics series
|   |   |-- worker.py            # AsyncIO worker pool + exponential backoff + dead-letter recovery
|   |   |-- router.py            # /dashboard*, /github/status, /analytics/*, /inbox*, /notifications*, /jobs*, /ai/*
|-- tests/
    |-- test_unit.py
    |-- test_legacy_schema_reconciliation.py
    |-- test_integration.py
```

## 3. Environment Variables (`backend/.env.example`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8000` | HTTP server port for `uvicorn` |
| `DATABASE_URL` | `postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable` | PostgreSQL DSN (supports `sqlite:///...`) |
| `ALLOW_SQLITE_FALLBACK` | `true` | Enables automatic fallback to SQLite when Postgres is offline |
| `SQLITE_FALLBACK_PATH` | `./data/devpulse.sqlite` | Local SQLite database path |
| `REDIS_URL` / `REDIS_HOST` / `REDIS_PORT` | `localhost:6379` | Redis cache, rate-limit, and job queue host |
| `SECRET_KEY` | `devnest-super-secret-jwt-key-2026` | HMAC signing key for JWT access tokens |
| `JWT_ALGORITHM` | `HS256` | JWT signing algorithm |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440` | JWT expiration window (minutes) |
| `PASSWORD_RESET_EXPIRE_MINUTES` | `15` | Single-use password reset token lifetime |
| `GITHUB_TOKEN` | `""` | Default GitHub personal access token |
| `GITHUB_WEBHOOK_SECRET` | `devnest-webhook-secret-2026` | Secret for `X-Hub-Signature-256` HMAC validation |
| `FRONTEND_URL` | `http://localhost:5173` | Frontend origin used in reset links & CORS |
| `RESEND_API_KEY` | `""` | Optional Resend API key for reset emails |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | `localhost`, `587` | Optional SMTP transport for reset emails |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_SECONDS` | `180` / `60` | Global fixed-window IP rate limit |
| `RESET_RATE_LIMIT_MAX` / `RESET_RATE_LIMIT_WINDOW_SECONDS` | `15` / `900` | Dedicated stricter rate limit on reset endpoints |
| `WORKER_ENABLED` / `WORKER_CONCURRENCY` | `true` / `2` | AsyncIO worker pool toggle & batch concurrency |

## 4. Database Tables (16 SQLAlchemy Models)

1. `users`
2. `password_reset_tokens`
3. `organizations`
4. `organization_members`
5. `projects`
6. `repositories`
7. `commits`
8. `issues`
9. `pull_requests`
10. `reviews`
11. `github_events`
12. `tasks`
13. `inbox_items`
14. `notifications`
15. `daily_metrics`
16. `job_runs`

Legacy databases created by previous Node/Sequelize, Go/GORM, or Spring/Hibernate revisions are automatically reconciled on startup (column renames like `git_hub_username` -> `github_username`, missing columns added, SQLite UTC string normalization, and unique composite indexes ensured).

## 5. Local Development & Testing

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Run tests:

```bash
cd backend
./.venv/bin/pytest -v
```

Interactive OpenAPI documentation:
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`
- OpenAPI JSON: `http://localhost:8000/openapi.json`
