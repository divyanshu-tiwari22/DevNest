# DevNest — GitHub Activity & Engineering Intelligence Platform

DevNest is a full-stack engineering intelligence workspace that ingests live GitHub repository activity, pull requests, commit velocity, CI/CD workflow health, HMAC-verified webhooks, and prioritized attention signals into a real-time dashboard.

## Core Architecture

- **Backend**: **Python 3.11 + FastAPI + SQLAlchemy 2.0 + Pydantic v2** (`backend/app/`)
  - Modular domain architecture: `core`, `models`, `schemas`, `auth`, `workspace`, `github`, `intelligence`, `common`
  - Automatic PostgreSQL 17 primary persistence with resilient SQLite fallback (`backend/data/devpulse.sqlite`) and automatic legacy schema reconciliation
  - Redis 7 hybrid cache-aside layer (`HybridCacheStore`) with transparent in-memory fallback, prefix invalidation on mutations, and fixed-window IP rate limiting
  - Live GitHub REST API v3 ingestion + local `.git` repository inspection (`GitHubSyncService`, `LocalGitService`)
  - Constant-time HMAC-SHA256 webhook pipeline (`POST /webhooks/github`) with `X-GitHub-Delivery` idempotency
  - AsyncIO background worker pool with exponential backoff retries (`2^attempts` seconds) and dead-letter recovery (`POST /jobs/{id}/retry`)
  - Interactive API documentation built into FastAPI at `/docs` (Swagger UI), `/redoc`, and `/openapi.json`
- **Frontend**: **React 19 + TypeScript + Vite 8** (`frontend/`)
  - GitHub-themed developer dashboard (Dark/Light mode toggle without changing dark mode aesthetics)
  - Full account authentication, strong password & confirmation checks, show/hide eye toggles, and email-based Forgot / Reset Password flow
  - Multi-workspace views: Engineering Overview & Heatmap, Pull Requests, Issues & AI Triage, Analytics Charts, Priority Signals & Worker Console, Repositories, Webhooks, and Workspace Settings

## Quick Start

### Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

When local PostgreSQL/Redis are not running, DevNest automatically persists to `backend/data/devpulse.sqlite` and enables thread-safe in-memory cache/queue storage (`ALLOW_SQLITE_FALLBACK=true`).

### Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. API requests target `http://localhost:8000` (configurable via `VITE_API_URL`), and interactive FastAPI docs are available at `http://localhost:8000/docs`.

### Full Stack with Docker Compose

```bash
docker compose up --build
```

Services launched: PostgreSQL 17, Redis 7, FastAPI backend (`:8000`), and Nginx + Vite frontend build (`:5173`).

## Running Tests

```bash
cd backend
./.venv/bin/pytest -v
```

```bash
cd frontend
npm run lint
npm run build
```

## Documentation Index

- Single-file full guide: [DOCS.md](file:///home/divyanshu-tiwari/Desktop/DevNest/DOCS.md)
- Modular documentation hub: [docs/README.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/README.md)
- Architecture overview: [docs/architecture.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/architecture.md)
- Backend package layout: [docs/backend-packages.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/backend-packages.md)
- REST API reference: [docs/api-reference.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/api-reference.md)
- Database & schema notes: [docs/database.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/database.md)
- Setup & installation: [docs/setup-and-installation.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/setup-and-installation.md)
- Frontend architecture: [docs/frontend.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/frontend.md)
- Migration history: [docs/migration-guide.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/migration-guide.md)
- Changelog: [docs/changelog.md](file:///home/divyanshu-tiwari/Desktop/DevNest/docs/changelog.md)
