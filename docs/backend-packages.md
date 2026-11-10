# Node.js Backend Module Reference

The Node.js backend (`backend/`) is organized into a clean, dependency-acyclic modular layout under `backend/src/` mirroring every responsibility of the application cleanly.

---

## 1. Entrypoints & App Factory

### `src/server.js`
API server entrypoint:
- Loads environment configuration via `loadConfig()`.
- Connects to PostgreSQL and synchronizes all 14 Sequelize tables via `connectDatabase()`.
- Initializes the Redis/Memory store via `initCache()`.
- Starts the background worker pool (`startWorkerPool(2)`).
- Mounts the Express application via `createApp(cfg)` and listens on port `8000` with `SIGINT`/`SIGTERM` graceful shutdown.

### `src/workerRunner.js`
Standalone worker daemon (`npm run worker`):
- Connects to PostgreSQL and Redis/Memory store.
- Starts a 4-worker pool (`startWorkerPool(4)`) and waits for termination signals.

### `src/app.js`
Express application factory (`createApp(cfg, options)`):
- Registers security headers (`helmet`), CORS (`corsMiddleware`), HTTP request logging (`morgan` outside `test`), and fixed-window rate limiting (`rateLimitMiddleware(180, 60)`).
- Mounts liveness (`GET /health`) and readiness (`GET /ready`) probes.
- Mounts `/webhooks` **before** global `express.json()` so `POST /webhooks/github` preserves the exact raw payload bytes for HMAC verification.
- Registers `/auth`, `/me`, `/users`, `/organizations`, `/projects`, `/tasks`, `/repositories`, and intelligence routes.
- Registers centralized 404 and JSON error handlers returning `{ detail: ... }`.

---

## 2. `src/config/config.js`

Exports `loadConfig()`, reading `.env` via `dotenv` and providing defaults for:
- `databaseUrl`, `redisUrl`
- `secretKey`, `jwtAlgorithm`, `accessTokenExpireMinutes`
- `githubClientId`, `githubClientSecret`, `githubToken`, `githubWebhookSecret`
- `frontendUrl`, `port`

---

## 3. `src/db/database.js`

Manages database lifecycle and workspace bootstrapping:
- `connectDatabase(databaseUrl)`: creates a pooled Sequelize instance (`postgres` by default, `sqlite` supported when `DATABASE_URL` begins with `sqlite:`), cleans up any legacy unique constraints on `users`, synchronizes all 14 models, and creates unique indexes on PostgreSQL.
- `pingDatabase()` & `closeDatabase()`: health check and shutdown helpers.
- `ensureUserWorkspace(user)`: idempotently provisions a default workspace, 2 projects, 3 repositories, 5 issues, 5 pull requests, 3 tasks, 14 days of daily metrics, 2 webhook events, 3 job runs, and 3 notifications using a per-user in-flight lock to prevent duplicate parallel seeding.

---

## 4. `src/models/models.js` & `src/models/index.js`

Defines `initModels(sequelize)` and exports the shared `models` registry:
`User`, `Organization`, `OrganizationMember`, `Project`, `Repository`, `Issue`, `PullRequest`, `Review`, `GitHubEvent`, `Task`, `InboxItem`, `Notification`, `DailyMetric`, `JobRun`.

- Explicit `snake_case` attributes and table names match PostgreSQL tables and frontend TypeScript interfaces.
- `User.prototype.toJSON` strips `password_hash` automatically.
- `BIGINT` `github_id` fields include numeric getters so JSON responses serialize numbers cleanly.

---

## 5. `src/schemas/validationSchemas.js`

Uses `zod` to validate incoming request payloads and provides:
- `userCreateSchema`, `userUpdateSchema`, `loginSchema`
- `organizationCreateSchema`, `addMemberSchema`, `projectCreateSchema`
- `taskCreateSchema`, `taskUpdateSchema`
- `repositoryConnectSchema`, `issueCreateSchema`, `issueUpdateSchema`
- `inboxUpdateSchema`, `webhookSimulateSchema`, `jobTriggerSchema`
- `validateBody(schema, body)` and `toUserResponse(user)`

