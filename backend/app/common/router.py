from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.container import AppContainer, get_container, get_db

router = APIRouter(tags=["System & Health"])


@router.get("/")
@router.head("/", include_in_schema=False)
def service_root(container: AppContainer = Depends(get_container)) -> dict[str, str]:
    """Root health response supporting GET and HEAD probes from hosting platforms."""
    return {
        "status": "ok",
        "service": "devnest-api",
        "database": container.db_runtime.dialect_name,
        "cache": container.cache.backend_mode(),
        "docs": "/docs",
    }


@router.get("/health")
@router.head("/health", include_in_schema=False)
def health_check(container: AppContainer = Depends(get_container)) -> dict[str, str]:
    """Liveness check reporting configured database dialect and cache backend mode."""
    return {
        "status": "ok",
        "database": container.db_runtime.dialect_name,
        "cache": container.cache.backend_mode(),
    }


@router.get("/ready")
@router.head("/ready", include_in_schema=False)
def readiness_check(
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Readiness check verifying live database query execution."""
    try:
        db.execute(text("SELECT 1"))
        return JSONResponse(
            status_code=200,
            content={
                "status": "ready",
                "database": container.db_runtime.dialect_name,
                "cache": container.cache.backend_mode(),
            },
        )
    except Exception as exc:
        return JSONResponse(
            status_code=503,
            content={
                "status": "unavailable",
                "detail": str(exc),
            },
        )


@router.get("/swagger-ui.html", include_in_schema=False)
def legacy_swagger_redirect() -> RedirectResponse:
    """Redirect legacy Swagger UI path to FastAPI interactive OpenAPI docs."""
    return RedirectResponse(url="/docs")
