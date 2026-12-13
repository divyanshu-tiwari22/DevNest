# Backend Migration History

DevNest transitioned across three backend runtimes while maintaining strict database continuity (`backend/data/devpulse.sqlite` / PostgreSQL 17) and an unchanging REST JSON API contract with the React frontend.

## FastAPI Backend Adoption (Current)

All backend logic in `backend/` now runs on **Python 3.11 + FastAPI + SQLAlchemy 2.0 + Pydantic v2** with native AsyncIO background workers.

| Responsibility | Previous Java / Spring Boot Component | Current Python / FastAPI Component |
| --- | --- | --- |
| App Entrypoint & Server | `DevNestApplication.java` (Embedded Tomcat) | `app/main.py` (`uvicorn app.main:app` + ASGI `lifespan`) |
| Configuration & DI | `AppConfig.java` / Spring IoC | `app/core/config.py` & `app/core/container.py` |
| ORM & Schema Migration | Hibernate 6 + `LegacyDatabaseInitializer.java` | SQLAlchemy 2.0 (`app/models/models.py`) + `app/core/database.py` |
| Auth, JWT & Password Reset | Spring Security + JJWT + JavaMailSender | `PyJWT`, `bcrypt`, `app/auth/service.py`, `app/auth/email_service.py` |
| Rate Limiting & Cache | `RateLimitFilter.java` + `HybridCacheStore.java` | ASGI `RateLimitMiddleware` + `app/core/cache.py` |
| GitHub REST & Local Git | `GitHubSyncService.java` + `GitHubApiClient.java` | `app/github/sync_service.py` + `httpx` + `local_git.py` |
| Webhooks & AI Classification | `WebhookController.java` + `IssueAiClassifier.java` | `app/github/webhook_service.py` + `app/github/ai_classifier.py` |
| Worker Pool & DLQ | `BackgroundWorkerService.java` (`@Scheduled`) | `app/intelligence/worker.py` (AsyncIO task loops) |
| Interactive OpenAPI Docs | `/swagger-ui.html` (Springdoc) | FastAPI `/docs`, `/redoc`, `/openapi.json` (plus `/swagger-ui.html` redirect) |
