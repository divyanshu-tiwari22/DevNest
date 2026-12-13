# Backend Packages (`backend/app/`)

The backend follows a clean modular package structure under `backend/app/` wired through `AppContainer` (`app/core/container.py`).

## Package Breakdown

| Package | File(s) | Responsibilities |
| --- | --- | --- |
| Root | `app/main.py` | FastAPI factory (`create_app`), `lifespan` worker startup/shutdown, CORS, exception handlers, router registration |
| `app.core` | `config.py`, `container.py`, `database.py`, `cache.py`, `rate_limit.py`, `security.py`, `validation.py`, `exceptions.py` | Env config, DI container, Postgres/SQLite initialization & schema reconciler, Redis/memory cache, ASGI rate limiter, BCrypt/PyJWT/HMAC helpers, validation, error JSON handlers |
| `app.models` | `models.py` | 16 SQLAlchemy 2.0 ORM tables with composite unique/query indexes and `UTCDateTime` adapter |
| `app.schemas` | `dtos.py` | Pydantic v2 request validation and response serialization models with ISO-8601 UTC (`Z`) timestamps |
| `app.common` | `router.py` | `GET /health`, `GET /ready`, and `/swagger-ui.html` -> `/docs` redirect |
| `app.auth` | `email_service.py`, `service.py`, `router.py` | Account signup, JSON + OAuth2 form login, demo workspace, single-use SHA-256 reset tokens, email delivery (Resend/SMTP/dev fallback), user CRUD & pagination |
| `app.workspace` | `service.py`, `router.py` | Thread-safe personal workspace provisioning, organization RBAC (`owner`/`admin`/`member`/`viewer`), project creation, and task CRUD synced with inbox scoring |
| `app.github` | `repo_parser.py`, `api_client.py`, `local_git.py`, `ai_classifier.py`, `sync_service.py`, `webhook_service.py`, `router.py` | Parallel GitHub REST sync (`ThreadPoolExecutor`), local `.git` history fallback, deterministic AI issue classifier, raw-byte HMAC webhook validation & delivery idempotency |
| `app.intelligence` | `inbox_scoring.py`, `inbox_actions.py`, `dashboard_service.py`, `analytics_service.py`, `worker.py`, `router.py` | Deterministic Priority Inbox scoring, notification state management, cached `/dashboard` & 16-week contribution heatmap, repo analytics charts, AsyncIO worker & DLQ retry |
