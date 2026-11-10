# DevNest (DevPulse) Documentation Hub

Welcome to the documentation for **DevNest** (Platform Name: *DevPulse*), an individual developer GitHub activity compilation and engineering progress analytics platform.

DevPulse uses a modular **Node.js 22 (Express + Sequelize + ioredis)** backend (`backend/`) paired with a **React 19 + TypeScript + Vite** frontend (`frontend/`).

---

## Documentation Index

1. [**Architecture & Overview**](./architecture.md)
   - High-level request flow across Express, middleware, workers, Redis, and PostgreSQL
   - Project directory tree
2. [**Setup & Installation Guide**](./setup-and-installation.md)
   - Prerequisites (Node.js, PostgreSQL, Redis, Docker Compose)
   - Environment variables (`backend/.env`)
   - Running the API server, standalone worker, and test suite
3. [**Node.js Backend Module Reference**](./backend-packages.md)
   - Reference for every module under `backend/src/` (`config`, `db`, `models`, `schemas`, `auth`, `cache`, `middleware`, `services`, `worker`, `controllers`, `routes`)
4. [**API Reference**](./api-reference.md)
   - REST API endpoints (`/health`, `/ready`, `/auth/*`, `/users/*`, `/organizations/*`, `/projects`, `/tasks`, `/repositories/*`, `/webhooks/*`, `/inbox/*`, `/dashboard/*`, `/analytics/*`, `/notifications/*`, `/jobs/*`, `/ai/*`)
5. [**Database Guide**](./database.md)
   - 14 PostgreSQL tables managed via Sequelize
   - Unique and composite indexes
6. [**Go to Node.js Migration Guide**](./migration-guide.md)
   - File-by-file mapping from the previous Go (`backend-go/`) implementation to Node.js (`backend/`)
   - Library equivalents and architectural improvements
7. [**Frontend Guide**](./frontend.md)
   - React + TypeScript + Vite structure and commands
8. [**Changelog & History**](./changelog.md)
   - Record of migrations, backend/UI updates, and milestones
