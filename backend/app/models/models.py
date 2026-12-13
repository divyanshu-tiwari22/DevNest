from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import BigInteger, Boolean, Float, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, UTCDateTime


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    """Authenticated developer account with GitHub integration metadata."""

    __tablename__ = "users"
    __table_args__ = (
        Index("idx_users_email_unique", "email", unique=True),
        Index("idx_users_username_unique", "username", unique=True),
        Index("users_created_at", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    username: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str | None] = mapped_column(String(120), default="")
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    github_username: Mapped[str | None] = mapped_column(String(100), default="")
    github_token: Mapped[str | None] = mapped_column(String(500), default="")
    avatar_url: Mapped[str | None] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)

    @property
    def has_github_token(self) -> bool:
        return bool(self.github_token and self.github_token.strip())


class PasswordResetToken(Base):
    """Single-use SHA-256 hashed password reset token bound to a user account."""

    __tablename__ = "password_reset_tokens"
    __table_args__ = (
        Index("idx_password_reset_tokens_hash_unique", "token_hash", unique=True),
        Index("idx_password_reset_user_used", "user_id", "used_at"),
        Index("idx_password_reset_expires", "expires_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    requested_ip: Mapped[str | None] = mapped_column(String(100), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class Organization(Base):
    """Multi-tenant workspace/organization grouping projects, repositories, tasks, and members."""

    __tablename__ = "organizations"
    __table_args__ = (
        Index("idx_organizations_slug_unique", "slug", unique=True),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class OrganizationMember(Base):
    """RBAC membership link between a User and an Organization (owner, admin, member)."""

    __tablename__ = "organization_members"
    __table_args__ = (
        Index("idx_org_members_org_user_unique", "org_id", "user_id", unique=True),
        Index("organization_members_user_id", "user_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    role: Mapped[str] = mapped_column(String(30), nullable=False, default="member")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class Project(Base):
    """Logical project container inside an organization."""

    __tablename__ = "projects"
    __table_args__ = (
        Index("projects_org_id", "org_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), default="")
    status: Mapped[str | None] = mapped_column(String(30), default="active")
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class Repository(Base):
    """Connected GitHub repository synced into an organization workspace."""

    __tablename__ = "repositories"
    __table_args__ = (
        Index("idx_repositories_org_github_unique", "org_id", "github_id", unique=True),
        Index("repositories_github_id", "github_id"),
        Index("repositories_org_id", "org_id"),
        Index("repositories_full_name", "full_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    github_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    org_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    project_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    owner: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500), default="")
    default_branch: Mapped[str | None] = mapped_column(String(80), default="main")
    html_url: Mapped[str | None] = mapped_column(String(500), default="")
    language: Mapped[str | None] = mapped_column(String(60), default="")
    stars: Mapped[int | None] = mapped_column(Integer, default=0)
    open_issues_count: Mapped[int | None] = mapped_column(Integer, default=0)
    open_prs_count: Mapped[int | None] = mapped_column(Integer, default=0)
    ci_reliability: Mapped[float | None] = mapped_column(Float, default=100.0)
    importance: Mapped[int | None] = mapped_column(Integer, default=15)
    last_synced_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class Commit(Base):
    """Git commit synced from GitHub REST API or local git history."""

    __tablename__ = "commits"
    __table_args__ = (
        Index("idx_commits_repo_sha_unique", "repo_id", "sha", unique=True),
        Index("idx_commits_repo_committed", "repo_id", "committed_at"),
        Index("commits_committed_at", "committed_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    repo_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha: Mapped[str] = mapped_column(String(64), nullable=False)
    short_sha: Mapped[str] = mapped_column(String(12), nullable=False)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    author_login: Mapped[str | None] = mapped_column(String(100), default="")
    author_name: Mapped[str | None] = mapped_column(String(120), default="")
    branch: Mapped[str | None] = mapped_column(String(100), default="main")
    html_url: Mapped[str | None] = mapped_column(String(500), default="")
    additions: Mapped[int | None] = mapped_column(Integer, default=0)
    deletions: Mapped[int | None] = mapped_column(Integer, default=0)
    committed_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class Issue(Base):
    """GitHub or workspace-tracked repository issue with deterministic AI triage metadata."""

    __tablename__ = "issues"
    __table_args__ = (
        Index("idx_issues_repo_state", "repo_id", "state"),
        Index("issues_github_id", "github_id"),
        Index("issues_assignee_id", "assignee_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    repo_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    github_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    body: Mapped[str | None] = mapped_column(Text, default="")
    state: Mapped[str] = mapped_column(String(30), nullable=False, default="open")
    labels: Mapped[str | None] = mapped_column(String(500), default="")
    assignee_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    author_login: Mapped[str | None] = mapped_column(String(100), default="")
    ai_category: Mapped[str | None] = mapped_column(String(60), default="")
    ai_priority: Mapped[str | None] = mapped_column(String(30), default="")
    ai_summary: Mapped[str | None] = mapped_column(Text, default="")
    opened_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow)


class PullRequest(Base):
    """GitHub pull request with diff scope, CI state, and cycle-time telemetry."""

    __tablename__ = "pull_requests"
    __table_args__ = (
        Index("idx_prs_repo_state_created", "repo_id", "state", "created_at"),
        Index("pull_requests_github_id", "github_id"),
        Index("pull_requests_author_id", "author_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    repo_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    github_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    body: Mapped[str | None] = mapped_column(Text, default="")
    author_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    author_login: Mapped[str | None] = mapped_column(String(100), default="")
    requested_reviewer: Mapped[str | None] = mapped_column(String(100), default="")
    state: Mapped[str] = mapped_column(String(30), nullable=False, default="open")
    draft: Mapped[bool | None] = mapped_column(Boolean, default=False)
    files_changed: Mapped[int | None] = mapped_column(Integer, default=1)
    additions: Mapped[int | None] = mapped_column(Integer, default=0)
    deletions: Mapped[int | None] = mapped_column(Integer, default=0)
    ci_state: Mapped[str | None] = mapped_column(String(30), default="success")
    ai_summary: Mapped[str | None] = mapped_column(Text, default="")
    ai_risk_notes: Mapped[str | None] = mapped_column(Text, default="")
    opened_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    first_review_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    merged_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class Review(Base):
    """Pull request code review submission."""

    __tablename__ = "reviews"
    __table_args__ = (
        Index("reviews_pr_id", "pr_id"),
        Index("reviews_github_id", "github_id"),
        Index("reviews_reviewer_id", "reviewer_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pr_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    github_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    reviewer_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    reviewer_login: Mapped[str | None] = mapped_column(String(100), default="")
    state: Mapped[str] = mapped_column(String(40), nullable=False)
    body: Mapped[str | None] = mapped_column(Text, default="")
    submitted_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class GitHubEvent(Base):
    """Inbound GitHub webhook delivery record enforced for idempotency via delivery_id."""

    __tablename__ = "github_events"
    __table_args__ = (
        Index("idx_github_events_delivery_id_unique", "delivery_id", unique=True),
        Index("github_events_repo_id", "repo_id"),
        Index("github_events_event_type", "event_type"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    repo_id: Mapped[int | None] = mapped_column(BigInteger, default=0)
    event_type: Mapped[str] = mapped_column(String(80), nullable=False)
    delivery_id: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str | None] = mapped_column(String(80), default="")
    payload_ref: Mapped[str | None] = mapped_column(Text, default="")
    processed: Mapped[bool | None] = mapped_column(Boolean, default=False)
    processed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class TaskItem(Base):
    """Actionable workspace task tracked for due-soon priority scoring and workload telemetry."""

    __tablename__ = "tasks"
    __table_args__ = (
        Index("tasks_org_id", "org_id"),
        Index("tasks_project_id", "project_id"),
        Index("idx_tasks_assignee_status_due", "assignee_id", "status", "due_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    project_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    assignee_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="todo")
    priority: Mapped[str] = mapped_column(String(30), nullable=False, default="medium")
    due_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow)


class InboxItem(Base):
    """Prioritized developer attention signal computed deterministically."""

    __tablename__ = "inbox_items"
    __table_args__ = (
        Index("inbox_items_user_id", "user_id"),
        Index("inbox_items_org_id", "org_id"),
        Index("inbox_items_signal_type", "signal_type"),
        Index("inbox_items_status", "status"),
        Index("inbox_items_priority_score", "priority_score"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    org_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    repo_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    repo_full_name: Mapped[str | None] = mapped_column(String(255), default="")
    signal_type: Mapped[str] = mapped_column(String(50), nullable=False)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    subtitle: Mapped[str | None] = mapped_column(String(500), default="")
    source_url: Mapped[str | None] = mapped_column(String(500), default="")
    ref_type: Mapped[str | None] = mapped_column(String(40), default="")
    ref_id: Mapped[int | None] = mapped_column(BigInteger, default=0)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="unread")
    priority_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    urgency_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    age_weight: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    direct_assignment_score: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    blocking_factor: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    repo_weight: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    explanation: Mapped[str | None] = mapped_column(String(500), default="")
    snoozed_until: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow, onupdate=utcnow)


class Notification(Base):
    """In-app notification emitted by background workers and webhook ingestion."""

    __tablename__ = "notifications"
    __table_args__ = (
        Index("idx_notifications_user_read_created", "user_id", "read_at", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    event_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str | None] = mapped_column(String(500), default="")
    type: Mapped[str | None] = mapped_column(String(50), default="info")
    link: Mapped[str | None] = mapped_column(String(500), default="")
    read_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class DailyMetric(Base):
    """Aggregated daily repository health metric row over a 14-day rolling telemetry window."""

    __tablename__ = "daily_metrics"
    __table_args__ = (
        Index("idx_daily_metrics_repo_date", "repo_id", "metric_date"),
        Index("daily_metrics_metric_name", "metric_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    repo_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    metric_date: Mapped[str] = mapped_column(String(20), nullable=False)
    metric_name: Mapped[str] = mapped_column(String(80), nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)


class JobRun(Base):
    """Durable background job record tracking execution state, retries, and dead-lettering."""

    __tablename__ = "job_runs"
    __table_args__ = (
        Index("job_runs_job_type", "job_type"),
        Index("idx_job_runs_status_retry", "status", "next_retry_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_type: Mapped[str] = mapped_column(String(80), nullable=False)
    payload: Mapped[str | None] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="queued")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    error: Mapped[str | None] = mapped_column(Text, default="")
    next_retry_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, nullable=False, default=utcnow)
