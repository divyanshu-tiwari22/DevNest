from __future__ import annotations

import re
import threading
from datetime import datetime, timezone

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.cache import HybridCacheStore
from app.core.exceptions import (
    ConflictError,
    ForbiddenError,
    NotFoundError,
    UnprocessableEntityError,
)
from app.intelligence.inbox_scoring import InboxScoringService
from app.models.models import (
    InboxItem,
    Organization,
    OrganizationMember,
    Project,
    Repository,
    TaskItem,
    User,
)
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

VALID_ORG_ROLES = {"owner", "admin", "member", "viewer"}
VALID_TASK_STATUSES = {"todo", "in_progress", "done", "blocked"}
VALID_TASK_PRIORITIES = {"low", "medium", "high", "urgent"}
_SLUG_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def _slugify(raw: str) -> str:
    slug = _SLUG_NON_ALNUM.sub("-", (raw or "").strip().lower()).strip("-")
    return slug[:80] if slug else "workspace"


def _parse_optional_iso_datetime(raw: str | None) -> datetime | None:
    if raw is None:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError as exc:
        raise UnprocessableEntityError("due_at: Enter a valid ISO-8601 timestamp") from exc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def invalidate_org_dashboard_caches(
    db: Session, cache: HybridCacheStore | None, org_id: int
) -> None:
    """Invalidate cached dashboard entries for every member of an organization."""
    if cache is None:
        return
    member_user_ids = list(
        db.scalars(
            select(OrganizationMember.user_id).where(OrganizationMember.org_id == org_id)
        ).all()
    )
    if not member_user_ids:
        cache.invalidate_prefix("dashboard:")
        return
    for uid in member_user_ids:
        cache.invalidate_prefix(f"dashboard:{uid}:")


