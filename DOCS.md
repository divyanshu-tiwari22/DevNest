# DevNest (DevPulse) — Project Documentation

> **Platform Name:** DevPulse (DevNest)
> **Purpose:** Individual developer GitHub activity compilation, webhook pipeline, and engineering progress analytics
> **Backend:** Node.js 22 (Express + Sequelize + ioredis) located in `backend/`
> **Frontend:** React 19 + TypeScript + Vite located in `frontend/`
> **Database & Cache:** PostgreSQL 17 + Redis 7 (with in-memory fallback)

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Architecture](#2-architecture)
3. [Directory Structure](#3-directory-structure)
4. [Node.js Backend — Module Reference](#4-nodejs-backend--module-reference)
5. [API Endpoints](#5-api-endpoints)
6. [Go to Node.js Migration Map](#6-go-to-nodejs-migration-map)
7. [Requirements & Installation](#7-requirements--installation)
8. [Environment Variables](#8-environment-variables)
9. [Running the Backend & Tests](#9-running-the-backend--tests)
10. [Database Schema](#10-database-schema)
11. [Frontend](#11-frontend)
12. [Changelog](#12-changelog)

---

## 1. Project Overview

DevPulse compiles an individual engineer's GitHub activity (commits, pull requests, issues, CI runs, and reviews) into a unified progress dashboard, ranked Developer Inbox, and repository health telemetry service.

Core backend capabilities on port `8000`:

- **Authentication & RBAC** — bcrypt password hashing, HS256 JWT tokens, demo workspace login (`@alex-dev`), and organization membership checks (`owner`, `admin`, `member`)
- **Workspace & Activity Sync** — automatic workspace provisioning with seeded repositories, issues, PRs, tasks, and 14-day metrics
- **GitHub Webhook Pipeline** — raw-body HMAC-SHA256 (`X-Hub-Signature-256`) verification, `X-GitHub-Delivery` idempotency, persistence, and interactive webhook simulator
- **Redis Cache-Aside & Fixed-Window Rate Limiting** — versioned dashboard keys (`dashboard:user:{id}:v1`, 60s TTL) with `X-Cache: HIT | MISS` and `X-RateLimit-*` headers, plus automatic in-memory fallback when Redis is unavailable
- **Background Worker Pool & DLQ** — async job queue (`devpulse:jobs:v1`) with exponential backoff retries (`2^attempts` seconds), `dead_letter` failure tracking, and manual retry recovery
- **Deterministic Priority Scoring & Analytics** — weighted inbox ranking (`urgency + age_weight + direct_assignment + blocking_factor + repo_weight`), PR cycle time/review latency metrics, and keyword AI issue classification

---

## 2. Architecture

```
                  +-----------------------------+
                  |   Client (React / Vite)     |
                  +--------------+--------------+
                                 | HTTP / JSON
                                 v
                  +-----------------------------+
                  |  Express App (:8000)        |
                  |  helmet, cors, rateLimiter  |
                  +--------------+--------------+
                                 |
           +---------------------+---------------------+
           |                                           |
           v                                           v
+---------------------+                     +---------------------+
|  Auth Middleware    |                     |   Public Endpoints  |
|  (Bearer JWT +      |                     |  (/health, /ready,  |
|   Org RBAC Check)   |                     |   /auth/*, /users,  |
+----------+----------+                     |   /webhooks/github) |
           |                                +----------+----------+
           v                                           |
+---------------------+                                |
| Protected Routes    |                                |
| & Controllers       |<-------------------------------+
+----------+----------+
           |
           +------------------------+------------------------+
           |                        |                        |
           v                        v                        v
+------------------+    +----------------------+    +------------------+
| Services & Core  |    | Cache & Rate Limiter |    | Background Pool  |
| (UserService,    |    | (ioredis +           |    | (Retry/Backoff   |
|  Inbox Scoring)  |    |  memory fallback)    |    |  + DLQ Worker)   |
+--------+---------+    +----------------------+    +--------+---------+
         |                                                   |
         +-------------------------+-------------------------+
                                   |
                                   v
                        +---------------------+
                        | Sequelize ORM       |
                        | (PostgreSQL 17)     |
                        +---------------------+
```

---

## 3. Directory Structure

```
DevNest/
├── backend/
│   ├── src/
│   │   ├── server.js                      # API server entrypoint (:8000)
│   │   ├── workerRunner.js                # Standalone background worker process
│   │   ├── app.js                         # Express app factory & global middleware
│   │   ├── config/
│   │   │   └── config.js                  # Environment config loader (dotenv)
│   │   ├── db/
│   │   │   └── database.js                # Sequelize lifecycle, 14-table sync, seeder
│   │   ├── models/
│   │   │   ├── index.js                   # Model registry re-exports
│   │   │   └── models.js                  # 14 Sequelize ORM definitions
│   │   ├── schemas/
│   │   │   └── validationSchemas.js       # Zod validators & response serializers
│   │   ├── auth/
│   │   │   └── security.js                # bcryptjs & HS256 JWT utilities
│   │   ├── cache/
│   │   │   └── redisCache.js              # ioredis cache-aside, rate-limit & queue
│   │   ├── middleware/
│   │   │   ├── corsMiddleware.js          # CORS & exposed observability headers
│   │   │   ├── rateLimitMiddleware.js     # Fixed-window IP rate limiter (180/60s)
│   │   │   └── authMiddleware.js          # JWT validation & checkOrgMembership RBAC
│   │   ├── services/
│   │   │   └── userService.js             # User CRUD, registration, login, demo user
│   │   ├── worker/
│   │   │   └── backgroundWorker.js        # Worker pool, backoff/DLQ, inbox & AI scoring
│   │   ├── controllers/
│   │   │   ├── authController.js          # /auth/* & /me handlers
│   │   │   ├── usersController.js         # /users/* CRUD handlers
│   │   │   ├── organizationsController.js # /organizations, /projects, /tasks handlers
│   │   │   ├── repositoriesController.js  # /repositories, issues & PR handlers
│   │   │   ├── webhooksController.js      # /webhooks/github HMAC & simulator handlers
│   │   │   └── intelligenceController.js  # /inbox, /dashboard, /analytics, /jobs, /ai
│   │   ├── routes/
│   │   │   ├── authRoutes.js
│   │   │   ├── userRoutes.js
│   │   │   ├── organizationRoutes.js
│   │   │   ├── repositoryRoutes.js
│   │   │   ├── webhookRoutes.js
│   │   │   └── intelligenceRoutes.js
│   │   └── tests/
│   │       └── devpulse.test.js           # Node test runner + Supertest integration suite
│   ├── package.json
│   ├── .env
│   └── .env.example
├── frontend/                              # React 19 + TypeScript + Vite SPA
├── docs/                                  # Modular documentation
├── docker-compose.yml                     # PostgreSQL 17 + Redis 7 services
└── DOCS.md                                # This overview document
```

---

## 4. Node.js Backend — Module Reference

### `src/config/config.js`
Loads `.env` via `dotenv` and exports `loadConfig()` returning database, Redis, JWT, GitHub webhook, frontend CORS, and server port settings.

### `src/db/database.js`
- `connectDatabase(databaseUrl)`: initializes Sequelize (`postgres` dialect in production/dev, `sqlite` supported for isolated tests), synchronizes all 14 tables, and ensures unique indexes exist.
- `ensureUserWorkspace(user)`: uses an in-flight per-user Promise lock so parallel login/sync calls safely seed an organization, 2 projects, 3 repositories, 5 issues, 5 pull requests, 3 tasks, 14 days of daily metrics, webhook events, job runs, and notifications without race conditions.

### `src/models/models.js`
Defines and registers 14 Sequelize models matching the relational schema and `snake_case` JSON fields:
`User`, `Organization`, `OrganizationMember`, `Project`, `Repository`, `Issue`, `PullRequest`, `Review`, `GitHubEvent`, `Task`, `InboxItem`, `Notification`, `DailyMetric`, `JobRun`.

### `src/cache/redisCache.js`
`CacheStore` wraps `ioredis` with short connection timeouts and seamless in-memory fallback (`redis` vs `memory-fallback`) for:
- Key/value cache (`get`, `set`, `del`, `invalidatePrefix`)
- Fixed-window rate limiter (`allowRateLimit`)
- FIFO queue transport (`enqueue`, `dequeue`)
- Telemetry counters (`stats()`)

### `src/middleware/`
- `corsMiddleware.js`: sets `Access-Control-*` headers and exposes `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `X-Cache`.
- `rateLimitMiddleware.js`: enforces 180 requests per 60 seconds per client IP (`429` on limit exceeded).
- `authMiddleware.js`: validates `Authorization: Bearer <token>` and provides `checkOrgMembership(userId, orgId)`.

### `src/worker/backgroundWorker.js`
- Runs configurable worker loops polling `devpulse:jobs:v1` plus a 2-second retry scheduler.
- Retries failed jobs with `2^attempts` seconds backoff and moves permanently failing jobs (3 attempts) to `dead_letter`.
- Implements `recomputeDeveloperInbox(userId, orgId)`, `refreshRepositoryMetrics(repoId)`, `classifyIssueWithAI(issueId)`, and handlers for all 7 job types.

---

## 5. API Endpoints

See [`docs/api-reference.md`](./docs/api-reference.md) for the full endpoint matrix across `/health`, `/ready`, `/auth/*`, `/me`, `/users/*`, `/organizations/*`, `/projects`, `/tasks`, `/repositories/*`, `/webhooks/*`, `/inbox/*`, `/dashboard/*`, `/analytics/repositories/:id`, `/notifications/*`, `/jobs/*`, and `/ai/*`.

---

## 6. Go to Node.js Migration Map

| Legacy Go File (`backend-go/`) | Node.js Target (`backend/src/`) | Responsibility |
|---|---|---|
| `cmd/server/main.go` | `server.js` + `app.js` | API server bootstrap, Express setup, routing |
| `cmd/worker/main.go` | `workerRunner.js` | Standalone background worker daemon |
| `internal/config/config.go` | `config/config.js` | Environment config loader |
| `internal/db/db.go` | `db/database.js` | Sequelize connection, auto-sync, seeding |
| `internal/models/user.go` | `models/models.js` | 14 relational table models |
| `internal/schemas/user.go` | `schemas/validationSchemas.js` | Zod DTO validation & serializers |
| `internal/auth/security.go` | `auth/security.js` | `bcryptjs` + HS256 JWT helpers |
| `internal/cache/redis.go` | `cache/redisCache.js` | `ioredis` cache, rate limiter, & fallback |
| `internal/middleware/auth.go` | `middleware/*.js` | CORS, rate limiting, JWT & RBAC middleware |
| `internal/services/user_service.go` | `services/userService.js` | User & auth business logic |
| `internal/worker/worker.go` | `worker/backgroundWorker.js` | Async worker pool, retries, priority scoring |
| `internal/handlers/*.go` | `controllers/*.js` + `routes/*.js` | Express route definitions & HTTP handlers |
| `internal/handlers/devpulse_test.go` | `tests/devpulse.test.js` | Unit + Supertest API integration tests |

---

## 7. Requirements & Installation

- **Node.js:** v20+ (v22 recommended)
- **npm:** v9+
- **PostgreSQL:** 15+ (17 configured in `docker-compose.yml`)
- **Redis:** 7+ (optional; automatic in-memory fallback if unavailable)
- **Docker & Docker Compose:** recommended for local PostgreSQL and Redis containers

```bash
# Start PostgreSQL 17 and Redis 7
docker compose up -d

# Install backend dependencies
cd backend
npm install
```

---

## 8. Environment Variables

Copy `backend/.env.example` to `backend/.env`:

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable` | PostgreSQL connection URL |
| `REDIS_URL` | `localhost:6379` | Redis host and port |
| `SECRET_KEY` | `devpulse-super-secret-jwt-key-2026` | HMAC secret for HS256 JWT signing |
| `JWT_ALGORITHM` | `HS256` | JWT signing algorithm |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440` | Token expiration window in minutes |
| `GITHUB_WEBHOOK_SECRET` | `devpulse-webhook-secret-2026` | Shared secret for `X-Hub-Signature-256` verification |
| `FRONTEND_URL` | `http://localhost:5173` | Frontend origin |
| `PORT` | `8000` | HTTP server port |

---

## 9. Running the Backend & Tests

```bash
cd backend

# Start API server in watch mode
npm run dev

# Start production API server
npm start

# Start standalone worker process (optional extra concurrency)
npm run worker

# Run full unit & Supertest integration test suite
npm test
```

Example smoke test against `http://localhost:8000`:

```bash
curl http://localhost:8000/health

curl -X POST http://localhost:8000/auth/demo
```

---

## 10. Database Schema

See [`docs/database.md`](./docs/database.md) for the complete 14-table PostgreSQL relational schema and composite/unique index breakdown.

---

## 11. Frontend

Located in `frontend/`. Built with React 19 + TypeScript + Vite.

```bash
cd frontend
npm install
npm run dev      # Dev server -> http://localhost:5173
npm run build    # TypeScript check + production build -> dist/
```

---

## 12. Changelog

See [`docs/changelog.md`](./docs/changelog.md) for detailed release notes, including the 2026-11-10 migration from Go to Node.js/Express.
