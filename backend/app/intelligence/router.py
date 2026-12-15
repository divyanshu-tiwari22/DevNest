from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.container import AppContainer, get_container, get_current_user, get_db
from app.core.exceptions import NotFoundError
from app.core.validation import parse_positive_id
from app.models.models import Issue, OrganizationMember, Repository, User
from app.workspace.service import invalidate_org_dashboard_caches
from app.schemas.dtos import (
    CacheStatsDto,
    DashboardResponse,
    GitHubStatusResponse,
    InboxItemResponse,
    InboxListResponse,
    InboxUpdateRequest,
    IssueResponse,
    JobRunResponse,
    JobsListResponse,
    JobTriggerRequest,
    NotificationListResponse,
    NotificationResponse,
    RepoAnalyticsResponse,
)

router = APIRouter(tags=["Intelligence, Analytics & Workers"])


@router.get("/dashboard", response_model=DashboardResponse)
def get_dashboard(
    org_id: int | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Fetch cached or freshly computed engineering telemetry dashboard with X-Cache header."""
    dto, cache_hit = container.dashboard_service.get_dashboard(
        db, current_user, org_id=org_id
    )
    return JSONResponse(
        status_code=200,
        content=dto.model_dump(mode="json"),
        headers={"X-Cache": "HIT" if cache_hit else "MISS"},
    )


@router.post("/dashboard/invalidate-cache", response_model=CacheStatsDto)
def invalidate_dashboard_cache(
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
) -> CacheStatsDto:
    """Clear the authenticated user's cached dashboard entries."""
    return container.dashboard_service.invalidate_cache(current_user)


@router.get("/github/status", response_model=GitHubStatusResponse)
def github_status(
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
) -> GitHubStatusResponse:
    """Inspect user GitHub link status, token presence, and local git remote."""
    return container.dashboard_service.get_github_status(current_user)


@router.get("/analytics/repositories/{repo_id}", response_model=RepoAnalyticsResponse)
def get_repository_analytics(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> RepoAnalyticsResponse:
    """Return PR cycle time, review latency, issue aging, and 14-day series for a repo."""
    parsed_id = parse_positive_id(repo_id, "repository ID")
    return container.analytics_service.get_repository_analytics(
        db, parsed_id, current_user.id
    )


@router.get("/inbox", response_model=InboxListResponse)
def list_inbox(
    status: str = Query(default="unread"),
    signal_type: str = Query(default="all"),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> InboxListResponse:
    """List ranked developer Priority Inbox signals."""
    return container.inbox_notification_service.list_inbox(
        db, current_user.id, status=status, signal_type=signal_type
    )


@router.patch("/inbox/{item_id}", response_model=InboxItemResponse)
def update_inbox_item(
    item_id: str,
    req: InboxUpdateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> InboxItemResponse:
    """Resolve, snooze, or reopen a Priority Inbox item."""
    parsed_id = parse_positive_id(item_id, "inbox item ID")
    return container.inbox_notification_service.update_inbox_item(
        db, parsed_id, current_user.id, req
    )


@router.post("/inbox/recompute", response_model=InboxListResponse)
def recompute_inbox(
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> InboxListResponse:
    """Recompute Priority Inbox signals across all organizations the user belongs to."""
    org_ids = list(
        db.scalars(
            select(OrganizationMember.org_id).where(
                OrganizationMember.user_id == current_user.id
            )
        ).all()
    )
    if not org_ids:
        org = container.workspace_service.ensure_user_workspace(db, current_user)
        org_ids = [org.id]
    for oid in org_ids:
        container.inbox_scoring.recompute_developer_inbox(db, current_user.id, oid)
        invalidate_org_dashboard_caches(db, container.cache, oid)
    return container.inbox_notification_service.list_inbox(
        db, current_user.id, status="all", signal_type="all"
    )


@router.get("/notifications", response_model=NotificationListResponse)
def list_notifications(
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> NotificationListResponse:
    """List recent notifications and unread badge count."""
    return container.inbox_notification_service.list_notifications(
        db, current_user.id, limit=limit
    )


@router.patch("/notifications/{notif_id}/read", response_model=NotificationResponse)
@router.post(
    "/notifications/{notif_id}/read",
    response_model=NotificationResponse,
    include_in_schema=False,
)
def mark_notification_read(
    notif_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> NotificationResponse:
    """Mark a single notification as read."""
    parsed_id = parse_positive_id(notif_id, "notification ID")
    return container.inbox_notification_service.mark_notification_read(
        db, parsed_id, current_user.id
    )


@router.post("/notifications/read-all")
@router.post("/notifications/mark-all-read", include_in_schema=False)
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    """Mark all notifications for the current user as read."""
    return container.inbox_notification_service.mark_all_notifications_read(
        db, current_user.id
    )


@router.get("/jobs", response_model=JobsListResponse)
def list_jobs(
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    _current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JobsListResponse:
    """List background worker runs filtered optionally by execution status."""
    return container.worker_service.list_jobs(db, status=status, limit=limit)


@router.post("/jobs/trigger", response_model=JobRunResponse, status_code=202)
def trigger_job(
    req: JobTriggerRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JobRunResponse:
    """Enqueue an asynchronous background job for execution by the AsyncIO worker pool."""
    return container.worker_service.trigger_job(db, current_user.id, req)


@router.post("/jobs/{job_id}/retry", response_model=JobRunResponse)
def retry_job(
    job_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JobRunResponse:
    """Re-enqueue a failed or dead-lettered background job for immediate retry."""
    parsed_id = parse_positive_id(job_id, "job ID")
    return container.worker_service.retry_job(db, parsed_id, current_user.id)


@router.post("/ai/classify-issue/{issue_id}")
def classify_issue(
    issue_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Run deterministic AI classification on an issue and record an audit JobRun."""
    parsed_id = parse_positive_id(issue_id, "issue ID")
    issue = db.get(Issue, parsed_id)
    if issue is None:
        raise NotFoundError("Issue not found")
    repo = db.get(Repository, issue.repo_id)
    result = container.ai_classifier.classify_issue_with_ai(
        db=db,
        issue_id=parsed_id,
        user_id=current_user.id,
        inbox_scoring=container.inbox_scoring,
        workspace_service=container.workspace_service,
        repo=repo,
    )
    container.dashboard_service.invalidate_cache(current_user)
    return {
        "issue": IssueResponse.model_validate(result["issue"]),
        "job": JobRunResponse.model_validate(result["job"]),
    }
