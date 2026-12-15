from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.cache import HybridCacheStore
from app.core.config import Settings
from app.core.database import DatabaseRuntime
from app.core.exceptions import NotFoundError
from app.github.ai_classifier import IssueAiClassifier
from app.github.sync_service import GitHubSyncService
from app.intelligence.inbox_scoring import InboxScoringService
from app.models.models import (
    GitHubEvent,
    Issue,
    JobRun,
    Notification,
    OrganizationMember,
    PullRequest,
    Repository,
)
from app.schemas.dtos import JobRunResponse, JobsListResponse, JobTriggerRequest
from app.workspace.service import WorkspaceService, invalidate_org_dashboard_caches

logger = logging.getLogger(__name__)


class BackgroundWorkerService:
    """AsyncIO background worker pool executing queued jobs with exponential backoff & DLQ."""

    QUEUE_NAME = "devnest:jobs:v1"

    def __init__(
        self,
        db_runtime: DatabaseRuntime,
        cache: HybridCacheStore,
        settings: Settings,
        sync_service: GitHubSyncService,
        ai_classifier: IssueAiClassifier,
        inbox_scoring: InboxScoringService,
        workspace_service: WorkspaceService,
    ) -> None:
        self._db_runtime = db_runtime
        self._cache = cache
        self._settings = settings
        self._sync = sync_service
        self._ai = ai_classifier
        self._inbox_scoring = inbox_scoring
        self._workspace = workspace_service

        self._stop_event: asyncio.Event | None = None
        self._tasks: list[asyncio.Task[None]] = []

    async def start(self) -> None:
        """Start worker polling and retry scheduler tasks when enabled in configuration."""
        if not self._settings.worker_enabled:
            logger.info("Background worker pool disabled via WORKER_ENABLED=false")
            return
        if self._tasks:
            return

        self._stop_event = asyncio.Event()
        self._tasks = [
            asyncio.create_task(self._worker_loop(), name="devnest-worker-loop"),
            asyncio.create_task(self._retry_loop(), name="devnest-retry-loop"),
        ]
        logger.info(
            "Started DevNest AsyncIO worker pool (concurrency=%s)",
            self._settings.worker_concurrency,
        )

    async def stop(self) -> None:
        """Gracefully cancel running worker tasks on application shutdown."""
        if self._stop_event is not None:
            self._stop_event.set()
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
        self._tasks.clear()

    async def _worker_loop(self) -> None:
        assert self._stop_event is not None
        while not self._stop_event.is_set():
            try:
                processed_any = False
                batch = max(1, self._settings.worker_concurrency)
                for _ in range(batch):
                    raw_id = await asyncio.to_thread(self._cache.dequeue, self.QUEUE_NAME)
                    if not raw_id:
                        break
                    processed_any = True
                    try:
                        job_id = int(str(raw_id).strip())
                    except ValueError:
                        continue
                    await asyncio.to_thread(self._process_job_in_new_session, job_id)
                if not processed_any:
                    try:
                        await asyncio.wait_for(self._stop_event.wait(), timeout=0.35)
                    except asyncio.TimeoutError:
                        pass
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Worker loop error: %s", exc)
                await asyncio.sleep(1.0)

    async def _retry_loop(self) -> None:
        assert self._stop_event is not None
        while not self._stop_event.is_set():
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=2.0)
            except asyncio.TimeoutError:
                pass
            if self._stop_event.is_set():
                break
            try:
                await asyncio.to_thread(self._poll_and_recover_jobs)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning("Retry loop error: %s", exc)

    def _poll_and_recover_jobs(self) -> None:
        now = datetime.now(timezone.utc)
        stale_cutoff = now - timedelta(seconds=15)
        queued_cutoff = now - timedelta(seconds=2)

        with self._db_runtime.session_factory() as db:
            due_jobs = list(
                db.scalars(
                    select(JobRun)
                    .where(
                        ((JobRun.status == "retrying") & (JobRun.next_retry_at <= now))
                        | ((JobRun.status == "queued") & (JobRun.created_at <= queued_cutoff))
                        | ((JobRun.status == "running") & (JobRun.started_at <= stale_cutoff))
                    )
                    .order_by(JobRun.id.asc())
                    .limit(20)
                ).all()
            )
            job_ids = [j.id for j in due_jobs]

        for jid in job_ids:
            self._process_job_in_new_session(jid)

    def _process_job_in_new_session(self, job_id: int) -> None:
        with self._db_runtime.session_factory() as db:
            self.process_job_by_id(db, job_id)

    def enqueue_job(
        self,
        db: Session,
        job_type: str,
        payload: dict[str, Any] | None = None,
        max_attempts: int = 3,
    ) -> JobRun:
        job = JobRun(
            job_type=job_type,
            payload=json.dumps(payload or {}),
            status="queued",
            attempts=0,
            max_attempts=max(1, max_attempts),
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        self._cache.enqueue(self.QUEUE_NAME, str(job.id))
        return job

    def list_jobs(
        self, db: Session, status: str | None = None, limit: int = 50
    ) -> JobsListResponse:
        safe_limit = min(200, max(1, limit))
        stmt = select(JobRun)
        if status and status.strip().lower() != "all":
            stmt = stmt.where(JobRun.status == status.strip().lower())
        rows = list(
            db.scalars(stmt.order_by(JobRun.id.desc()).limit(safe_limit)).all()
        )
        return JobsListResponse(items=[JobRunResponse.model_validate(r) for r in rows])

    def trigger_job(
        self, db: Session, current_user_id: int, req: JobTriggerRequest
    ) -> JobRunResponse:
        if req.repo_id is not None and req.repo_id > 0:
            self._sync.get_repository_for_user(db, req.repo_id, current_user_id)

        payload: dict[str, Any] = {"triggered_by": current_user_id}
        if req.repo_id is not None:
            payload["repo_id"] = req.repo_id
        if req.issue_id is not None:
            payload["issue_id"] = req.issue_id
        if req.simulate_fail:
            payload["simulate_fail"] = True

        job_type = (req.job_type or "github.reconcile").strip() or "github.reconcile"
        job = self.enqueue_job(db, job_type, payload)
        return JobRunResponse.model_validate(job)

    def retry_job(
        self, db: Session, job_id: int, current_user_id: int
    ) -> JobRunResponse:
        _ = current_user_id
        job = db.get(JobRun, job_id)
        if job is None:
            raise NotFoundError("Job not found")

        payload_dict: dict[str, Any] = {}
        if job.payload and job.payload.strip():
            try:
                loaded = json.loads(job.payload)
                if isinstance(loaded, dict):
                    payload_dict = loaded
            except json.JSONDecodeError:
                payload_dict = {}

        payload_dict.pop("simulate_fail", None)

        job.payload = json.dumps(payload_dict)
        job.status = "queued"
        job.attempts = 0
        job.error = ""
        job.next_retry_at = None
        job.finished_at = None
        db.commit()
        db.refresh(job)

        self._cache.enqueue(self.QUEUE_NAME, str(job.id))
        return JobRunResponse.model_validate(job)

    def process_job_by_id(self, db: Session, job_id: int) -> JobRun | None:
        """Execute a queued/retrying JobRun synchronously with backoff and DLQ handling."""
        job = db.get(JobRun, job_id)
        if job is None:
            return None
        if job.status in {"completed", "dead_letter"}:
            return job

        now = datetime.now(timezone.utc)
        job.status = "running"
        job.attempts = (job.attempts or 0) + 1
        job.started_at = now
        db.commit()

        payload: dict[str, Any] = {}
        if job.payload and job.payload.strip():
            try:
                loaded = json.loads(job.payload)
                if isinstance(loaded, dict):
                    payload = loaded
            except json.JSONDecodeError:
                payload = {}

        try:
            if payload.get("simulate_fail"):
                raise RuntimeError("Simulated worker failure triggered by payload flag")

            if job.job_type == "webhook.process_event":
                self.run_process_webhook_event(db, payload)
            elif job.job_type == "github.sync_repo":
                repo_id = int(payload.get("repo_id") or 0)
                if repo_id > 0:
                    self._sync.sync_repository_system(db, repo_id)
            elif job.job_type == "github.reconcile":
                self._run_reconcile_job(db, payload)
            elif job.job_type == "ai.classify_issue":
                self._run_classify_issue_job(db, payload)
            else:
                logger.debug("Completed generic job %s (%s)", job.id, job.job_type)

            job.status = "completed"
            job.error = ""
            job.next_retry_at = None
            job.finished_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(job)
            return job
        except Exception as exc:
            err_msg = str(exc)[:1000]
            fail_time = datetime.now(timezone.utc)
            max_att = job.max_attempts if job.max_attempts and job.max_attempts > 0 else 3
            job.error = err_msg
            if job.attempts >= max_att:
                job.status = "dead_letter"
                job.next_retry_at = None
                job.finished_at = fail_time
            else:
                backoff_seconds = 2 ** job.attempts
                job.status = "retrying"
                job.next_retry_at = fail_time + timedelta(seconds=backoff_seconds)
            db.commit()
            db.refresh(job)
            return job

    def _run_reconcile_job(self, db: Session, payload: dict[str, Any]) -> None:
        repo_id = int(payload.get("repo_id") or 0)
        if repo_id > 0:
            repos = [r for r in [db.get(Repository, repo_id)] if r is not None]
        else:
            repos = list(db.scalars(select(Repository)).all())

        affected_orgs: set[int] = set()
        for repo in repos:
            repo.open_issues_count = int(
                db.scalar(
                    select(func.count())
                    .select_from(Issue)
                    .where(Issue.repo_id == repo.id, Issue.state == "open")
                )
                or 0
            )
            repo.open_prs_count = int(
                db.scalar(
                    select(func.count())
                    .select_from(PullRequest)
                    .where(PullRequest.repo_id == repo.id, PullRequest.state == "open")
                )
                or 0
            )
            self._sync.rebuild_repo_daily_metrics(db, repo)
            affected_orgs.add(repo.org_id)

        db.commit()
        for org_id in affected_orgs:
            member_ids = list(
                db.scalars(
                    select(OrganizationMember.user_id).where(
                        OrganizationMember.org_id == org_id
                    )
                ).all()
            )
            for uid in member_ids:
                self._inbox_scoring.recompute_developer_inbox(db, uid, org_id)
            invalidate_org_dashboard_caches(db, self._cache, org_id)

    def _run_classify_issue_job(self, db: Session, payload: dict[str, Any]) -> None:
        issue_id = int(payload.get("issue_id") or 0)
        if issue_id <= 0:
            return
        issue = db.get(Issue, issue_id)
        if issue is None:
            return
        cat, prio, summary = self._ai.classify_issue_for_sync(
            issue.title, issue.body, issue.labels
        )
        issue.ai_category = cat
        issue.ai_priority = prio
        issue.ai_summary = summary
        issue.updated_at = datetime.now(timezone.utc)
        db.commit()

    def run_process_webhook_event(self, db: Session, payload: dict[str, Any]) -> None:
        """Process a persisted GitHubEvent, emit notifications, and refresh scores."""
        event_id = int(payload.get("event_id") or 0)
        event = db.get(GitHubEvent, event_id)
        if event is None:
            return

        body: dict[str, Any] = {}
        if event.payload_ref and event.payload_ref.strip():
            try:
                loaded = json.loads(event.payload_ref)
                if isinstance(loaded, dict):
                    body = loaded
            except json.JSONDecodeError:
                body = {}

        repo = db.get(Repository, event.repo_id) if event.repo_id else None
        repo_name = repo.full_name if repo else "workspace/repository"
        action = event.action or str(body.get("action") or "")

        notif_title = f"GitHub {event.event_type} event on {repo_name}"
        notif_type = "info"
        notif_link = repo.html_url if repo and repo.html_url else ""

        if event.event_type in {"pull_request", "merge_request"}:
            pr_data = (
                body.get("pull_request")
                or body.get("merge_request")
                or body.get("object_attributes")
            )
            prefix = "MR" if event.event_type == "merge_request" else "PR"
            pr_title = (
                str(pr_data.get("title") or "Pull Request")
                if isinstance(pr_data, dict)
                else "Pull Request"
            )
            notif_title = f"{prefix} {action or 'updated'}: {pr_title}"
            notif_type = "warning" if "fail" in pr_title.lower() else "pr"
            if repo is not None and isinstance(pr_data, dict):
                number = int(pr_data.get("number") or 0)
                if number > 0:
                    existing_pr = db.scalars(
                        select(PullRequest).where(
                            PullRequest.repo_id == repo.id,
                            PullRequest.number == number,
                        )
                    ).first()
                    state_val = str(pr_data.get("state") or "open").lower()
                    if pr_data.get("merged"):
                        state_val = "merged"
                    now = datetime.now(timezone.utc)
                    if existing_pr is None:
                        db.add(
                            PullRequest(
                                repo_id=repo.id,
                                github_id=int(pr_data.get("id") or (event.id * 1000 + number)),
                                number=number,
                                title=pr_title[:300],
                                body=str(pr_data.get("body") or ""),
                                state=state_val,
                                ci_state="failure" if "fail" in pr_title.lower() else "success",
                                opened_at=now,
                            )
                        )
                    else:
                        existing_pr.title = pr_title[:300]
                        existing_pr.state = state_val
                    db.flush()
                    repo.open_prs_count = int(
                        db.scalar(
                            select(func.count())
                            .select_from(PullRequest)
                            .where(
                                PullRequest.repo_id == repo.id,
                                PullRequest.state == "open",
                            )
                        )
                        or 0
                    )
        elif event.event_type == "issues":
            issue_data = body.get("issue")
            issue_title = (
                str(issue_data.get("title") or "Issue")
                if isinstance(issue_data, dict)
                else "Issue"
            )
            notif_title = f"Issue {action or 'updated'}: {issue_title}"
            notif_type = "issue"
            if repo is not None and isinstance(issue_data, dict):
                number = int(issue_data.get("number") or 0)
                if number > 0:
                    existing_issue = db.scalars(
                        select(Issue).where(
                            Issue.repo_id == repo.id, Issue.number == number
                        )
                    ).first()
                    issue_body = str(issue_data.get("body") or "")
                    cat, prio, summary = self._ai.classify_issue_for_sync(
                        issue_title, issue_body, ""
                    )
                    state_val = str(issue_data.get("state") or "open").lower()
                    now = datetime.now(timezone.utc)
                    if existing_issue is None:
                        db.add(
                            Issue(
                                repo_id=repo.id,
                                github_id=int(issue_data.get("id") or (event.id * 1000 + number)),
                                number=number,
                                title=issue_title[:300],
                                body=issue_body,
                                state=state_val,
                                ai_category=cat,
                                ai_priority=prio,
                                ai_summary=summary,
                                opened_at=now,
                            )
                        )
                    else:
                        existing_issue.title = issue_title[:300]
                        existing_issue.state = state_val
                    db.flush()
                    repo.open_issues_count = int(
                        db.scalar(
                            select(func.count())
                            .select_from(Issue)
                            .where(Issue.repo_id == repo.id, Issue.state == "open")
                        )
                        or 0
                    )
        elif event.event_type in {"workflow_run", "check_run"}:
            conclusion = str(
                (body.get("workflow_run") or {}).get("conclusion")
                or (body.get("check_run") or {}).get("conclusion")
                or ""
            ).lower()
            if conclusion in {"failure", "timed_out"}:
                notif_title = f"CI failure reported on {repo_name}"
                notif_type = "warning"
            else:
                notif_title = f"CI workflow {action or 'completed'} on {repo_name}"
        elif event.event_type == "push":
            notif_title = f"New commits pushed to {repo_name}"
            notif_type = "commit"

        recipient_ids: list[int] = []
        if repo is not None:
            recipient_ids = list(
                db.scalars(
                    select(OrganizationMember.user_id).where(
                        OrganizationMember.org_id == repo.org_id
                    )
                ).all()
            )
        if not recipient_ids:
            recipient_ids = list(
                db.scalars(
                    select(OrganizationMember.user_id)
                    .order_by(OrganizationMember.id.asc())
                    .limit(5)
                ).all()
            )

        for uid in recipient_ids:
            db.add(
                Notification(
                    user_id=uid,
                    event_id=event.id,
                    title=notif_title[:255],
                    message=f"Delivery {event.delivery_id} ({event.event_type}) processed.",
                    type=notif_type,
                    link=notif_link[:500],
                )
            )

        event.processed = True
        event.processed_at = datetime.now(timezone.utc)
        db.commit()

        if repo is not None:
            for uid in recipient_ids:
                self._inbox_scoring.recompute_developer_inbox(db, uid, repo.org_id)
            invalidate_org_dashboard_caches(db, self._cache, repo.org_id)
