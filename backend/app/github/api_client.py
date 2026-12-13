from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class GitHubHttpResponse:
    """Lightweight HTTP response wrapper returned by live httpx or test stub fetcher."""

    status_code: int
    body: str


class GitHubApiError(Exception):
    """Raised when the GitHub REST API returns an unexpected error status."""

    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code


class GitHubApiClient:
    """HTTP client for GitHub REST API v3 with injectable mock fetcher support."""

    _BASE_URL = "https://api.github.com"

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._custom_fetcher: Callable[[str, str], GitHubHttpResponse] | None = None

    def set_http_fetcher(
        self, fetcher: Callable[[str, str], GitHubHttpResponse] | None
    ) -> None:
        """Register a custom mock fetcher `(url, token) -> GitHubHttpResponse` for tests."""
        self._custom_fetcher = fetcher

    def resolve_token(self, token_override: str | None = None) -> str:
        if token_override and token_override.strip():
            return token_override.strip()
        return (self._settings.github_token or "").strip()

    def get_json(
        self, url: str, token_override: str | None = None
    ) -> tuple[int, Any]:
        token = self.resolve_token(token_override)
        if self._custom_fetcher is not None:
            resp = self._custom_fetcher(url, token)
            status_code = resp.status_code
            raw_text = resp.body
        else:
            headers = {
                "Accept": "application/vnd.github+json",
                "User-Agent": "DevNest-FastAPI/1.0",
                "X-GitHub-Api-Version": "2022-11-28",
            }
            if token:
                headers["Authorization"] = f"Bearer {token}"
            with httpx.Client(timeout=15.0) as client:
                response = client.get(url, headers=headers)
                status_code = response.status_code
                raw_text = response.text

        parsed: Any = None
        if raw_text and raw_text.strip():
            import json

            try:
                parsed = json.loads(raw_text)
            except json.JSONDecodeError:
                parsed = {"message": raw_text[:300]}
        return status_code, parsed

    def fetch_repo(self, full_name: str, token: str | None = None) -> dict[str, Any] | None:
        status, data = self.get_json(f"{self._BASE_URL}/repos/{full_name}", token)
        if status == 200 and isinstance(data, dict):
            return data
        if status in (401, 403, 404):
            return None
        logger.warning("GitHub fetch_repo(%s) returned HTTP %s", full_name, status)
        return None

    def fetch_commits(
        self, full_name: str, per_page: int = 100, token: str | None = None
    ) -> list[dict[str, Any]]:
        status, data = self.get_json(
            f"{self._BASE_URL}/repos/{full_name}/commits?per_page={per_page}", token
        )
        if status == 200 and isinstance(data, list):
            return [item for item in data if isinstance(item, dict)]
        return []

    def fetch_pulls(
        self, full_name: str, per_page: int = 30, token: str | None = None
    ) -> list[dict[str, Any]]:
        status, data = self.get_json(
            f"{self._BASE_URL}/repos/{full_name}/pulls?state=all&per_page={per_page}",
            token,
        )
        if status == 200 and isinstance(data, list):
            return [item for item in data if isinstance(item, dict)]
        return []

    def fetch_issues(
        self, full_name: str, per_page: int = 50, token: str | None = None
    ) -> list[dict[str, Any]]:
        status, data = self.get_json(
            f"{self._BASE_URL}/repos/{full_name}/issues?state=all&per_page={per_page}",
            token,
        )
        if status == 200 and isinstance(data, list):
            return [
                item
                for item in data
                if isinstance(item, dict) and "pull_request" not in item
            ]
        return []

    def fetch_workflow_runs(
        self, full_name: str, per_page: int = 25, token: str | None = None
    ) -> list[dict[str, Any]]:
        status, data = self.get_json(
            f"{self._BASE_URL}/repos/{full_name}/actions/runs?per_page={per_page}",
            token,
        )
        if status == 200 and isinstance(data, dict):
            runs = data.get("workflow_runs")
            if isinstance(runs, list):
                return [item for item in runs if isinstance(item, dict)]
        return []

    def fetch_user_profile(
        self, username: str | None, token: str | None = None
    ) -> dict[str, Any] | None:
        cleaned = (username or "").strip()
        if cleaned:
            url = f"{self._BASE_URL}/users/{cleaned}"
        elif self.resolve_token(token):
            url = f"{self._BASE_URL}/user"
        else:
            return None

        status, data = self.get_json(url, token)
        if status == 200 and isinstance(data, dict) and data.get("login"):
            return data
        return None

    def fetch_user_repos(
        self, username: str | None, token: str | None = None
    ) -> list[dict[str, Any]]:
        resolved_token = self.resolve_token(token)
        if resolved_token and not (username or "").strip():
            url = f"{self._BASE_URL}/user/repos?per_page=50&sort=updated"
        elif (username or "").strip():
            url = f"{self._BASE_URL}/users/{username.strip()}/repos?per_page=50&sort=updated"
        else:
            return []

        status, data = self.get_json(url, token)
        if status == 200 and isinstance(data, list):
            return [item for item in data if isinstance(item, dict)]
        return []
