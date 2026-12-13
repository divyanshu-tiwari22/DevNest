# Changelog

## v2.0.0 — Python FastAPI Backend & Frontend Alignment

- Replaced the entire Java / Spring Boot backend under `backend/` with **Python 3.11 + FastAPI + SQLAlchemy 2.0 + Pydantic v2** (`backend/app/`).
- Preserved full REST API parity across all 41 OpenAPI endpoints, Bearer JWT authentication, dual-mode JSON/OAuth2 form login, non-enumerating password reset lifecycle, HMAC-SHA256 raw-byte webhook verification, deterministic Priority Inbox scoring, 16x7 contribution heatmaps, analytics series, and AsyncIO background workers with exponential backoff & dead-letter recovery.
- Preserved database continuity with automatic PostgreSQL 17 primary connection, SQLite fallback (`backend/data/devpulse.sqlite`), column rename reconciliation, additive missing-column migration, and UTC timestamp normalization.
- Added comprehensive `pytest` unit, legacy schema reconciliation, and full API integration test suites in `backend/tests/`.
- Updated `frontend/src/components/LandingPage.tsx`, `frontend/src/api/devnest.ts`, `frontend/src/components/WorkspaceApp.tsx`, `frontend/src/components/ErrorBoundary.tsx`, `frontend/src/main.tsx`, `Dockerfile`, and all project documentation to match the Python FastAPI architecture.
