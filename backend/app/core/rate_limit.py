from __future__ import annotations

import json
from typing import Callable

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.cache import HybridCacheStore
from app.core.config import Settings

PASSWORD_RESET_PATHS = frozenset(
    {
        "/auth/forgot-password",
        "/auth/verify-reset-token",
        "/auth/reset-password",
    }
)


def resolve_client_ip(headers: Headers, scope: Scope) -> str:
    """Resolve originating client IP respecting X-Forwarded-For."""
    xff = headers.get("x-forwarded-for")
    if xff and xff.strip():
        first = xff.split(",", 1)[0].strip()
        if first:
            return first
    client = scope.get("client")
    if client and isinstance(client, (list, tuple)) and client[0]:
        return str(client[0])
    return "local"


class RateLimitMiddleware:
    """Pure ASGI fixed-window IP rate limiter (global + stricter password-reset bucket)."""

    def __init__(
        self,
        app: ASGIApp,
        cache_store_getter: Callable[[], HybridCacheStore],
        settings_getter: Callable[[], Settings],
    ) -> None:
        self.app = app
        self._get_cache_store = cache_store_getter
        self._get_settings = settings_getter

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = str(scope.get("method", "GET")).upper()
        if method == "OPTIONS":
            await self.app(scope, receive, send)
            return

        headers = Headers(scope=scope)
        client_ip = resolve_client_ip(headers, scope)
        settings = self._get_settings()
        cache_store = self._get_cache_store()

        global_limit = settings.rate_limit_max
        global_window = settings.rate_limit_window_seconds
        global_decision = cache_store.allow_rate_limit(client_ip, global_limit, global_window)

        header_limit = global_limit
        header_remaining = global_decision.remaining
        header_reset = global_decision.reset_seconds

        if not global_decision.allowed:
            await self._send_429(
                send,
                headers,
                global_limit,
                global_window,
                global_decision.reset_seconds,
                header_remaining,
            )
            return

        path = str(scope.get("path", ""))
        if method == "POST" and path in PASSWORD_RESET_PATHS:
            reset_limit = settings.reset_rate_limit_max
            reset_window = settings.reset_rate_limit_window_seconds
            reset_decision = cache_store.allow_rate_limit(
                f"pwreset:{client_ip}", reset_limit, reset_window
            )
            header_limit = reset_limit
            header_remaining = reset_decision.remaining
            header_reset = reset_decision.reset_seconds

            if not reset_decision.allowed:
                await self._send_429(
                    send,
                    headers,
                    reset_limit,
                    reset_window,
                    reset_decision.reset_seconds,
                    header_remaining,
                )
                return

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                resp_headers = MutableHeaders(scope=message)
                resp_headers["X-RateLimit-Limit"] = str(header_limit)
                resp_headers["X-RateLimit-Remaining"] = str(header_remaining)
                resp_headers["X-RateLimit-Reset"] = str(header_reset)
            await send(message)

        await self.app(scope, receive, send_with_headers)

    async def _send_429(
        self,
        send: Send,
        req_headers: Headers,
        limit: int,
        window_seconds: int,
        reset_seconds: int,
        remaining: int,
    ) -> None:
        detail = f"Rate limit exceeded ({limit} requests per {window_seconds}s). Retry in {reset_seconds}s."
        body = json.dumps({"detail": detail}).encode("utf-8")
        resp_headers: list[tuple[bytes, bytes]] = [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode("ascii")),
            (b"x-ratelimit-limit", str(limit).encode("ascii")),
            (b"x-ratelimit-remaining", str(remaining).encode("ascii")),
            (b"x-ratelimit-reset", str(reset_seconds).encode("ascii")),
        ]
        origin = req_headers.get("origin")
        if origin and origin.strip():
            resp_headers.extend(
                [
                    (b"access-control-allow-origin", origin.strip().encode("utf-8")),
                    (b"vary", b"Origin"),
                    (b"access-control-allow-credentials", b"true"),
                    (
                        b"access-control-expose-headers",
                        b"X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-Cache",
                    ),
                ]
            )
        await send({"type": "http.response.start", "status": 429, "headers": resp_headers})
        await send({"type": "http.response.body", "body": body})
