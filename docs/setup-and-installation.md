# Setup and Installation Guide

This guide covers prerequisites, environment variables, and running the DevPulse Node.js backend (`backend/`), PostgreSQL 17, and Redis 7.

---

## 1. System Requirements

| Requirement | Minimum Version | Notes |
|---|---|---|
| **Node.js** | 20+ (22 recommended) | JavaScript runtime & built-in test runner |
| **npm** | 9+ | Package manager |
| **PostgreSQL** | 15+ (17 recommended) | Primary relational database |
| **Redis** | 7+ (optional) | Cache-aside, rate limit, queue (falls back to memory automatically) |
| **Docker & Docker Compose** | Latest | Recommended for local PostgreSQL + Redis |

---

## 2. Database & Redis Setup

### Option A: Docker Compose (Recommended)

Start PostgreSQL 17 and Redis 7 from the project root using `docker-compose.yml`:

```bash
docker compose up -d
docker compose ps
```

### Option B: Native PostgreSQL Setup

```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
sudo systemctl start postgresql

sudo -u postgres psql <<EOF
CREATE USER devpulse WITH PASSWORD 'devpulse';
CREATE DATABASE devpulse OWNER devpulse;
GRANT ALL PRIVILEGES ON DATABASE devpulse TO devpulse;
EOF
```

---

## 3. Environment Configuration

1. Navigate to `backend/` and create `.env` from `.env.example`:

   ```bash
   cd backend
   cp .env.example .env
   ```

2. Review or customize `backend/.env`:

   ```env
   DATABASE_URL=postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable
   REDIS_URL=localhost:6379
   SECRET_KEY=devpulse-super-secret-jwt-key-2026
   JWT_ALGORITHM=HS256
   ACCESS_TOKEN_EXPIRE_MINUTES=1440
   GITHUB_CLIENT_ID=
   GITHUB_CLIENT_SECRET=
   GITHUB_TOKEN=
   GITHUB_WEBHOOK_SECRET=devpulse-webhook-secret-2026
   FRONTEND_URL=http://localhost:5173
   PORT=8000
   ```

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | `postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable` | PostgreSQL connection URL |
| `REDIS_URL` | No | `localhost:6379` | Redis address; falls back to in-memory if unreachable |
| `SECRET_KEY` | **Yes** | `devpulse-super-secret-jwt-key-2026` | HMAC key for JWT tokens |
| `JWT_ALGORITHM` | No | `HS256` | JWT signing algorithm |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | `1440` | Token lifetime in minutes |
| `GITHUB_WEBHOOK_SECRET` | No | `devpulse-webhook-secret-2026` | Secret for verifying `X-Hub-Signature-256` |
| `FRONTEND_URL` | No | `http://localhost:5173` | Frontend dev origin |
| `PORT` | No | `8000` | API listening port |

---

## 4. Installing & Running the Backend

```bash
cd backend

# Install npm packages
npm install

# Run API server with auto-reload
npm run dev

# Or run in standard production mode
npm start
```

The server connects to PostgreSQL, synchronizes all 14 tables automatically, starts an in-process worker pool (2 workers), and listens on **http://localhost:8000**.

### Optional: Standalone Worker Process

To run a dedicated 4-worker pool in a separate process:

```bash
cd backend
npm run worker
```

### Running the Automated Test Suite

The backend includes a self-contained test suite using Node's native test runner (`node --test`), `supertest`, and an isolated in-memory SQLite + memory-fallback store:

```bash
cd backend
npm test
```
