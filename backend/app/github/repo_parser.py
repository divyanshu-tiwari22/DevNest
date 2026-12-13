from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

from app.core.exceptions import BadRequestError

_GITHUB_HTTPS_PREFIX = re.compile(r"^https?://(?:www\.)?github\.com/", re.IGNORECASE)
_GITHUB_SSH_PREFIX = re.compile(r"^git@github\.com:", re.IGNORECASE)
_OWNER_REPO_PATTERN = re.compile(r"^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$")


@dataclass(frozen=True)
class ParsedRepo:
    """Normalized owner, repo name, full_name, and HTML URL parsed from user input."""

    owner: str
    name: str
    full_name: str
    html_url: str


def parse_repo_input(raw: str | None) -> ParsedRepo:
    """Parse `owner/repo`, HTTPS URLs, or SSH URLs into canonical GitHub repo metadata."""
    cleaned = (raw or "").strip()
    if not cleaned:
        raise BadRequestError("Repository name must be formatted as owner/repo")

    cleaned = _GITHUB_HTTPS_PREFIX.sub("", cleaned)
    cleaned = _GITHUB_SSH_PREFIX.sub("", cleaned)
    if cleaned.endswith(".git"):
        cleaned = cleaned[:-4]
    cleaned = cleaned.strip("/")

    if not _OWNER_REPO_PATTERN.match(cleaned):
        raise BadRequestError("Repository name must be formatted as owner/repo")

    owner, name = cleaned.split("/", 1)
    if not owner or not name:
        raise BadRequestError("Repository name must be formatted as owner/repo")

    return ParsedRepo(
        owner=owner,
        name=name,
        full_name=f"{owner}/{name}",
        html_url=f"https://github.com/{owner}/{name}",
    )


def deterministic_fallback_id(key: str | None) -> int:
    """Compute a stable positive integer fallback ID from a string key when remote IDs are absent."""
    digest = hashlib.sha256((key or "fallback").encode("utf-8")).digest()
    val = int.from_bytes(digest[:8], "big") & 0x000FFFFFFFFFFFFF
    return val if val > 0 else 1