---

## 6. `src/auth/security.js`

- `hashPassword(password)` / `verifyPassword(plain, hash)`: `bcryptjs` password hashing and verification.
- `createAccessToken(userId, cfg)`: signs HS256 JWT tokens via `jsonwebtoken` with string `sub` claim.
- `decodeAccessToken(tokenStr, cfg)`: verifies JWT signature/expiry and parses the numeric `userId`.

---

## 7. `src/cache/redisCache.js`

Implements `CacheStore` backed by `ioredis` with short timeouts (`connectTimeout: 200ms`, `commandTimeout: 250ms`) and seamless in-memory fallback:
- `get`, `set`, `del`, `invalidatePrefix`: cache-aside helpers tracking `hits`, `misses`, and `invalidations`.
- `allowRateLimit(clientKey, limit, windowSeconds)`: fixed-window counter per IP.
- `enqueue` / `dequeue`: FIFO queue transport for background worker job IDs.
- `backendMode()` & `stats()`: observability metrics reported by `/health`, `/ready`, `/dashboard`, and `/jobs`.

---

## 8. `src/middleware/`

- `corsMiddleware.js`: configures CORS origin reflection, credentials, GitHub webhook headers, and exposed headers (`X-RateLimit-*`, `X-Cache`).
- `rateLimitMiddleware.js`: enforces IP rate limits and injects `X-RateLimit-*` response headers.
- `authMiddleware.js`: `createAuthMiddleware(cfg)` verifies Bearer JWT tokens and attaches `req.currentUser`; `checkOrgMembership(userId, orgId)` enforces server-side organization RBAC.

---

## 9. `src/services/userService.js`

`UserService` encapsulates:
- `createUser`, `getUsers` (pagination, case-insensitive search, whitelisted sorting), `getUserById`, `updateUser`, `deleteUser`
- `registerUser`, `authenticateUser` (supports username or email), `getOrCreateDemoUser` (`@alex-dev`)

---

## 10. `src/worker/backgroundWorker.js`

Asynchronous job execution and intelligence engine:
- `enqueueJob(jobType, payloadObj)`: creates `JobRun` record and pushes ID to `devpulse:jobs:v1`.
- `startWorkerPool(concurrency)` & `stopWorkerPool()`: manages queue poll loops and 2-second retry scheduler.
- `processJobById(jobId)`: executes jobs with `2^attempts` exponential backoff and transitions jobs failing `max_attempts` (3) times into `dead_letter`.
- Supported job types: `github.initial_sync`, `github.process_event`, `notifications.create`, `metrics.refresh_repo`, `metrics.refresh_user`, `ai.classify_issue`, `github.reconcile`.
- `recomputeDeveloperInbox(userId, orgId)`: deterministic priority scoring engine (`urgency + age_weight + direct_assignment + blocking_factor + repo_weight`).
- `classifyIssueWithAI(issueId)` / `classifyIssueData(issue)`: keyword-based issue classification (`security`, `performance`, `bug`, `reliability`, `feature`).

---

## 11. `src/controllers/` & `src/routes/`

| Controller | Router | Responsibilities |
|---|---|---|
| `authController.js` | `authRoutes.js` | `/auth/register`, `/auth/login`, `/auth/demo`, `/auth/me`, `/me` |
| `usersController.js` | `userRoutes.js` | `/users` CRUD + query/param validation helpers |
| `organizationsController.js` | `organizationRoutes.js` | `/organizations`, `/organizations/:id/members`, `/projects`, `/tasks` |
| `repositoriesController.js` | `repositoryRoutes.js` | `/repositories`, `/repositories/:id/sync`, `/issues`, `/pull-requests` |
| `webhooksController.js` | `webhookRoutes.js` | `computeHMACSignature`, `verifyHMACSignature`, `/webhooks/github`, `/webhooks/github/simulate`, `/webhooks/events` |
| `intelligenceController.js` | `intelligenceRoutes.js` | `/inbox`, `/dashboard`, `/analytics/repositories/:id`, `/notifications`, `/jobs`, `/ai/classify-issue/:id` |
