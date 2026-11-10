# Changelog & Project History

All notable changes and milestones for DevNest (DevPulse) are recorded in this file.

---

## [2026-11-10] — Full Node.js (Express) Backend Migration & Dashboard Customization

### Node.js Backend Rewrite (`backend/`)
- Replaced the Go backend (`backend-go/`) with a complete modular Node.js backend built on **Express 4**, **Sequelize 6**, **PostgreSQL 17**, **ioredis**, **bcryptjs**, **jsonwebtoken**, and **zod**.
- Preserved clean separation across `config/`, `db/`, `models/`, `schemas/`, `auth/`, `cache/`, `middleware/`, `services/`, `worker/`, `controllers/`, and `routes/`, plus `src/server.js` and `src/workerRunner.js`.
- Added per-user in-flight locking in `ensureUserWorkspace` so parallel initial dashboard requests safely seed workspaces once.
- Added automated unit and `supertest` API integration tests in `backend/src/tests/devpulse.test.js` (13/13 passing against isolated SQLite + memory fallback).

### GitHub Activity & Progress UI Customization (`frontend/`)
- Rebuilt the workspace dashboard around individual developer GitHub activity compilation and progress analysis (contribution heatmap, KPI cards, AI digest, activity stream, PR/issue views, analytics charts, webhook simulator, and settings).
- Applied the dark mode `#050505` palette, foldable fixed capsule landing navbar, custom DevPulse SVG/PNG/ICO favicons, dynamic page titles, and theme-aware auth experience.

---

## [2026-10-08] — Full DevPulse Blueprint Implementation

- Expanded database schema to all 14 core relational tables with unique and composite indexes.
- Added Redis cache-aside dashboard caching (`dashboard:user:{id}:v1`, 60s TTL), fixed-window rate limiting, background worker retries with exponential backoff (`2^attempts`) and `dead_letter` queue, GitHub webhook HMAC-SHA256 verification + `delivery_id` idempotency, deterministic Developer Inbox priority scoring, repository health analytics, and React + TypeScript frontend modules.

---

## [2026-10-01] — Initial Backend & Documentation Setup
- Scaffolded the initial DevNest REST API, PostgreSQL schema, React + Vite frontend, and modular `docs/` directory.
