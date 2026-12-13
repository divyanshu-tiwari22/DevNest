from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from dotenv import load_dotenv


def load_env_files() -> None:
    """Load backend/.env or .env into process env without overriding explicit env vars."""
    candidates = [
        Path(".env"),
        Path("backend/.env"),
        Path(__file__).resolve().parents[2] / ".env",
    ]
    for candidate in candidates:
        if candidate.is_file():
            load_dotenv(dotenv_path=candidate, override=False)
            break


def _env_str(key: str, default: str = "") -> str:
    val = os.getenv(key)
    return val if val is not None else default


def _env_int(key: str, default: int) -> int:
    raw = os.getenv(key)
    if raw is None or not raw.strip():
        return default
    try:
        parsed = int(raw.strip())
        return parsed if parsed > 0 else default
    except ValueError:
        return default


def _env_bool(key: str, default: bool) -> bool:
    raw = os.getenv(key)
    if raw is None or not raw.strip():
        return default
    lowered = raw.strip().lower()
    if lowered in {"1", "true", "yes", "on"}:
        return True
    if lowered in {"0", "false", "no", "off"}:
        return False
    return default


@dataclass
class Settings:
    """Application settings loaded from environment variables and .env files."""

    database_url: str = "postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable"
    allow_sqlite_fallback: bool = True
    sqlite_fallback_path: str = "./data/devpulse.sqlite"
    redis_url: str = "localhost:6379"
    redis_host: str = "localhost"
    redis_port: int = 6379
    secret_key: str = "devnest-super-secret-jwt-key-2026"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440
    password_reset_expire_minutes: int = 15
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_pass: str = ""
    smtp_from: str = "no-reply@devnest.local"
    resend_api_key: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    github_token: str = ""
    github_webhook_secret: str = "devnest-webhook-secret-2026"
    frontend_url: str = "http://localhost:5173"
    rate_limit_max: int = 180
    rate_limit_window_seconds: int = 60
    reset_rate_limit_max: int = 15
    reset_rate_limit_window_seconds: int = 900
    worker_enabled: bool = True
    worker_concurrency: int = 2
    port: int = 8000

    @classmethod
    def from_env(cls) -> "Settings":
        load_env_files()
        redis_host = _env_str("REDIS_HOST", "localhost")
        redis_port = _env_int("REDIS_PORT", 6379)
        raw_redis_url = _env_str("REDIS_URL", "").strip()
        if not raw_redis_url:
            raw_redis_url = f"{redis_host}:{redis_port}"

        return cls(
            database_url=_env_str(
                "DATABASE_URL",
                "postgres://devpulse:devpulse@localhost:5432/devpulse?sslmode=disable",
            ),
            allow_sqlite_fallback=_env_bool("ALLOW_SQLITE_FALLBACK", True),
            sqlite_fallback_path=_env_str("SQLITE_FALLBACK_PATH", "./data/devpulse.sqlite"),
            redis_url=raw_redis_url,
            redis_host=redis_host,
            redis_port=redis_port,
            secret_key=_env_str("SECRET_KEY", "devnest-super-secret-jwt-key-2026"),
            jwt_algorithm=_env_str("JWT_ALGORITHM", "HS256"),
            access_token_expire_minutes=_env_int("ACCESS_TOKEN_EXPIRE_MINUTES", 1440),
            password_reset_expire_minutes=_env_int("PASSWORD_RESET_EXPIRE_MINUTES", 15),
            smtp_host=_env_str("SMTP_HOST", ""),
            smtp_port=_env_int("SMTP_PORT", 587),
            smtp_user=_env_str("SMTP_USER", ""),
            smtp_pass=_env_str("SMTP_PASS", ""),
            smtp_from=_env_str("SMTP_FROM", "no-reply@devnest.local"),
            resend_api_key=_env_str("RESEND_API_KEY", ""),
            github_client_id=_env_str("GITHUB_CLIENT_ID", ""),
            github_client_secret=_env_str("GITHUB_CLIENT_SECRET", ""),
            github_token=_env_str("GITHUB_TOKEN", ""),
            github_webhook_secret=_env_str("GITHUB_WEBHOOK_SECRET", "devnest-webhook-secret-2026"),
            frontend_url=_env_str("FRONTEND_URL", "http://localhost:5173"),
            rate_limit_max=_env_int("RATE_LIMIT_MAX", 180),
            rate_limit_window_seconds=_env_int("RATE_LIMIT_WINDOW_SECONDS", 60),
            reset_rate_limit_max=_env_int("RESET_RATE_LIMIT_MAX", 15),
            reset_rate_limit_window_seconds=_env_int("RESET_RATE_LIMIT_WINDOW_SECONDS", 900),
            worker_enabled=_env_bool("WORKER_ENABLED", True),
            worker_concurrency=max(1, _env_int("WORKER_CONCURRENCY", 2)),
            port=_env_int("PORT", 8000),
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached runtime settings instance."""
    return Settings.from_env()
