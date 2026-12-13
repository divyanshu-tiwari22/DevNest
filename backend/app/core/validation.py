from __future__ import annotations

import re

from app.core.exceptions import BadRequestError, UnprocessableEntityError

EMAIL_PATTERN = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
USERNAME_PATTERN = re.compile(r"^[a-zA-Z0-9](?:[a-zA-Z0-9]|[._-](?=[a-zA-Z0-9])){2,29}$")
GITHUB_HANDLE_PATTERN = re.compile(r"^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$")

_UPPERCASE = re.compile(r"[A-Z]")
_LOWERCASE = re.compile(r"[a-z]")
_DIGIT = re.compile(r"[0-9]")
_SPECIAL = re.compile(r"[^A-Za-z0-9\s]")
_WHITESPACE = re.compile(r"\s")


def parse_positive_id(raw: str | int, field_label: str = "ID") -> int:
    """Parse a positive integer path identifier, raising 400 Bad Request otherwise."""
    text = str(raw).strip() if raw is not None else ""
    if not text:
        raise BadRequestError(f"Invalid {field_label}")
    try:
        val = int(text)
    except ValueError as exc:
        raise BadRequestError(f"Invalid {field_label}") from exc
    if val <= 0:
        raise BadRequestError(f"Invalid {field_label}")
    return val


def validate_email(raw_email: str | None) -> str:
    """Normalize and validate an email address."""
    email = (raw_email or "").strip().lower()
    if not email or len(email) > 254 or not EMAIL_PATTERN.match(email):
        raise UnprocessableEntityError("email: Enter a valid email address")
    return email


def validate_username(raw_username: str | None) -> str:
    """Normalize and validate a workspace username (3-30 chars)."""
    username = (raw_username or "").strip()
    if len(username) < 3 or len(username) > 30 or not USERNAME_PATTERN.match(username):
        raise UnprocessableEntityError(
            "username: Username must be 3-30 characters using letters, numbers, or single ., _, - separators"
        )
    return username


def validate_github_handle(raw_handle: str | None) -> str:
    """Validate an optional GitHub handle (1-39 chars)."""
    handle = (raw_handle or "").strip()
    if not handle:
        return ""
    if len(handle) > 39 or not GITHUB_HANDLE_PATTERN.match(handle):
        raise UnprocessableEntityError(
            "github_username: GitHub handle must be 1-39 characters (alphanumeric or single hyphens)"
        )
    return handle


def validate_strong_password(password: str | None) -> None:
    """Validate standard strong password requirements matching frontend auth rules."""
    if password is None or len(password) < 8 or len(password) > 72:
        raise UnprocessableEntityError("password: Password must be between 8 and 72 characters")
    if _WHITESPACE.search(password):
        raise UnprocessableEntityError("password: Password cannot contain whitespace")
    if (
        not _UPPERCASE.search(password)
        or not _LOWERCASE.search(password)
        or not _DIGIT.search(password)
        or not _SPECIAL.search(password)
    ):
        raise UnprocessableEntityError(
            "password: Password must include uppercase, lowercase, digit, and special character"
        )