class WorkspaceService:
    """Manages organizations, memberships, RBAC enforcement, and projects."""

    def __init__(self, cache: HybridCacheStore | None = None) -> None:
        self._cache = cache
        self._locks_guard = threading.Lock()
        self._user_locks: dict[int, threading.RLock] = {}

    def _lock_for_user(self, user_id: int) -> threading.RLock:
        with self._locks_guard:
            lock = self._user_locks.get(user_id)
            if lock is None:
                lock = threading.RLock()
                self._user_locks[user_id] = lock
            return lock

    def ensure_user_workspace(self, db: Session, user: User) -> Organization:
        """Guarantee that the given user owns or belongs to at least one workspace."""
        with self._lock_for_user(user.id):
            existing_member = db.scalars(
                select(OrganizationMember)
                .where(OrganizationMember.user_id == user.id)
                .order_by(OrganizationMember.id.asc())
            ).first()
            if existing_member is not None:
                org = db.get(Organization, existing_member.org_id)
                if org is not None:
                    self._ensure_default_project(db, org.id)
                    return org

            display = (user.name or "").strip() or user.username
            org_name = f"{display}'s Workspace"[:120]
            base_slug = _slugify(f"{user.username}-workspace-{user.id}")
            slug = self._unique_slug(db, base_slug)

            org = Organization(
                name=org_name,
                slug=slug,
                description="Personal DevNest engineering workspace",
            )
            db.add(org)
            db.flush()

            db.add(
                OrganizationMember(
                    org_id=org.id,
                    user_id=user.id,
                    role="owner",
                )
            )
            self._ensure_default_project(db, org.id)
            db.commit()
            db.refresh(org)
            return org

    def _ensure_default_project(self, db: Session, org_id: int) -> None:
        existing_project = db.scalars(
            select(Project.id).where(Project.org_id == org_id).limit(1)
        ).first()
        if existing_project is None:
            db.add(
                Project(
                    org_id=org_id,
                    name="Core Platform",
                    description="Default engineering project for connected repositories and tasks.",
                    status="active",
                )
            )
            db.flush()

    def _unique_slug(self, db: Session, base_slug: str) -> str:
        candidate = base_slug[:110]
        suffix = 0
        while (
            db.scalars(select(Organization.id).where(Organization.slug == candidate)).first()
            is not None
        ):
            suffix += 1
            candidate = f"{base_slug[:96]}-{suffix}"
        return candidate

    def get_organization_or_404(self, db: Session, org_id: int) -> Organization:
        org = db.get(Organization, org_id)
        if org is None:
            raise NotFoundError("Organization not found")
        return org

    def require_membership(
        self, db: Session, org_id: int, user_id: int
    ) -> OrganizationMember:
        """Require user membership in an existing organization, raising 404 or 403."""
        self.get_organization_or_404(db, org_id)
        member = db.scalars(
            select(OrganizationMember).where(
                OrganizationMember.org_id == org_id,
                OrganizationMember.user_id == user_id,
            )
        ).first()
        if member is None:
            raise NotFoundError("Organization not found")
        return member

    def require_membership_forbidden(
        self, db: Session, org_id: int, user_id: int
    ) -> OrganizationMember:
        """Require user membership in an organization, explicitly raising 403 for non-members."""
        self.get_organization_or_404(db, org_id)
        member = db.scalars(
            select(OrganizationMember).where(
                OrganizationMember.org_id == org_id,
                OrganizationMember.user_id == user_id,
            )
        ).first()
        if member is None:
            raise ForbiddenError("You do not have access to this organization")
        return member

    def require_admin_or_owner(
        self, db: Session, org_id: int, user_id: int
    ) -> OrganizationMember:
        """Require owner or admin RBAC privileges in an organization."""
        member = self.require_membership_forbidden(db, org_id, user_id)
        if (member.role or "").lower() not in {"owner", "admin"}:
            raise ForbiddenError("Owner or admin role required for this action")
        return member

    def to_organization_response(
        self, db: Session, org: Organization, role: str
    ) -> OrganizationResponse:
        member_count = int(
            db.scalar(
                select(func.count())
                .select_from(OrganizationMember)
                .where(OrganizationMember.org_id == org.id)
            )
            or 0
        )
        repo_count = int(
            db.scalar(
                select(func.count())
                .select_from(Repository)
                .where(Repository.org_id == org.id)
            )
            or 0
        )
        return OrganizationResponse(
            id=org.id,
            name=org.name,
            slug=org.slug,
            description=org.description or "",
            role=role or "member",
            member_count=member_count,
            repo_count=repo_count,
            created_at=org.created_at,
        )

    def list_user_organizations(
        self, db: Session, user: User
    ) -> list[OrganizationResponse]:
        memberships = list(
            db.scalars(
                select(OrganizationMember)
                .where(OrganizationMember.user_id == user.id)
                .order_by(OrganizationMember.id.asc())
            ).all()
        )
        if not memberships:
            self.ensure_user_workspace(db, user)
            memberships = list(
                db.scalars(
                    select(OrganizationMember)
                    .where(OrganizationMember.user_id == user.id)
                    .order_by(OrganizationMember.id.asc())
                ).all()
            )

        results: list[OrganizationResponse] = []
        for membership in memberships:
            org = db.get(Organization, membership.org_id)
            if org is not None:
                results.append(self.to_organization_response(db, org, membership.role))
        return results

    def create_organization(
        self, db: Session, user: User, req: OrganizationCreateRequest
    ) -> OrganizationResponse:
        name = req.name.strip()
        slug = self._unique_slug(db, _slugify(name))
        org = Organization(
            name=name,
            slug=slug,
            description=(req.description or "").strip(),
        )
        db.add(org)
        db.flush()

        db.add(
            OrganizationMember(
                org_id=org.id,
                user_id=user.id,
                role="owner",
            )
        )
        self._ensure_default_project(db, org.id)
        db.commit()
        db.refresh(org)

        if self._cache is not None:
            self._cache.invalidate_prefix(f"dashboard:{user.id}:")
        return self.to_organization_response(db, org, "owner")

    def get_organization(
        self, db: Session, org_id: int, user_id: int
    ) -> OrganizationResponse:
        member = self.require_membership_forbidden(db, org_id, user_id)
        org = self.get_organization_or_404(db, org_id)
        return self.to_organization_response(db, org, member.role)

    def list_members(
        self, db: Session, org_id: int, current_user_id: int
    ) -> list[MemberResponse]:
        self.require_membership_forbidden(db, org_id, current_user_id)
        members = list(
            db.scalars(
                select(OrganizationMember)
                .where(OrganizationMember.org_id == org_id)
                .order_by(OrganizationMember.id.asc())
            ).all()
        )
        user_ids = [m.user_id for m in members]
        users = (
            list(db.scalars(select(User).where(User.id.in_(user_ids))).all())
            if user_ids
            else []
        )
        user_map = {u.id: u for u in users}

        items: list[MemberResponse] = []
        for member in members:
            u = user_map.get(member.user_id)
            items.append(
                MemberResponse(
                    id=member.id,
                    user_id=member.user_id,
                    username=u.username if u else "",
                    email=u.email if u else "",
                    name=(u.name or "") if u else "",
                    role=member.role,
                    created_at=member.created_at,
                )
            )
        return items

    def add_member(
        self,
        db: Session,
        org_id: int,
        current_user_id: int,
        req: AddMemberRequest,
    ) -> MemberResponse:
        self.require_admin_or_owner(db, org_id, current_user_id)
        role = (req.role or "member").strip().lower()
        if role not in VALID_ORG_ROLES:
            raise UnprocessableEntityError(
                "role: Role must be one of owner, admin, member, viewer"
            )

        identifier = req.username.strip()
        target_user = db.scalars(
            select(User).where(
                (User.username == identifier) | (User.email == identifier.lower())
            )
        ).first()
        if target_user is None:
            raise NotFoundError("Target user not found")

        existing = db.scalars(
            select(OrganizationMember).where(
                OrganizationMember.org_id == org_id,
                OrganizationMember.user_id == target_user.id,
            )
        ).first()
        if existing is not None:
            raise ConflictError("User is already a member of this organization")

        member = OrganizationMember(
            org_id=org_id,
            user_id=target_user.id,
            role=role,
        )
        db.add(member)
        db.commit()
        db.refresh(member)

        if self._cache is not None:
            self._cache.invalidate_prefix(f"dashboard:{target_user.id}:")
            self._cache.invalidate_prefix(f"dashboard:{current_user_id}:")

        return MemberResponse(
            id=member.id,
            user_id=member.user_id,
            username=target_user.username,
            email=target_user.email,
            name=target_user.name or "",
            role=member.role,
            created_at=member.created_at,
        )

    def list_projects(
        self, db: Session, org_id: int | None, current_user_id: int
    ) -> list[ProjectResponse]:
        if org_id is not None:
            self.require_membership_forbidden(db, org_id, current_user_id)
            projects = list(
                db.scalars(
                    select(Project)
                    .where(Project.org_id == org_id)
                    .order_by(Project.id.asc())
                ).all()
            )
        else:
            org_ids = list(
                db.scalars(
                    select(OrganizationMember.org_id).where(
                        OrganizationMember.user_id == current_user_id
                    )
                ).all()
            )
            if not org_ids:
                return []
            projects = list(
                db.scalars(
                    select(Project)
                    .where(Project.org_id.in_(org_ids))
                    .order_by(Project.id.asc())
                ).all()
            )
        return [ProjectResponse.model_validate(p) for p in projects]

    def create_project(
        self, db: Session, current_user_id: int, req: ProjectCreateRequest
    ) -> ProjectResponse:
        self.require_membership_forbidden(db, req.org_id, current_user_id)
        project = Project(
            org_id=req.org_id,
            name=req.name.strip(),
            description=(req.description or "").strip(),
            status="active",
        )
        db.add(project)
        db.commit()
        db.refresh(project)
        return ProjectResponse.model_validate(project)


