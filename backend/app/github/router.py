from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.container import AppContainer, get_container, get_current_user, get_db
from app.core.validation import parse_positive_id
from app.models.models import User
from app.schemas.dtos import (
    CommitsPageResponse,
    ConnectRepoResponse,
    GitHubEventResponse,
    GitHubImportRequest,
    ImportGitHubResponse,
    IssueCreateRequest,
    IssueResponse,
    IssuesPageResponse,
    IssueUpdateRequest,
    PullRequestsResponse,
    RepositoryConnectRequest,
    RepositoryResponse,
    WebhookSimulateRequest,
)

router = APIRouter(tags=["Repositories, GitHub & Webhooks"])


@router.get("/repositories", response_model=list[RepositoryResponse])
def list_repositories(
    org_id: int | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> list[RepositoryResponse]:
    """List connected GitHub repositories accessible to the user."""
    return container.sync_service.list_repositories(db, org_id, current_user.id)


@router.post("/repositories", response_model=ConnectRepoResponse, status_code=201)
def connect_repository(
    req: RepositoryConnectRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> ConnectRepoResponse:
    """Connect and immediately synchronize a GitHub repository into an organization."""
    return container.sync_service.connect_and_sync_repository(db, current_user, req)


@router.post("/repositories/import-github", response_model=ImportGitHubResponse)
def import_github_repositories(
    req: GitHubImportRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> ImportGitHubResponse:
    """Import repositories from a user's GitHub profile or PAT into a workspace."""
    return container.sync_service.import_user_github_repositories(
        db, current_user, req
    )


@router.delete("/repositories/{repo_id}")
def delete_repository(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Disconnect a repository and delete its telemetry records cleanly."""
    parsed_id = parse_positive_id(repo_id, "repository ID")
    return container.sync_service.delete_repository(db, parsed_id, current_user.id)


@router.post("/repositories/{repo_id}/sync", response_model=ConnectRepoResponse)
def sync_repository(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> ConnectRepoResponse:
    """Re-sync commits, pull requests, issues, CI reliability, and metrics."""
    parsed_id = parse_positive_id(repo_id, "repository ID")
    return container.sync_service.sync_repository_by_id(db, parsed_id, current_user)


@router.get("/repositories/{repo_id}/commits", response_model=CommitsPageResponse)
def list_commits(
    repo_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> CommitsPageResponse:
    """List synced commits for a repository."""
    parsed_id = parse_positive_id(repo_id, "repository ID")
    return container.sync_service.list_commits(
        db, parsed_id, current_user.id, limit=limit
    )


@router.get("/repositories/{repo_id}/issues", response_model=IssuesPageResponse)
def list_issues(
    repo_id: str,
    state: str = Query(default="all"),
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> IssuesPageResponse:
    """List paginated repository issues with optional state filter."""
    parsed_id = parse_positive_id(repo_id, "repository ID")
    return container.sync_service.list_issues(
        db, parsed_id, current_user.id, state=state, page=page, limit=limit
    )


@router.post(
    "/repositories/{repo_id}/issues", response_model=IssueResponse, status_code=201
)
def create_issue(
    repo_id: str,
    req: IssueCreateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> IssueResponse:
    """Create a tracked issue in a repository and auto-classify it deterministically."""
    parsed_id = parse_positive_id(repo_id, "repository ID")
    return container.sync_service.create_issue(db, parsed_id, current_user, req)


@router.patch("/issues/{issue_id}", response_model=IssueResponse)
def update_issue(
    issue_id: str,
    req: IssueUpdateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> IssueResponse:
    """Update issue state, labels, or classification metadata."""
    parsed_id = parse_positive_id(issue_id, "issue ID")
    return container.sync_service.update_issue(db, parsed_id, current_user.id, req)


@router.patch(
    "/repositories/{repo_id}/issues/{issue_id}",
    response_model=IssueResponse,
    include_in_schema=False,
)
def update_repo_issue(
    repo_id: str,
    issue_id: str,
    req: IssueUpdateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> IssueResponse:
    """Repository-scoped alias for updating an issue."""
    parsed_repo_id = parse_positive_id(repo_id, "repository ID")
    parsed_issue_id = parse_positive_id(issue_id, "issue ID")
    return container.sync_service.update_issue(
        db, parsed_issue_id, current_user.id, req, expected_repo_id=parsed_repo_id
    )


@router.get("/repositories/{repo_id}/pulls", response_model=PullRequestsResponse)
@router.get(
    "/repositories/{repo_id}/pull-requests",
    response_model=PullRequestsResponse,
    include_in_schema=False,
)
def list_pulls(
    repo_id: str,
    state: str = Query(default="all"),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> PullRequestsResponse:
    """List pull requests synced for a repository."""
    parsed_id = parse_positive_id(repo_id, "repository ID")
    return container.sync_service.list_pulls(
        db, parsed_id, current_user.id, state=state
    )


@router.post("/webhooks/github")
async def receive_github_webhook(
    request: Request,
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Receive HMAC-SHA256 verified GitHub webhooks with exact raw-byte signature verification."""
    raw_body = await request.body()
    event_type = request.headers.get("x-github-event")
    delivery_id = request.headers.get("x-github-delivery")
    signature_header = request.headers.get("x-hub-signature-256")
    status_code, payload = container.webhook_service.receive_github_webhook(
        db=db,
        raw_body=raw_body,
        event_type=event_type,
        delivery_id=delivery_id,
        signature_header=signature_header,
    )
    return JSONResponse(status_code=status_code, content=payload)


@router.post("/webhooks/simulate")
@router.post("/webhooks/github/simulate", include_in_schema=False)
def simulate_webhook(
    req: WebhookSimulateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Emit an internally signed GitHub webhook event for testing pipeline processing."""
    status_code, payload = container.webhook_service.simulate_webhook(
        db, current_user.id, req
    )
    return JSONResponse(status_code=status_code, content=payload)


@router.get("/webhooks/events", response_model=list[GitHubEventResponse])
def list_webhook_events(
    repo_id: int | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> list[GitHubEventResponse]:
    """List recent GitHub webhook deliveries accessible to the user."""
    return container.webhook_service.list_events(
        db, current_user.id, repo_id=repo_id, limit=limit
    )
