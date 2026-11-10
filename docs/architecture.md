# Architecture & System Overview

> **Platform Name:** DevPulse (DevNest)
> **Backend:** Node.js 22 (Express 4 + Sequelize 6 + ioredis 5)
> **Frontend:** React 19 + TypeScript + Vite
> **Database:** PostgreSQL 17
> **Cache / Queue:** Redis 7 (with automatic in-memory fallback)

---

## High-Level Architecture

The backend follows a layered, dependency-acyclic CommonJS architecture in `backend/src/`:

```
                  +-----------------------------+
                  |  Client (React / Vite SPA)  |
                  +--------------+--------------+
                                 | HTTP / JSON
                                 v
                  +-----------------------------+
                  |   Express App (:8000)       |
                  |  helmet + cors + rateLimit  |
                  +--------------+--------------+
                                 |
           +---------------------+---------------------+
           |                                           |
           v                                           v
+---------------------+                     +---------------------+
|  Auth Middleware    |                     |   Public Routes     |
|  (JWT + Org RBAC)   |                     |  (/health, /ready,  |
+----------+----------+                     |   /auth/*, /users,  |
           |                                |   /webhooks/github) |
           v                                +----------+----------+
+---------------------+                                |
| Protected Routers   |<-------------------------------+
| & Controllers       |
+----------+----------+
           |
           +------------------------+------------------------+
           |                        |                        |
           v                        v                        v
+------------------+    +----------------------+    +------------------+
| Service Layer    |    | Cache & Rate Limiter |    | Background Pool  |
| (UserService,    |    | (ioredis CacheStore  |    | (Retry/Backoff   |
|  Zod Schemas)    |    |  + memory fallback)  |    |  + DLQ Worker)   |
+--------+---------+    +----------------------+    +--------+---------+
         |                                                   |
         +-------------------------+-------------------------+
                                   |
                                   v
                        +---------------------+
                        |  Sequelize ORM      |
                        |  (PostgreSQL 17)    |
                        +---------------------+
```

---

## Directory Structure

```
DevNest/
├── backend/                               # Active Node.js + Express Backend
│   ├── src/
│   │   ├── server.js                      # HTTP server startup & graceful shutdown
│   │   ├── workerRunner.js                # Standalone background worker process
│   │   ├── app.js                         # Express app factory & middleware chain
│   │   ├── config/
│   │   │   └── config.js                  # Environment & settings loader
│   │   ├── db/
│   │   │   └── database.js                # Sequelize lifecycle, table sync, seeder
│   │   ├── models/
│   │   │   ├── index.js                   # Model registry exports
│   │   │   └── models.js                  # All 14 Sequelize relational models
│   │   ├── schemas/
│   │   │   └── validationSchemas.js       # Zod request validators & serializers
│   │   ├── auth/
│   │   │   └── security.js                # bcryptjs hashing & HS256 JWT helpers
│   │   ├── cache/
│   │   │   └── redisCache.js              # ioredis cache-aside, rate limit, queue
│   │   ├── middleware/
│   │   │   ├── corsMiddleware.js          # CORS & observability header exposure
│   │   │   ├── rateLimitMiddleware.js     # Fixed-window IP rate limiter
│   │   │   └── authMiddleware.js          # Bearer JWT verification & org RBAC
│   │   ├── services/
│   │   │   └── userService.js             # User CRUD, registration, login, demo
│   │   ├── worker/
│   │   │   └── backgroundWorker.js        # Worker pool, retries, DLQ, inbox scoring
│   │   ├── controllers/
│   │   │   ├── authController.js
│   │   │   ├── usersController.js
│   │   │   ├── organizationsController.js
│   │   │   ├── repositoriesController.js
│   │   │   ├── webhooksController.js
│   │   │   └── intelligenceController.js
│   │   ├── routes/
│   │   │   ├── authRoutes.js
│   │   │   ├── userRoutes.js
│   │   │   ├── organizationRoutes.js
│   │   │   ├── repositoryRoutes.js
│   │   │   ├── webhookRoutes.js
│   │   │   └── intelligenceRoutes.js
│   │   └── tests/
│   │       └── devpulse.test.js           # Node test runner & Supertest suite
│   ├── package.json
│   ├── .env.example
│   └── .env
│
├── frontend/                              # React 19 + TypeScript + Vite SPA
│   ├── src/
│   │   ├── api/devpulse.ts                # Typed API client & DTO interfaces
│   │   ├── hooks/useDevPulse.ts           # Server status hook & fallback dataset
│   │   ├── components/                    # LandingPage, AuthPage, WorkspaceApp, Charts
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   └── vite.config.ts
│
├── docs/                                  # Modular Documentation
├── docker-compose.yml                     # PostgreSQL 17 + Redis 7 services
└── DOCS.md
```
