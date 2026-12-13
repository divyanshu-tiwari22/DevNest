# Setup & Installation

## Prerequisites

- **Python 3.11+** (tested on Python 3.11.15)
- **Node.js 20+** and **npm**
- Optional: **PostgreSQL 17**, **Redis 7**, **Docker + Docker Compose**

## 1. Backend Setup (FastAPI)

```bash
cd backend
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Without local PostgreSQL or Redis running, `ALLOW_SQLITE_FALLBACK=true` automatically activates local SQLite persistence (`backend/data/devpulse.sqlite`) and `HybridCacheStore` memory-fallback mode.

Verify backend health & API docs:
- Health: `http://localhost:8000/health`
- Readiness: `http://localhost:8000/ready`
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

## 2. Frontend Setup (React 19 + Vite)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Visit `http://localhost:5173`. `VITE_API_URL` defaults to `http://localhost:8000`.

## 3. Running Automated Tests & Checks

Backend test suite (unit, legacy schema reconciliation, full FastAPI integration tests):

```bash
cd backend
./.venv/bin/pytest -v
```

Frontend lint & TypeScript production build:

```bash
cd frontend
npm run lint
npm run build
```

## 4. Docker Compose Production Stack

```bash
docker compose up --build
```

Launches PostgreSQL 17 (`:5432`), Redis 7 (`:6379`), FastAPI API (`:8000`), and Nginx-served frontend (`:5173`).
