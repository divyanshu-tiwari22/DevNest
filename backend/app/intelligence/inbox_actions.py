from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.cache import HybridCacheStore
from app.core.exceptions import NotFoundError, UnprocessableEntityError
from app.models.models import InboxItem, Notification
from app.schemas.dtos import (
    InboxItemResponse,
    InboxListResponse,
    InboxUpdateRequest,
    NotificationListResponse,
    NotificationResponse,
)


class InboxNotificationService:
    """Manages developer Priority Inbox filtering/mutations and notification read states."""

    def __init__(self, cache: HybridCacheStore | None = None) -> None:
        self._cache = cache

    def list_inbox(
        self,
        db: Session,
        user_id: int,
        status: str = "unread",
        signal_type: str = "all",
    ) -> InboxListResponse:
        stmt = select(InboxItem).where(InboxItem.user_id == user_id)
        if status and status.strip().lower() != "all":
            stmt = stmt.where(InboxItem.status == status.strip().lower())
        if signal_type and signal_type.strip().lower() != "all":
            stmt = stmt.where(InboxItem.signal_type == signal_type.strip().lower())

        items = list(
            db.scalars(
                stmt.order_by(InboxItem.priority_score.desc(), InboxItem.id.desc())
            ).all()
        )
        return InboxListResponse(
            items=[InboxItemResponse.model_validate(i) for i in items],
            total=len(items),
        )

    def update_inbox_item(
        self,
        db: Session,
        item_id: int,
        user_id: int,
        req: InboxUpdateRequest,
    ) -> InboxItemResponse:
        item = db.scalars(
            select(InboxItem).where(
                InboxItem.id == item_id, InboxItem.user_id == user_id
            )
        ).first()
        if item is None:
            raise NotFoundError("Inbox item not found")

        action = req.action.strip().lower()
        now = datetime.now(timezone.utc)
        if action in {"resolve", "done", "archive"}:
            item.status = "resolved"
            item.snoozed_until = None
        elif action == "snooze":
            hours = req.snooze_hours if req.snooze_hours and req.snooze_hours > 0 else 4
            item.status = "snoozed"
            item.snoozed_until = now + timedelta(hours=hours)
        elif action in {"reopen", "unread"}:
            item.status = "unread"
            item.snoozed_until = None
        else:
            raise UnprocessableEntityError(
                "action: Action must be one of resolve, snooze, reopen, unread"
            )

        item.updated_at = now
        db.commit()
        db.refresh(item)

        if self._cache is not None:
            self._cache.invalidate_prefix(f"dashboard:{user_id}:")

        return InboxItemResponse.model_validate(item)

    def list_notifications(
        self, db: Session, user_id: int, limit: int = 30
    ) -> NotificationListResponse:
        safe_limit = min(100, max(1, limit))
        items = list(
            db.scalars(
                select(Notification)
                .where(Notification.user_id == user_id)
                .order_by(Notification.created_at.desc(), Notification.id.desc())
                .limit(safe_limit)
            ).all()
        )
        unread_count = int(
            db.scalar(
                select(func.count())
                .select_from(Notification)
                .where(
                    Notification.user_id == user_id,
                    Notification.read_at.is_(None),
                )
            )
            or 0
        )
        return NotificationListResponse(
            items=[NotificationResponse.model_validate(n) for n in items],
            unread_count=unread_count,
        )

    def mark_notification_read(
        self, db: Session, notif_id: int, user_id: int
    ) -> NotificationResponse:
        notif = db.scalars(
            select(Notification).where(
                Notification.id == notif_id, Notification.user_id == user_id
            )
        ).first()
        if notif is None:
            raise NotFoundError("Notification not found")

        if notif.read_at is None:
            notif.read_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(notif)

        if self._cache is not None:
            self._cache.invalidate_prefix(f"dashboard:{user_id}:")

        return NotificationResponse.model_validate(notif)

    def mark_all_notifications_read(self, db: Session, user_id: int) -> dict[str, int]:
        now = datetime.now(timezone.utc)
        unread = list(
            db.scalars(
                select(Notification).where(
                    Notification.user_id == user_id,
                    Notification.read_at.is_(None),
                )
            ).all()
        )
        for item in unread:
            item.read_at = now
        db.commit()

        if self._cache is not None:
            self._cache.invalidate_prefix(f"dashboard:{user_id}:")

        return {"marked_read": len(unread)}
