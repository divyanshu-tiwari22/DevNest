from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.auth.router import router as auth_router
from app.common.router import router as common_router
from app.core.config import Settings, get_settings
from app.core.container import AppContainer
from app.core.exceptions import register_exception_handlers
from app.core.rate_limit import RateLimitMiddleware
from app.github.router import router as github_router
from app.intelligence.router import router as intelligence_router
from app.workspace.router import router as workspace_router

logger = logging.getLogger("devnest")


def _parse_allowed_origins(raw_frontend_url: str | None) -> list[str]:
    """Parse comma-separated FRONTEND_URL values into clean CORS origin strings."""
    origins: list[str] = []
    seen: set[str] = set()
    for entry in (raw_frontend_url or "").split(","):
        cleaned = entry.strip(" \t\r\n\"'").rstrip("/")
        if not cleaned:
            continue
        if cleaned == "*":
            if "*" not in seen:
                seen.add("*")
                origins.append("*")
            continue
        candidate = cleaned if "://" in cleaned else f"https://{cleaned}"
        parsed = urlsplit(candidate)
        normalized = (
            f"{parsed.scheme.lower()}://{parsed.netloc}"
            if parsed.scheme and parsed.netloc
            else cleaned
        )
        if normalized and normalized not in seen:
            seen.add(normalized)
            origins.append(normalized)
    return origins


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build and wire the DevNest FastAPI application, middleware, and workers."""
    resolved_settings = settings or get_settings()
    container = AppContainer(settings=resolved_settings)

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        app_container: AppContainer = app_instance.state.container
        logger.info(
            "DevNest FastAPI starting (database=%s, cache=%s, cors_origins=%s)",
            app_container.db_runtime.dialect_name,
            app_container.cache.backend_mode(),
            _parse_allowed_origins(app_container.settings.frontend_url),
        )
        await app_container.worker_service.start()
        try:
            yield
        finally:
            await app_container.worker_service.stop()
            app_container.close()
            logger.info("DevNest FastAPI shutdown complete")

    app = FastAPI(
        title="DevNest Engineering Intelligence API",
        version="2.0.0",
        description=(
            "FastAPI backend for DevNest: GitHub REST & local Git sync, HMAC-SHA256 "
            "webhook ingestion, deterministic Priority Inbox scoring, analytics, and AsyncIO workers."
        ),
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )
    app.state.container = container

    register_exception_handlers(app)

    app.add_middleware(
        RateLimitMiddleware,
        cache_store_getter=lambda: container.cache,
        settings_getter=lambda: container.settings,
    )

    explicit_origins = _parse_allowed_origins(resolved_settings.frontend_url)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=explicit_origins,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=[
            "X-RateLimit-Limit",
            "X-RateLimit-Remaining",
            "X-RateLimit-Reset",
            "X-Cache",
        ],
    )

    app.include_router(common_router)
    app.include_router(auth_router)
    app.include_router(workspace_router)
    app.include_router(github_router)
    app.include_router(intelligence_router)

    return app


if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(line_buffering=True)
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(line_buffering=True)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

app = create_app()

if __name__ == "__main__":
    cfg = get_settings()
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=cfg.port,
        reload=False,
    )
