# System Architecture

DevNest pairs a modular **Python 3.11 FastAPI** ASGI API server with a **React 19 + TypeScript + Vite 8** single-page application.

## High-Level Topology

```
+-----------------------+        HTTP/JSON + Bearer JWT        +-----------------------------+
|  React 19 SPA (:5173) | -----------------------------------> |  FastAPI ASGI App (:8000)   |
+-----------------------+ <----------------------------------- |  uvicorn + AsyncIO Workers  |
                               X-Cache, X-RateLimit-*          +-----------------------------+
                                                                  |        |           |
                    +---------------------------------------------+        |           +----------------------+
                    v                                                      v                                  v
       +-------------------------+                            +-------------------------+        +-------------------------+
       | PostgreSQL 17 (primary) |                            |   Redis 7 Cache/Queue   |        |  GitHub REST API v3     |
       | OR SQLite devpulse.db   |                            |   OR Memory Fallback    |        |  + Local .git fallback  |
       +-------------------------+                            +-------------------------+        +-------------------------+
```

## Request Execution Flow

1. **CORSMiddleware** wraps every response (including `401`, `422`, `429`, `500`) and exposes `X-Cache` and `X-RateLimit-*` headers to the frontend SPA.
2. **RateLimitMiddleware** checks fixed-window per-IP request quotas against Redis (or in-memory buckets when Redis is offline), applying a stricter window for password-reset routes (`/auth/forgot-password`, `/auth/verify-reset-token`, `/auth/reset-password`).
3. **Authentication Dependency (`get_current_user`)** extracts Bearer HS256 JWT tokens, verifies signature & expiry with `PyJWT`, and resolves the `User` row. Missing or expired credentials return `401 Unauthorized`.
4. **Workspace RBAC Enforcement (`WorkspaceService`)** guarantees multi-tenant isolation by checking `organization_members` (`owner`, `admin`, `member`, `viewer`) before allowing repository, task, analytics, or project operations.
5. **Hybrid Cache-Aside (`DashboardService`)** serves `/dashboard` telemetry from Redis/memory for 60 seconds (`X-Cache: HIT` / `X-Cache: MISS`) and invalidates `dashboard:<user_id>:*` whenever repositories, tasks, inbox states, notifications, or webhook events change.
6. **AsyncIO Worker Pool (`BackgroundWorkerService`)** polls `devnest:jobs:v1` during FastAPI's `lifespan` cycle to process webhook payloads, repository sync jobs, reconciliation runs, and issue triage asynchronously with exponential backoff (`2^attempts` seconds) and `dead_letter` recovery.
