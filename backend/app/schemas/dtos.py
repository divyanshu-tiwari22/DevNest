from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Any

from pydantic import BaseModel, ConfigDict, PlainSerializer, field_validator


def _serialize_utc(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.isoformat().replace("+00:00", "Z")


UTCDatetime = Annotated[datetime, PlainSerializer(_serialize_utc, return_type=str)]
OptionalUTCDatetime = Annotated[
    datetime | None,
    PlainSerializer(lambda v: _serialize_utc(v), return_type=str | None),
]


def _coalesce_str(val: Any) -> str:
    return "" if val is None else str(val)


def _coalesce_int(val: Any) -> int:
    return 0 if val is None else int(val)


def _coalesce_float(val: Any) -> float:
    return 0.0 if val is None else float(val)


class OrmSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- Auth & Users ----

class UserCreateRequest(BaseModel):
    email: str | None = None
    username: str | None = None
    name: str | None = None
    password: str | None = None
    confirm_password: str | None = None
    github_username: str | None = None


class UserUpdateRequest(BaseModel):
    email: str | None = None
    username: str | None = None
    name: str | None = None
    github_username: str | None = None
    github_token: str | None = None


class LoginRequest(BaseModel):
    username: str | None = None
    password: str | None = None


class ForgotPasswordRequest(BaseModel):
    email: str | None = None


class VerifyResetTokenRequest(BaseModel):
    token: str | None = None


class ResetPasswordRequest(BaseModel):
    token: str | None = None
    password: str | None = None
    confirm_password: str | None = None


class UserResponse(OrmSchema):
    id: int
    email: str
    username: str
    name: str = ""
    github_username: str = ""
    has_github_token: bool = False
    avatar_url: str = ""
    created_at: UTCDatetime

    @field_validator("name", "github_username", "avatar_url", mode="before")
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class PaginatedUsersResponse(BaseModel):
    items: list[UserResponse]
    page: int
    limit: int
    total: int
    total_pages: int


# ---- Organizations, Members, Projects, Tasks ----

class OrganizationCreateRequest(BaseModel):
    name: str
    description: str | None = ""

    @field_validator("name")
    @classmethod
    def _require_non_blank_name(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Organization name is required")
        return v


class OrganizationResponse(BaseModel):
    id: int
    name: str
    slug: str
    description: str = ""
    role: str = "owner"
    member_count: int = 1
    repo_count: int = 0
    created_at: UTCDatetime

    @field_validator("description", mode="before")
    @classmethod
    def _clean_desc(cls, v: Any) -> str:
        return _coalesce_str(v)


class AddMemberRequest(BaseModel):
    username: str
    role: str = "member"

    @field_validator("username")
    @classmethod
    def _req_user(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Username or email is required")
        return v

    @field_validator("role")
    @classmethod
    def _req_role(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Role is required")
        return v


class MemberResponse(BaseModel):
    id: int
    user_id: int
    username: str = ""
    email: str = ""
    name: str = ""
    role: str
    created_at: UTCDatetime


class ProjectCreateRequest(BaseModel):
    org_id: int
    name: str
    description: str | None = ""

    @field_validator("org_id")
    @classmethod
    def _pos_org(cls, v: int) -> int:
        if v <= 0:
            raise ValueError("org_id must be a positive integer")
        return v

    @field_validator("name")
    @classmethod
    def _req_name(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Project name is required")
        return v


class ProjectResponse(OrmSchema):
    id: int
    org_id: int
    name: str
    description: str = ""
    status: str = "active"
    created_at: UTCDatetime

    @field_validator("description", mode="before")
    @classmethod
    def _clean_desc(cls, v: Any) -> str:
        return _coalesce_str(v)

    @field_validator("status", mode="before")
    @classmethod
    def _clean_status(cls, v: Any) -> str:
        return str(v) if v and str(v).strip() else "active"


class TaskCreateRequest(BaseModel):
    org_id: int
    project_id: int | None = None
    assignee_id: int | None = None
    title: str
    description: str | None = ""
    status: str | None = "todo"
    priority: str | None = "medium"
    due_at: str | None = None

    @field_validator("org_id")
    @classmethod
    def _pos_org(cls, v: int) -> int:
        if v <= 0:
            raise ValueError("org_id must be a positive integer")
        return v

    @field_validator("title")
    @classmethod
    def _req_title(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("Task title is required")
        return v


class TaskUpdateRequest(BaseModel):
    title: str | None = None
    description: str | None = None
    status: str | None = None
    priority: str | None = None
    project_id: int | None = None
    assignee_id: int | None = None
    due_at: str | None = None


class TaskResponse(OrmSchema):
    id: int
    org_id: int
    project_id: int | None = None
    assignee_id: int | None = None
    title: str
    description: str = ""
    status: str = "todo"
    priority: str = "medium"
    due_at: OptionalUTCDatetime = None
    created_at: UTCDatetime
    updated_at: UTCDatetime

    @field_validator("description", mode="before")
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)


# ---- GitHub, Repos, Commits, Issues, PRs, Webhooks ----

class RepositoryConnectRequest(BaseModel):
    org_id: int
    full_name: str
    description: str | None = ""
    language: str | None = ""
    importance: int | None = 18
    github_token: str | None = None

    @field_validator("org_id")
    @classmethod
    def _pos_org(cls, v: int) -> int:
        if v <= 0:
            raise ValueError("org_id must be a positive integer")
        return v

    @field_validator("full_name")
    @classmethod
    def _req_full_name(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("full_name is required")
        return v


class GitHubImportRequest(BaseModel):
    org_id: int
    github_username: str | None = ""
    github_token: str | None = None

    @field_validator("org_id")
    @classmethod
    def _pos_org(cls, v: int) -> int:
        if v <= 0:
            raise ValueError("org_id must be a positive integer")
        return v


class IssueCreateRequest(BaseModel):
    title: str
    body: str | None = ""
    labels: str | None = ""
    author_login: str | None = None

    @field_validator("title")
    @classmethod
    def _req_title(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("title is required")
        return v


class IssueUpdateRequest(BaseModel):
    state: str | None = None
    labels: str | None = None
    ai_category: str | None = None
    ai_priority: str | None = None


class WebhookSimulateRequest(BaseModel):
    repo_id: int | None = 0
    event_type: str
    action: str | None = None
    title: str | None = None
    duplicate: bool | None = False

    @field_validator("event_type")
    @classmethod
    def _req_event(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("event_type is required")
        return v


class RepositoryResponse(OrmSchema):
    id: int
    github_id: int
    org_id: int
    project_id: int | None = None
    full_name: str
    name: str
    owner: str
    description: str = ""
    default_branch: str = "main"
    html_url: str = ""
    language: str = ""
    stars: int = 0
    open_issues_count: int = 0
    open_prs_count: int = 0
    ci_reliability: float = 100.0
    importance: int = 15
    last_synced_at: OptionalUTCDatetime = None
    created_at: UTCDatetime

    @field_validator("description", "default_branch", "html_url", "language", mode="before")
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)

    @field_validator("stars", "open_issues_count", "open_prs_count", "importance", mode="before")
    @classmethod
    def _clean_int(cls, v: Any) -> int:
        return _coalesce_int(v)

    @field_validator("ci_reliability", mode="before")
    @classmethod
    def _clean_ci(cls, v: Any) -> float:
        return 100.0 if v is None else float(v)


class CommitResponse(OrmSchema):
    id: int
    repo_id: int
    sha: str
    short_sha: str
    message: str
    author_login: str = ""
    author_name: str = ""
    branch: str = "main"
    html_url: str = ""
    additions: int = 0
    deletions: int = 0
    committed_at: UTCDatetime
    created_at: UTCDatetime

    @field_validator("author_login", "author_name", "branch", "html_url", mode="before")
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)

    @field_validator("additions", "deletions", mode="before")
    @classmethod
    def _clean_int(cls, v: Any) -> int:
        return _coalesce_int(v)


class CommitWithRepoDto(BaseModel):
    id: int
    repo_id: int
    repo_full_name: str = ""
    sha: str
    short_sha: str
    message: str
    author_login: str = ""
    author_name: str = ""
    branch: str = "main"
    html_url: str = ""
    additions: int = 0
    deletions: int = 0
    committed_at: UTCDatetime


class IssueResponse(OrmSchema):
    id: int
    repo_id: int
    github_id: int
    number: int
    title: str
    body: str = ""
    state: str = "open"
    labels: str = ""
    assignee_id: int | None = None
    author_login: str = ""
    ai_category: str = ""
    ai_priority: str = ""
    ai_summary: str = ""
    opened_at: UTCDatetime
    closed_at: OptionalUTCDatetime = None
    created_at: UTCDatetime
    updated_at: UTCDatetime

    @field_validator(
        "body", "labels", "author_login", "ai_category", "ai_priority", "ai_summary", mode="before"
    )
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)


class PullRequestResponse(OrmSchema):
    id: int
    repo_id: int
    github_id: int
    number: int
    title: str
    body: str = ""
    author_id: int | None = None
    author_login: str = ""
    requested_reviewer: str = ""
    state: str = "open"
    draft: bool = False
    files_changed: int = 1
    additions: int = 0
    deletions: int = 0
    ci_state: str = "success"
    ai_summary: str = ""
    ai_risk_notes: str = ""
    opened_at: UTCDatetime
    first_review_at: OptionalUTCDatetime = None
    merged_at: OptionalUTCDatetime = None
    closed_at: OptionalUTCDatetime = None
    created_at: UTCDatetime

    @field_validator(
        "body",
        "author_login",
        "requested_reviewer",
        "ci_state",
        "ai_summary",
        "ai_risk_notes",
        mode="before",
    )
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)

    @field_validator("files_changed", "additions", "deletions", mode="before")
    @classmethod
    def _clean_int(cls, v: Any) -> int:
        return _coalesce_int(v)


class GitHubEventResponse(OrmSchema):
    id: int
    repo_id: int = 0
    event_type: str
    delivery_id: str
    action: str = ""
    payload_ref: str = ""
    processed: bool = False
    processed_at: OptionalUTCDatetime = None
    created_at: UTCDatetime

    @field_validator("action", "payload_ref", mode="before")
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)


class GitHubProfileDto(BaseModel):
    login: str
    name: str = ""
    avatar_url: str = ""
    html_url: str = ""
    bio: str = ""
    public_repos: int = 0
    followers: int = 0
    following: int = 0
    updated_at: str | None = None


class ImportErrorDto(BaseModel):
    full_name: str
    detail: str


class JobRunResponse(OrmSchema):
    id: int
    job_type: str
    payload: str = ""
    status: str = "queued"
    attempts: int = 0
    max_attempts: int = 3
    error: str = ""
    next_retry_at: OptionalUTCDatetime = None
    started_at: OptionalUTCDatetime = None
    finished_at: OptionalUTCDatetime = None
    created_at: UTCDatetime

    @field_validator("payload", "error", mode="before")
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)


class ConnectRepoResponse(BaseModel):
    repository: RepositoryResponse
    sync_job: JobRunResponse
    source: str
    commits_synced: int
    pulls_synced: int
    issues_synced: int


class ImportGitHubResponse(BaseModel):
    github_username: str
    github_profile: GitHubProfileDto | None = None
    imported_count: int
    updated_count: int
    imported: list[RepositoryResponse]
    updated: list[RepositoryResponse]
    errors: list[ImportErrorDto]


class CommitsPageResponse(BaseModel):
    items: list[CommitResponse]
    total: int


class IssuesPageResponse(BaseModel):
    items: list[IssueResponse]
    page: int
    limit: int
    total: int
    total_pages: int


class PullRequestsResponse(BaseModel):
    items: list[PullRequestResponse]
    total: int


# ---- Intelligence: Inbox, Notifications, Jobs, Dashboard, Analytics ----

class InboxUpdateRequest(BaseModel):
    action: str
    snooze_hours: int | None = 4

    @field_validator("action")
    @classmethod
    def _req_action(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("action is required")
        return v


class JobTriggerRequest(BaseModel):
    job_type: str | None = "github.reconcile"
    repo_id: int | None = None
    issue_id: int | None = None
    simulate_fail: bool | None = False


class InboxItemResponse(OrmSchema):
    id: int
    user_id: int
    org_id: int
    repo_id: int | None = None
    repo_full_name: str = ""
    signal_type: str
    title: str
    subtitle: str = ""
    source_url: str = ""
    ref_type: str = ""
    ref_id: int = 0
    status: str = "unread"
    priority_score: int = 0
    urgency_score: int = 0
    age_weight: int = 0
    direct_assignment_score: int = 0
    blocking_factor: int = 0
    repo_weight: int = 0
    explanation: str = ""
    snoozed_until: OptionalUTCDatetime = None
    created_at: UTCDatetime
    updated_at: UTCDatetime

    @field_validator(
        "repo_full_name", "subtitle", "source_url", "ref_type", "explanation", mode="before"
    )
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)


class NotificationResponse(OrmSchema):
    id: int
    user_id: int
    event_id: int | None = None
    title: str
    message: str = ""
    type: str = "info"
    link: str = ""
    read_at: OptionalUTCDatetime = None
    created_at: UTCDatetime

    @field_validator("message", "type", "link", mode="before")
    @classmethod
    def _clean_str(cls, v: Any) -> str:
        return _coalesce_str(v)


class InboxListResponse(BaseModel):
    items: list[InboxItemResponse]
    total: int


class NotificationListResponse(BaseModel):
    items: list[NotificationResponse]
    unread_count: int


class JobsListResponse(BaseModel):
    items: list[JobRunResponse]


class CacheStatsDto(BaseModel):
    mode: str
    redis_addr: str
    hits: int
    misses: int
    hit_rate_pct: float
    invalidations: int
    cached_keys: int
    queue_depth: int


class DashboardKpis(BaseModel):
    connected_repos: int
    open_issues: int
    open_prs: int
    open_tasks: int
    workload_total: int
    avg_ci_reliability: float
    actionable_inbox: int
    unread_notifications: int


class LanguageCount(BaseModel):
    language: str
    count: int


class ProgressStats(BaseModel):
    total_commits: int
    commits_last_30d: int
    total_contributions_16w: int
    total_prs: int
    open_prs: int
    merged_prs: int
    merge_rate_pct: float
    avg_pr_cycle_hours: float
    total_issues: int
    open_issues: int
    closed_issues: int
    total_additions: int
    total_deletions: int
    ci_reliability_pct: float
    current_streak_days: int
    longest_streak_days: int
    daily_avg_commits: float
    top_languages: list[LanguageCount]


class HeatmapDay(BaseModel):
    iso_date: str
    date: str
    count: int
    level: int


class ActivityFeedItem(BaseModel):
    id: str
    type: str
    repo: str
    title: str
    meta: str
    sha: str | None = None
    branch: str | None = None
    diff: str | None = None
    actionPill: str | None = None
    url: str | None = None
    timestamp: UTCDatetime


class AiRecap(BaseModel):
    generated_at: UTCDatetime
    is_ai_suggestion: bool
    headline: str
    summary: str
    highlights: list[str]


class DashboardResponse(BaseModel):
    cache_hit: bool
    cache_key: str
    cached_at: UTCDatetime
    cache_ttl_s: int
    cache_stats: CacheStatsDto
    workspace: OrganizationResponse
    kpis: DashboardKpis
    progress_stats: ProgressStats
    repo_commit_counts: dict[int, int]
    heatmap: list[list[HeatmapDay]]
    commits: list[CommitWithRepoDto]
    activity_feed: list[ActivityFeedItem]
    repositories: list[RepositoryResponse]
    top_inbox: list[InboxItemResponse]
    recent_jobs: list[JobRunResponse]
    recent_events: list[GitHubEventResponse]
    ai_recap: AiRecap


class RepoHealthMetrics(BaseModel):
    pr_cycle_time_hours: float
    review_latency_hours: float
    issue_age_hours: float
    issue_age_days: float
    ci_reliability_pct: float
    release_cadence_weekly: float
    workload_total: int
    open_prs: int
    failing_prs: int
    open_issues: int
    open_tasks: int


class DailySeriesPoint(BaseModel):
    date: str
    pr_cycle_time_hours: float
    review_latency_hours: float
    ci_reliability_pct: float
    commits_count: int


class RepoAnalyticsResponse(BaseModel):
    repository: RepositoryResponse
    health_metrics: RepoHealthMetrics
    category_breakdown: dict[str, int]
    daily_series: list[DailySeriesPoint]


class GitHubStatusResponse(BaseModel):
    github_username: str
    has_token: bool
    local_git_remote: str | None = None
    profile: GitHubProfileDto | None = None