class TaskService:
    """Manages actionable workspace tasks synced with Priority Inbox scoring."""

    def __init__(
        self,
        workspace_service: WorkspaceService,
        inbox_scoring: InboxScoringService,
        cache: HybridCacheStore | None = None,
    ) -> None:
        self._workspace = workspace_service
        self._inbox_scoring = inbox_scoring
        self._cache = cache

    def list_tasks(
        self,
        db: Session,
        current_user_id: int,
        org_id: int | None = None,
        status: str | None = None,
    ) -> list[TaskResponse]:
        stmt = select(TaskItem)
        if org_id is not None:
            self._workspace.require_membership_forbidden(db, org_id, current_user_id)
            stmt = stmt.where(TaskItem.org_id == org_id)
        else:
            org_ids = list(
                db.scalars(
                    select(OrganizationMember.org_id).where(
                        OrganizationMember.user_id == current_user_id
                    )
                ).all()
            )
            if not org_ids:
                return []
            stmt = stmt.where(TaskItem.org_id.in_(org_ids))

        if status and status.strip().lower() != "all":
            stmt = stmt.where(TaskItem.status == status.strip().lower())

        tasks = list(db.scalars(stmt.order_by(TaskItem.id.desc())).all())
        return [TaskResponse.model_validate(t) for t in tasks]

    def create_task(
        self, db: Session, current_user_id: int, req: TaskCreateRequest
    ) -> TaskResponse:
        self._workspace.require_membership_forbidden(db, req.org_id, current_user_id)

        status = (req.status or "todo").strip().lower()
        if status not in VALID_TASK_STATUSES:
            raise UnprocessableEntityError(
                "status: Status must be one of todo, in_progress, done, blocked"
            )
        priority = (req.priority or "medium").strip().lower()
        if priority not in VALID_TASK_PRIORITIES:
            raise UnprocessableEntityError(
                "priority: Priority must be one of low, medium, high, urgent"
            )

        if req.project_id is not None:
            project = db.get(Project, req.project_id)
            if project is None or project.org_id != req.org_id:
                raise NotFoundError("Project not found in organization")

        assignee_id = req.assignee_id if req.assignee_id is not None else current_user_id
        due_at = _parse_optional_iso_datetime(req.due_at)

        task = TaskItem(
            org_id=req.org_id,
            project_id=req.project_id,
            assignee_id=assignee_id,
            title=req.title.strip(),
            description=(req.description or "").strip(),
            status=status,
            priority=priority,
            due_at=due_at,
        )
        db.add(task)
        db.commit()
        db.refresh(task)

        self._inbox_scoring.recompute_developer_inbox(db, current_user_id, req.org_id)
        invalidate_org_dashboard_caches(db, self._cache, req.org_id)
        return TaskResponse.model_validate(task)

    def update_task(
        self,
        db: Session,
        task_id: int,
        current_user_id: int,
        req: TaskUpdateRequest,
    ) -> TaskResponse:
        task = db.get(TaskItem, task_id)
        if task is None:
            raise NotFoundError("Task not found")
        self._workspace.require_membership_forbidden(db, task.org_id, current_user_id)

        if req.title is not None:
            cleaned_title = req.title.strip()
            if not cleaned_title:
                raise UnprocessableEntityError("title: Task title cannot be empty")
            task.title = cleaned_title
        if req.description is not None:
            task.description = req.description.strip()
        if req.status is not None:
            cleaned_status = req.status.strip().lower()
            if cleaned_status not in VALID_TASK_STATUSES:
                raise UnprocessableEntityError(
                    "status: Status must be one of todo, in_progress, done, blocked"
                )
            task.status = cleaned_status
        if req.priority is not None:
            cleaned_priority = req.priority.strip().lower()
            if cleaned_priority not in VALID_TASK_PRIORITIES:
                raise UnprocessableEntityError(
                    "priority: Priority must be one of low, medium, high, urgent"
                )
            task.priority = cleaned_priority
        if req.project_id is not None:
            project = db.get(Project, req.project_id)
            if project is None or project.org_id != task.org_id:
                raise NotFoundError("Project not found in organization")
            task.project_id = req.project_id
        if req.assignee_id is not None:
            task.assignee_id = req.assignee_id
        if req.due_at is not None:
            task.due_at = _parse_optional_iso_datetime(req.due_at)

        task.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(task)

        self._inbox_scoring.recompute_developer_inbox(db, current_user_id, task.org_id)
        invalidate_org_dashboard_caches(db, self._cache, task.org_id)
        return TaskResponse.model_validate(task)

    def delete_task(
        self, db: Session, task_id: int, current_user_id: int
    ) -> dict[str, object]:
        task = db.get(TaskItem, task_id)
        if task is None:
            raise NotFoundError("Task not found")
        self._workspace.require_membership_forbidden(db, task.org_id, current_user_id)

        org_id = task.org_id
        db.execute(
            delete(InboxItem).where(
                InboxItem.ref_type == "task", InboxItem.ref_id == task_id
            )
        )
        db.delete(task)
        db.commit()

        self._inbox_scoring.recompute_developer_inbox(db, current_user_id, org_id)
        invalidate_org_dashboard_caches(db, self._cache, org_id)
        return {"deleted": True, "id": task_id}
