# Go to Node.js Migration Guide

This document outlines the migration of the DevPulse backend from Go (`backend-go/`) to Node.js (`backend/`) using Express, Sequelize, `ioredis`, `jsonwebtoken`, `bcryptjs`, and `zod`.

---

## 1. File-by-File Mapping

| Previous Go File (`backend-go/`) | Node.js Target (`backend/src/`) | Responsibility |
|---|---|---|
| `cmd/server/main.go` | `server.js` + `app.js` | Express server setup, routing, graceful shutdown |
| `cmd/worker/main.go` | `workerRunner.js` | Standalone 4-worker queue daemon |
| `internal/config/config.go` | `config/config.js` | Environment variables loader (`dotenv`) |
| `internal/db/db.go` | `db/database.js` | Sequelize PostgreSQL connection, 14-table sync, workspace seeder |
| `internal/models/user.go` | `models/models.js` + `models/index.js` | 14 Sequelize ORM definitions (`users` through `job_runs`) |
| `internal/schemas/user.go` | `schemas/validationSchemas.js` | `zod` request validation schemas & JSON response mappers |
| `internal/auth/security.go` | `auth/security.js` | `bcryptjs` password hashing and HS256 JWT helpers |
| `internal/cache/redis.go` | `cache/redisCache.js` | `ioredis` cache-aside, fixed-window rate limiter, and memory fallback |
| `internal/middleware/auth.go` | `middleware/corsMiddleware.js`, `rateLimitMiddleware.js`, `authMiddleware.js` | CORS, IP rate limiting, JWT auth, and organization RBAC check |
| `internal/services/user_service.go` | `services/userService.js` | User CRUD, registration, authentication, and demo user seeding |
| `internal/worker/worker.go` | `worker/backgroundWorker.js` | Worker pool, retry/backoff, DLQ, priority inbox scoring, AI classification |
| `internal/handlers/auth.go` | `controllers/authController.js` + `routes/authRoutes.js` | `/auth/register`, `/auth/login`, `/auth/demo`, `/auth/me`, `/me` |
| `internal/handlers/users.go` | `controllers/usersController.js` + `routes/userRoutes.js` | `/users` CRUD + pagination/query helpers |
| `internal/handlers/organizations.go` | `controllers/organizationsController.js` + `routes/organizationRoutes.js` | `/organizations`, `/organizations/:id/members`, `/projects`, `/tasks` |
| `internal/handlers/repositories.go` | `controllers/repositoriesController.js` + `routes/repositoryRoutes.js` | `/repositories`, `/sync`, `/issues`, `/pull-requests` |
| `internal/handlers/webhooks.go` | `controllers/webhooksController.js` + `routes/webhookRoutes.js` | GitHub webhook raw HMAC verification, idempotency, simulator |
| `internal/handlers/intelligence.go` | `controllers/intelligenceController.js` + `routes/intelligenceRoutes.js` | `/inbox`, `/dashboard`, `/analytics`, `/notifications`, `/jobs`, `/ai` |
| `internal/handlers/devpulse_test.go` | `tests/devpulse.test.js` | Unit tests + full Supertest API integration suite |

---

## 2. Library & Technology Equivalents

| Capability | Previous Go Library | Node.js Library |
|---|---|---|
| **Web Framework** | Gin (`github.com/gin-gonic/gin`) | Express 4 (`express`) |
| **ORM & Database Driver** | GORM + Postgres driver | Sequelize 6 (`sequelize`, `pg`, `pg-hstore`) |
| **Redis Client** | Raw TCP RESP client | `ioredis` (with automatic in-memory fallback) |
| **Request Validation** | Gin binding struct tags | `zod` |
| **Password Hashing** | `golang.org/x/crypto/bcrypt` | `bcryptjs` (compatible with `$2a$`/`$2b$` bcrypt hashes) |
| **JWT Signing & Verification** | `github.com/golang-jwt/jwt/v5` | `jsonwebtoken` (HS256, `sub` string user ID) |
| **Environment Config** | `github.com/joho/godotenv` | `dotenv` |
| **Security & Logging** | Gin defaults | `helmet`, `morgan` |
| **Testing** | Go `testing` package | `node:test`, `node:assert/strict`, `supertest`, `sqlite3` |

---

## 3. Key Architectural Notes

1. **Raw Webhook Body Capture:**
   - `/webhooks` is mounted before the global `express.json()` middleware in `src/app.js`, and `POST /webhooks/github` uses `express.raw({ type: '*/*' })` so HMAC-SHA256 verification runs on exact untouched request bytes before JSON parsing.
2. **Concurrent Seeding Protection:**
   - `ensureUserWorkspace(user)` uses a per-user in-flight Promise lock so simultaneous post-login dashboard calls do not race when creating initial workspaces and seed records.
3. **Compatible Auth Tokens & Hashes:**
   - `bcryptjs` validates existing bcrypt hashes cleanly, and JWTs use the exact same HS256 secret and string `sub` user ID format.
4. **Notification Route Compatibility:**
   - Both `PATCH /notifications/:id/read` / `POST /notifications/:id/read` and `POST /notifications/read-all` / `POST /notifications/mark-all-read` are supported to align with frontend calls.
