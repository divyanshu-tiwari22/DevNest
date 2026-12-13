from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.container import AppContainer, get_container, get_current_user, get_db
from app.core.validation import parse_positive_id
from app.models.models import User
from app.schemas.dtos import (
    AddMemberRequest,
    MemberResponse,
    OrganizationCreateRequest,
    OrganizationResponse,
    ProjectCreateRequest,
    ProjectResponse,
    TaskCreateRequest,
    TaskResponse,
    TaskUpdateRequest,
)

router = APIRouter(tags=["Workspace & Tasks"])


@router.get("/organizations", response_model=list[OrganizationResponse])
def list_organizations(
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> list[OrganizationResponse]:
    """List organizations the current user belongs to (auto-bootstraps default workspace)."""
    return container.workspace_service.list_user_organizations(db, current_user)


@router.post("/organizations", response_model=OrganizationResponse, status_code=201)
def create_organization(
    req: OrganizationCreateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> OrganizationResponse:
    """Create a new workspace organization owned by the current user."""
    return container.workspace_service.create_organization(db, current_user, req)


@router.get("/organizations/{org_id}/members", response_model=list[MemberResponse])
def list_organization_members(
    org_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> list[MemberResponse]:
    """List RBAC members in an organization."""
    parsed_org_id = parse_positive_id(org_id, "organization ID")
    return container.workspace_service.list_members(db, parsed_org_id, current_user.id)


@router.post(
    "/organizations/{org_id}/members", response_model=MemberResponse, status_code=201
)
def add_organization_member(
    org_id: str,
    req: AddMemberRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> MemberResponse:
    """Invite/add a user into an organization (owner or admin role required)."""
    parsed_org_id = parse_positive_id(org_id, "organization ID")
    return container.workspace_service.add_member(
        db, parsed_org_id, current_user.id, req
    )


@router.get("/projects", response_model=list[ProjectResponse])
def list_projects(
    org_id: int | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> list[ProjectResponse]:
    """List projects filtered optionally by organization."""
    return container.workspace_service.list_projects(db, org_id, current_user.id)


@router.post("/projects", response_model=ProjectResponse, status_code=201)
def create_project(
    req: ProjectCreateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Create a new project within an organization."""
    return container.workspace_service.create_project(db, current_user.id, req)


@router.get("/tasks", response_model=list[TaskResponse])
def list_tasks(
    org_id: int | None = Query(default=None),
    status: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> list[TaskResponse]:
    """List workspace tasks scoped by organization and optional status."""
    return container.task_service.list_tasks(
        db, current_user.id, org_id=org_id, status=status
    )


@router.post("/tasks", response_model=TaskResponse, status_code=201)
def create_task(
    req: TaskCreateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> TaskResponse:
    """Create an actionable workspace task and recompute Priority Inbox."""
    return container.task_service.create_task(db, current_user.id, req)


@router.patch("/tasks/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: str,
    req: TaskUpdateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> TaskResponse:
    """Update task fields and recompute Priority Inbox."""
    parsed_id = parse_positive_id(task_id, "task ID")
    return container.task_service.update_task(db, parsed_id, current_user.id, req)


@router.delete("/tasks/{task_id}")
def delete_task(
    task_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Delete a workspace task and clean up inbox references."""
    parsed_id = parse_positive_id(task_id, "task ID")
    return container.task_service.delete_task(db, parsed_id, current_user.id)
