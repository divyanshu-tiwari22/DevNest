from __future__ import annotations

import json
import uuid
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import BadRequestError, UnauthorizedError
from app.core.security import compute_webhook_signature, verify_webhook_signature
from app.github.sync_service import GitHubSyncService
from app.intelligence.worker import BackgroundWorkerService
from app.models.models import GitHubEvent, OrganizationMember, Repository
from app.schemas.dtos import GitHubEventResponse, WebhookSimulateRequest


class WebhookService:
    """Handles HMAC-SHA256 verified GitHub webhooks, idempotency, and event history."""

    def __init__(
        self,
        settings: Settings,
        sync_service: GitHubSyncService,
        worker_service: BackgroundWorkerService,
    ) -> None:
        self._settings = settings
        self._sync = sync_service
        self._worker = worker_service

    def receive_github_webhook(
        self,
        db: Session,
        raw_body: bytes,
        event_type: str | None,
        delivery_id: str | None,
        signature_header: str | None,
    ) -> tuple[int, dict[str, Any]]:
        """Validate HMAC signature & delivery_id idempotency, then persist and queue event."""
        if not raw_body:
            raise BadRequestError("Empty webhook payload")

        if not verify_webhook_signature(
            raw_body, signature_header, self._settings.github_webhook_secret
        ):
            raise UnauthorizedError("Invalid X-Hub-Signature-256 signature")

        clean_event = (event_type or "").strip()
        clean_delivery = (delivery_id or "").strip()
        if not clean_event or not clean_delivery:
            raise BadRequestError(
                "Missing required X-GitHub-Event or X-GitHub-Delivery header"
            )

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise BadRequestError("Invalid JSON webhook payload") from exc

        if not isinstance(payload, dict):
            raise BadRequestError("Webhook payload must be a JSON object")

        existing = db.scalars(
            select(GitHubEvent).where(GitHubEvent.delivery_id == clean_delivery)
        ).first()
        if existing is not None:
            return 200, {
                "status": "duplicate_ignored",
                "idempotent": True,
                "delivery_id": clean_delivery,
                "event_id": existing.id,
            }

        repo_id = 0
        repo_meta = payload.get("repository")
        if isinstance(repo_meta, dict):
            gh_id = repo_meta.get("id")
            full_name = str(repo_meta.get("full_name") or "").strip()
            repo = None
            if gh_id:
                try:
                    repo = db.scalars(
                        select(Repository).where(Repository.github_id == int(gh_id))
                    ).first()
                except (ValueError, TypeError):
                    repo = None
            if repo is None and full_name:
                repo = db.scalars(
                    select(Repository).where(Repository.full_name == full_name)
                ).first()
            if repo is not None:
                repo_id = repo.id

        event = GitHubEvent(
            repo_id=repo_id,
            event_type=clean_event[:80],
            delivery_id=clean_delivery[:120],
            action=str(payload.get("action") or "")[:80],
            payload_ref=json.dumps(payload)[:10000],
            processed=False,
        )
        db.add(event)
        db.commit()
        db.refresh(event)

        job = self._worker.enqueue_job(
            db,
            "webhook.process_event",
            {
                "event_id": event.id,
                "repo_id": repo_id,
                "event_type": clean_event,
            },
        )
        return 202, {
            "status": "accepted",
            "idempotent": False,
            "delivery_id": clean_delivery,
            "event_id": event.id,
            "job_id": job.id,
        }

    def simulate_webhook(
        self,
        db: Session,
        current_user_id: int,
        req: WebhookSimulateRequest,
    ) -> tuple[int, dict[str, Any]]:
        """Dispatch a signed internal GitHub webhook payload for pipeline demonstration."""
        repo: Repository | None = None
        if req.repo_id and req.repo_id > 0:
            repo = self._sync.get_repository_for_user(db, req.repo_id, current_user_id)
        else:
            org_ids = list(
                db.scalars(
                    select(OrganizationMember.org_id).where(
                        OrganizationMember.user_id == current_user_id
                    )
                ).all()
            )
            if org_ids:
                repo = db.scalars(
                    select(Repository)
                    .where(Repository.org_id.in_(org_ids))
                    .order_by(Repository.id.desc())
                ).first()

        repo_id = repo.id if repo else 0
        repo_payload = {
            "id": repo.github_id if repo else 999999,
            "full_name": repo.full_name if repo else "devnest/sample-service",
        }
        event_type = req.event_type.strip()
        action = (req.action or "opened").strip()
        title = (req.title or f"Simulated {event_type} event").strip()

        payload: dict[str, Any] = {
            "action": action,
            "repository": repo_payload,
        }
        if event_type == "pull_request":
            payload["pull_request"] = {
                "number": 900 + (repo_id % 90),
                "title": title,
                "state": "open",
            }
        elif event_type == "issues":
            payload["issue"] = {
                "number": 800 + (repo_id % 90),
                "title": title,
                "state": "open",
                "body": f"Simulated issue payload for {title}",
            }
        elif event_type in {"workflow_run", "check_run"}:
            payload["workflow_run"] = {
                "name": "CI Pipeline",
                "conclusion": "failure" if "fail" in title.lower() else "success",
            }

        delivery_id = f"sim-{uuid.uuid4().hex[:16]}"
        if req.duplicate:
            last_event = db.scalars(
                select(GitHubEvent)
                .where(
                    GitHubEvent.repo_id == repo_id,
                    GitHubEvent.event_type == event_type,
                )
                .order_by(GitHubEvent.id.desc())
            ).first()
            if last_event is not None:
                delivery_id = last_event.delivery_id

        raw_body = json.dumps(payload).encode("utf-8")
        sig = compute_webhook_signature(
            raw_body, self._settings.github_webhook_secret
        )
        status_code, result = self.receive_github_webhook(
            db=db,
            raw_body=raw_body,
            event_type=event_type,
            delivery_id=delivery_id,
            signature_header=sig,
        )
        result["signature"] = sig
        if result.get("idempotent"):
            result["message"] = (
                f"Duplicate delivery {result.get('delivery_id')} ignored cleanly (idempotent)"
            )
        else:
            result["message"] = (
                f"Simulated {event_type} webhook accepted (delivery {result.get('delivery_id')})"
            )
        return status_code, result

    def list_events(
        self,
        db: Session,
        current_user_id: int,
        repo_id: int | None = None,
        limit: int = 30,
    ) -> list[GitHubEventResponse]:
        safe_limit = min(100, max(1, limit))
        if repo_id is not None and repo_id > 0:
            self._sync.get_repository_for_user(db, repo_id, current_user_id)
            stmt = select(GitHubEvent).where(GitHubEvent.repo_id == repo_id)
        else:
            org_ids = list(
                db.scalars(
                    select(OrganizationMember.org_id).where(
                        OrganizationMember.user_id == current_user_id
                    )
                ).all()
            )
            accessible_repos = (
                list(
                    db.scalars(
                        select(Repository.id).where(Repository.org_id.in_(org_ids))
                    ).all()
                )
                if org_ids
                else []
            )
            if accessible_repos:
                stmt = select(GitHubEvent).where(
                    (GitHubEvent.repo_id.in_(accessible_repos))
                    | (GitHubEvent.repo_id == 0)
                )
            else:
                stmt = select(GitHubEvent).where(GitHubEvent.repo_id == 0)

        rows = list(
            db.scalars(
                stmt.order_by(GitHubEvent.id.desc()).limit(safe_limit)
            ).all()
        )
        return [GitHubEventResponse.model_validate(r) for r in rows]
