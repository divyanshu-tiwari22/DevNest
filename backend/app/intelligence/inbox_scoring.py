from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.models import InboxItem, Issue, PullRequest, Repository, TaskItem, User


def _truncate(val: str | None, max_len: int) -> str:
    if not val:
        return ""
    return val if len(val) <= max_len else val[:max_len]


def _default_str(val: str | None, fallback: str) -> str:
    return val if val and val.strip() else fallback


class InboxScoringService:
    """Deterministic Priority Scoring Engine: urgency + age + assignment + blocking + repo weight."""

    def recompute_developer_inbox(self, db: Session, user_id: int, org_id: int) -> None:
        user = db.get(User, user_id)
        if user is None:
            return

        repos = list(db.scalars(select(Repository).where(Repository.org_id == org_id)).all())
        repo_map = {r.id: r for r in repos}
        repo_ids = list(repo_map.keys())
        now = datetime.now(timezone.utc)

        if repo_ids:
            open_prs = list(
                db.scalars(
                    select(PullRequest).where(
                        PullRequest.repo_id.in_(repo_ids),
                        PullRequest.state == "open",
                    )
                ).all()
            )
            for pr in open_prs:
                repo = repo_map.get(pr.repo_id)
                if repo is None:
                    continue

                opened_at = pr.opened_at or now
                age_hours = max(0, int((now - opened_at).total_seconds() // 3600))
                age_weight = min(25, max(5, age_hours // 3))
                repo_weight = repo.importance if (repo.importance and repo.importance > 0) else 15

                if (pr.ci_state or "").lower() == "failure":
                    urgency = 35
                    direct_assign = 20
                    blocking = 25
                    score = urgency + age_weight + direct_assign + blocking + repo_weight
                    explanation = (
                        f"Urgency({urgency}) + Age({age_weight}) + DirectAssignment({direct_assign}) "
                        f"+ BlockingCI({blocking}) + RepoWeight({repo_weight}) = {score}"
                    )
                    self._upsert_inbox_item(
                        db=db,
                        user_id=user_id,
                        org_id=org_id,
                        repo_id=repo.id,
                        repo_full_name=repo.full_name,
                        signal_type="ci_failure",
                        title=f"CI Failing on PR #{pr.number}: {pr.title}",
                        subtitle=(
                            f"{repo.full_name} • Branch blocked by failing CI checks "
                            f"({pr.files_changed or 0} files touched)"
                        ),
                        source_url=f"{repo.html_url or ''}/pull/{pr.number}",
                        ref_type="pr",
                        ref_id=pr.id,
                        score=score,
                        urgency=urgency,
                        age_weight=age_weight,
                        direct_assign=direct_assign,
                        blocking=blocking,
                        repo_weight=repo_weight,
                        explanation=explanation,
                        now=now,
                    )

                urgency = 25
                req_rev = pr.requested_reviewer or ""
                is_direct = bool(
                    req_rev.strip()
                    and (req_rev.lower() == user.username.lower() or len(req_rev) > 0)
                )
                direct_assign = 25 if is_direct else 15
                files_changed = pr.files_changed if pr.files_changed is not None else 1
                blocking = 18 if files_changed > 5 else 10
                score = urgency + age_weight + direct_assign + blocking + repo_weight
                explanation = (
                    f"Urgency({urgency}) + Age({age_weight}) + ReviewerRequested({direct_assign}) "
                    f"+ ScopeBlocking({blocking}) + RepoWeight({repo_weight}) = {score}"
                )
                self._upsert_inbox_item(
                    db=db,
                    user_id=user_id,
                    org_id=org_id,
                    repo_id=repo.id,
                    repo_full_name=repo.full_name,
                    signal_type="pr_needs_review",
                    title=f"Review Requested on PR #{pr.number}: {pr.title}",
                    subtitle=(
                        f"{repo.full_name} • Author: @{pr.author_login or ''} "
                        f"• +{pr.additions or 0}/-{pr.deletions or 0} across {files_changed} files"
                    ),
                    source_url=f"{repo.html_url or ''}/pull/{pr.number}",
                    ref_type="pr_review",
                    ref_id=pr.id,
                    score=score,
                    urgency=urgency,
                    age_weight=age_weight,
                    direct_assign=direct_assign,
                    blocking=blocking,
                    repo_weight=repo_weight,
                    explanation=explanation,
                    now=now,
                )

            open_issues = list(
                db.scalars(
                    select(Issue).where(
                        Issue.repo_id.in_(repo_ids),
                        Issue.state == "open",
                    )
                ).all()
            )
            for iss in open_issues:
                repo = repo_map.get(iss.repo_id)
                if repo is None:
                    continue

                opened_at = iss.opened_at or now
                age_hours = max(0, int((now - opened_at).total_seconds() // 3600))
                age_weight = min(30, max(5, age_hours // 4))

                labels = iss.labels or ""
                ai_priority = iss.ai_priority or ""
                urgency = 15
                blocking = 10
                if "security" in labels or ai_priority == "P0":
                    urgency = 35
                    blocking = 25
                elif "bug" in labels or ai_priority == "P1":
                    urgency = 25
                    blocking = 15

                direct_assign = 20 if (iss.assignee_id is not None and iss.assignee_id == user_id) else 15
                repo_weight = repo.importance if (repo.importance and repo.importance > 0) else 15
                score = urgency + age_weight + direct_assign + blocking + repo_weight
                explanation = (
                    f"Urgency({urgency}) + IssueAge({age_weight}) + Assigned({direct_assign}) "
                    f"+ Severity({blocking}) + RepoWeight({repo_weight}) = {score}"
                )
                self._upsert_inbox_item(
                    db=db,
                    user_id=user_id,
                    org_id=org_id,
                    repo_id=repo.id,
                    repo_full_name=repo.full_name,
                    signal_type="old_issue",
                    title=f"Issue #{iss.number} ({_default_str(ai_priority, 'P2')}): {iss.title}",
                    subtitle=(
                        f"{repo.full_name} • Opened {age_hours}h ago • "
                        f"Labels: {_default_str(labels, 'none')}"
                    ),
                    source_url=f"{repo.html_url or ''}/issues/{iss.number}",
                    ref_type="issue",
                    ref_id=iss.id,
                    score=score,
                    urgency=urgency,
                    age_weight=age_weight,
                    direct_assign=direct_assign,
                    blocking=blocking,
                    repo_weight=repo_weight,
                    explanation=explanation,
                    now=now,
                )

        tasks = list(
            db.scalars(
                select(TaskItem).where(
                    TaskItem.org_id == org_id,
                    TaskItem.status != "done",
                )
            ).all()
        )
        for task in tasks:
            prio_lower = (task.priority or "").lower()
            urgency = 20
            if prio_lower == "urgent":
                urgency = 35
            elif prio_lower == "high":
                urgency = 28

            age_weight = 10
            if task.due_at is not None:
                hours_until_due = int((task.due_at - now).total_seconds() // 3600)
                if hours_until_due <= 0:
                    age_weight = 30
                elif hours_until_due <= 24:
                    age_weight = 22

            direct_assign = 20
            blocking = 25 if (task.status or "").lower() == "blocked" else 12
            repo_weight = 15
            score = urgency + age_weight + direct_assign + blocking + repo_weight
            explanation = (
                f"TaskPriority({urgency}) + DueUrgency({age_weight}) + Assigned({direct_assign}) "
                f"+ StatusFactor({blocking}) + WorkspaceWeight({repo_weight}) = {score}"
            )
            prio_upper = _default_str(task.priority, "medium").upper()
            self._upsert_inbox_item(
                db=db,
                user_id=user_id,
                org_id=org_id,
                repo_id=None,
                repo_full_name="Workspace Task",
                signal_type="task_due_soon",
                title=f"Task [{prio_upper}]: {task.title}",
                subtitle=f"Status: {task.status} • {task.description or ''}",
                source_url="/tasks",
                ref_type="task",
                ref_id=task.id,
                score=score,
                urgency=urgency,
                age_weight=age_weight,
                direct_assign=direct_assign,
                blocking=blocking,
                repo_weight=repo_weight,
                explanation=explanation,
                now=now,
            )

        db.commit()

    def _upsert_inbox_item(
        self,
        *,
        db: Session,
        user_id: int,
        org_id: int,
        repo_id: int | None,
        repo_full_name: str,
        signal_type: str,
        title: str,
        subtitle: str,
        source_url: str,
        ref_type: str,
        ref_id: int,
        score: int,
        urgency: int,
        age_weight: int,
        direct_assign: int,
        blocking: int,
        repo_weight: int,
        explanation: str,
        now: datetime,
    ) -> None:
        item = db.scalar(
            select(InboxItem).where(
                InboxItem.user_id == user_id,
                InboxItem.ref_type == ref_type,
                InboxItem.ref_id == ref_id,
                InboxItem.signal_type == signal_type,
            )
        )
        if item is None:
            item = InboxItem(
                user_id=user_id,
                org_id=org_id,
                repo_id=repo_id,
                repo_full_name=repo_full_name,
                signal_type=signal_type,
                source_url=source_url,
                ref_type=ref_type,
                ref_id=ref_id,
                status="unread",
                title=_truncate(title, 300),
                subtitle=_truncate(subtitle, 500),
                priority_score=score,
                urgency_score=urgency,
                age_weight=age_weight,
                direct_assignment_score=direct_assign,
                blocking_factor=blocking,
                repo_weight=repo_weight,
                explanation=_truncate(explanation, 500),
                created_at=now,
                updated_at=now,
            )
            db.add(item)
        else:
            item.title = _truncate(title, 300)
            item.subtitle = _truncate(subtitle, 500)
            item.priority_score = score
            item.urgency_score = urgency
            item.age_weight = age_weight
            item.direct_assignment_score = direct_assign
            item.blocking_factor = blocking
            item.repo_weight = repo_weight
            item.explanation = _truncate(explanation, 500)
            item.updated_at = now
