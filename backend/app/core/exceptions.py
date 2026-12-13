from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ApiError(Exception):
    """Base HTTP exception returning uniform `{"detail": "..."}` JSON payloads."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class BadRequestError(ApiError):
    def __init__(self, detail: str) -> None:
        super().__init__(400, detail)


class UnauthorizedError(ApiError):
    def __init__(self, detail: str = "Could not validate credentials") -> None:
        super().__init__(401, detail)


class ForbiddenError(ApiError):
    def __init__(self, detail: str = "Forbidden") -> None:
        super().__init__(403, detail)


class NotFoundError(ApiError):
    def __init__(self, detail: str = "Not found") -> None:
        super().__init__(404, detail)


class ConflictError(ApiError):
    def __init__(self, detail: str) -> None:
        super().__init__(409, detail)


class UnprocessableEntityError(ApiError):
    def __init__(self, detail: str) -> None:
        super().__init__(422, detail)


class RateLimitError(ApiError):
    def __init__(self, detail: str) -> None:
        super().__init__(429, detail)


class ServiceUnavailableError(ApiError):
    def __init__(self, detail: str) -> None:
        super().__init__(503, detail)


def register_exception_handlers(app: FastAPI) -> None:
    """Attach global JSON exception handlers preserving DevNest API error contracts."""

    @app.exception_handler(ApiError)
    async def handle_api_error(_request: Request, exc: ApiError) -> JSONResponse:
        headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail or "Error"},
            headers=headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        # Check for malformed JSON body errors surfaced by Starlette/FastAPI body decoding
        for err in exc.errors():
            if err.get("type") == "json_invalid":
                return JSONResponse(
                    status_code=400,
                    content={"detail": "Malformed JSON request body"},
                )

        parts: list[str] = []
        for err in exc.errors():
            loc = [str(segment) for segment in err.get("loc", ()) if segment != "body"]
            field = ".".join(loc) if loc else "request"
            msg = str(err.get("msg", "Invalid value"))
            # Strip Pydantic v2 "Value error, " prefix for clean client messages
            if msg.startswith("Value error, "):
                msg = msg[len("Value error, "):]
            parts.append(f"{field}: {msg}")

        detail = "; ".join(parts) if parts else "Invalid request parameters"
        if request.url.path == "/auth/verify-reset-token":
            return JSONResponse(
                status_code=422,
                content={"valid": False, "detail": detail},
            )
        return JSONResponse(status_code=422, content={"detail": detail})

    @app.exception_handler(Exception)
    async def handle_unexpected(_request: Request, exc: Exception) -> JSONResponse:
        message = str(exc).strip() or "Internal server error"
        return JSONResponse(status_code=500, content={"detail": message})
