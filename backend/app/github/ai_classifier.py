from __future__ import annotations

import json
import re
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.core.exceptions import NotFoundError
from app.models.models import Issue, JobRun


class IssueAiClassifier:
    """Deterministic heuristic classifier assigning category, priority, and summary to issues."""

    _SECURITY_KEYWORDS = (
        "security",
        "auth",
        "xss",
        "csrf",
        "sql",
        "vuln",
        "token",
        "secret",
        "password",
        "cve",
        "oauth",
        "jwt",
    )
    _PERF_KEYWORDS = (
        "slow",
        "latency",
        "perf",
        "memory",
        "timeout",
        "n+1",
        "cache",
        "cpu",
        "bottleneck",
        "oom",
    )
    _DOCS_KEYWORDS = (
        "doc",
        "readme",
        "typo",
        "guide",
        "comment",
        "changelog",
        "openapi",
        "swagger",
    )
    _BUG_KEYWORDS = (
        "bug",
        "error",
        "fail",
        "crash",
        "500",
        "404",
        "panic",
        "broken",
        "exception",
        "traceback",
        "nil",
        "null",
    )
    _CRITICAL_KEYWORDS = (
        "critical",
        "blocker",
        "p0",
        "production",
        "outage",
        "security",
        "data loss",
        "urgent",
        "crash",
    )
    _HIGH_KEYWORDS = (
        "high",
        "p1",
        "failing",
        "broken",
        "regression",
        "ci",
        "500",
    )
    _LOW_KEYWORDS = ("low", "minor", "typo", "nice to have", "chore")

    @classmethod
    def classify_issue_data(
        cls, title: str | None, body: str | None, labels: str | None
    ) -> tuple[str, str, str]:
        """Return `(category, priority, summary)` for an issue payload."""
        text = f"{title or ''} {body or ''} {labels or ''}".lower()

        if any(k in text for k in cls._SECURITY_KEYWORDS):
            category = "security"
        elif any(k in text for k in cls._PERF_KEYWORDS):
            category = "performance"
        elif any(k in text for k in cls._DOCS_KEYWORDS):
            category = "documentation"
        elif any(k in text for k in cls._BUG_KEYWORDS):
            category = "bug"
        else:
            category = "feature"

        if any(k in text for k in cls._CRITICAL_KEYWORDS):
            priority = "critical"
        elif any(k in text for k in cls._HIGH_KEYWORDS):
            priority = "high"
        elif any(k in text for k in cls._LOW_KEYWORDS):
            priority = "low"
        else:
            priority = "medium"

        cleaned_body = re.sub(r"\s+", " ", (body or "").strip())
        snippet = cleaned_body[:140] + ("..." if len(cleaned_body) > 140 else "")
        if not snippet:
            snippet = "No detailed description provided."
        summary = f"[{category.upper()} | {priority.upper()}] {title or 'Untitled'} -- {snippet}"
        return category, priority, summary

    def classify_issue_for_sync(
        self, title: str | None, body: str | None, labels: str | None
    ) -> tuple[str, str, str]:
        return self.classify_issue_data(title, body, labels)

    def classify_issue_with_ai(
        self,
        db: Session,
        issue_id: int,
        user_id: int,
        inbox_scoring,
        workspace_service,
        repo,
    ) -> dict[str, object]:
        """Classify an issue row on demand, log a completed JobRun, and refresh inbox scores."""
        issue = db.get(Issue, issue_id)
        if issue is None:
            raise NotFoundError("Issue not found")

        repository = repo
        if repository is None:
            raise NotFoundError("Repository not found")

        workspace_service.require_membership_forbidden(db, repository.org_id, user_id)

        category, priority, summary = self.classify_issue_data(
            issue.title, issue.body, issue.labels
        )
        now = datetime.now(timezone.utc)
        issue.ai_category = category
        issue.ai_priority = priority
        issue.ai_summary = summary
        issue.updated_at = now
        db.flush()

        job = JobRun(
            job_type="ai.classify_issue",
            payload=json.dumps({"issue_id": issue.id, "repo_id": repository.id}),
            status="completed",
            attempts=1,
            max_attempts=3,
            started_at=now,
            finished_at=now,
        )
        db.add(job)
        db.commit()
        db.refresh(issue)
        db.refresh(job)

        inbox_scoring.recompute_developer_inbox(db, user_id, repository.org_id)
        return {
            "issue": issue,
            "job": job,
        }
