from __future__ import annotations

import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings

logger = logging.getLogger(__name__)

_GITHUB_USER_URL_RE = re.compile(
    r"^https?://(?:www\.)?github\.com/([A-Za-z0-9-]+)(?:/.*)?$", re.IGNORECASE
)


def normalize_github_username(raw: str | None) -> str:
    """Normalize a GitHub handle from `@user`, `user`, or `https://github.com/user`."""
    cleaned = (raw or "").strip()
    if not cleaned:
        return ""
    match = _GITHUB_USER_URL_RE.match(cleaned)
    if match:
        cleaned = match.group(1)
    cleaned = cleaned.lstrip("@").strip().strip("/")
    return cleaned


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

    def fetch_commit_stats(
        self, full_name: str, sha: str, token: str | None = None
    ) -> dict[str, int] | None:
        """Fetch line additions/deletions from GitHub's single-commit endpoint."""
        clean_sha = (sha or "").strip()
        if not clean_sha:
            return None
        status, data = self.get_json(
            f"{self._BASE_URL}/repos/{full_name}/commits/{clean_sha}", token
        )
        if status == 200 and isinstance(data, dict):
            stats = data.get("stats")
            if isinstance(stats, dict):
                return {
                    "additions": int(stats.get("additions") or 0),
                    "deletions": int(stats.get("deletions") or 0),
                }
        return None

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

    def fetch_user_profile_result(
        self, username: str | None, token: str | None = None
    ) -> tuple[int, dict[str, Any] | None, str]:
        cleaned = normalize_github_username(username)
        if cleaned:
            url = f"{self._BASE_URL}/users/{cleaned}"
        elif self.resolve_token(token):
            url = f"{self._BASE_URL}/user"
        else:
            return 0, None, ""

        status, data = self.get_json(url, token)
        if status == 200 and isinstance(data, dict) and data.get("login"):
            return 200, data, ""
        err_msg = (
            str(data.get("message") or "")
            if isinstance(data, dict)
            else ""
        )
        return status, None, err_msg

    def fetch_user_profile(
        self, username: str | None, token: str | None = None
    ) -> dict[str, Any] | None:
        _, profile, _ = self.fetch_user_profile_result(username, token)
        return profile

    def fetch_user_repos_result(
        self, username: str | None, token: str | None = None
    ) -> tuple[int, list[dict[str, Any]], str]:
        resolved_token = self.resolve_token(token)
        cleaned = normalize_github_username(username)
        if resolved_token and not cleaned:
            base_url = (
                f"{self._BASE_URL}/user/repos"
                "?affiliation=owner,collaborator,organization_member&per_page=100&sort=updated"
            )
        elif cleaned:
            base_url = (
                f"{self._BASE_URL}/users/{cleaned}/repos"
                "?type=all&per_page=100&sort=updated"
            )
        else:
            return 0, [], ""

        status, data = self.get_json(base_url, token)
        if status == 200 and isinstance(data, list):
            repos = [item for item in data if isinstance(item, dict)]
            if len(repos) == 100:
                p2_status, p2_data = self.get_json(f"{base_url}&page=2", token)
                if p2_status == 200 and isinstance(p2_data, list):
                    repos.extend(item for item in p2_data if isinstance(item, dict))
            return 200, repos, ""
        err_msg = (
            str(data.get("message") or "")
            if isinstance(data, dict)
            else ""
        )
        return status, [], err_msg

    def fetch_user_repos(
        self, username: str | None, token: str | None = None
    ) -> list[dict[str, Any]]:
        _, repos, _ = self.fetch_user_repos_result(username, token)
        return repos

    def fetch_user_participated_repo_names(
        self, username: str | None, token: str | None = None
    ) -> list[str]:
        """Discover public repositories a user contributed to or interacted with via public events."""
        cleaned = normalize_github_username(username)
        if not cleaned:
            return []
        status, data = self.get_json(
            f"{self._BASE_URL}/users/{cleaned}/events/public?per_page=100",
            token,
        )
        if status != 200 or not isinstance(data, list):
            return []

        allowed_events = {
            "PushEvent",
            "PullRequestEvent",
            "IssuesEvent",
            "IssueCommentEvent",
            "PullRequestReviewEvent",
            "PullRequestReviewCommentEvent",
            "ForkEvent",
            "CreateEvent",
        }
        seen: set[str] = set()
        ordered: list[str] = []
        for event in data:
            if not isinstance(event, dict):
                continue
            if event.get("type") not in allowed_events:
                continue
            repo_obj = event.get("repo")
            if not isinstance(repo_obj, dict):
                continue
            full_name = str(repo_obj.get("name") or "").strip()
            if "/" not in full_name:
                continue
            lowered = full_name.lower()
            if lowered not in seen:
                seen.add(lowered)
                ordered.append(full_name)
        return ordered
