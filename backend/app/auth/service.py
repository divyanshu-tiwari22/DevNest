from __future__ import annotations

import logging
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.auth.email_service import EmailService, PasswordResetEmailPayload
from app.core.config import Settings
from app.core.exceptions import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    UnauthorizedError,
    UnprocessableEntityError,
)
from app.core.security import (
    create_access_token,
    generate_reset_token_pair,
    hash_password,
    hash_reset_token,
    verify_password,
)
from app.core.validation import (
    validate_email,
    validate_github_handle,
    validate_strong_password,
    validate_username,
)
from app.intelligence.inbox_scoring import InboxScoringService
from app.models.models import (
    Notification,
    OrganizationMember,
    PasswordResetToken,
    User,
)
from app.schemas.dtos import (
    AuthTokenResponse,
    PaginatedUsersResponse,
    UserCreateRequest,
    UserResponse,
    UserUpdateRequest,
)
from app.workspace.service import WorkspaceService

logger = logging.getLogger(__name__)


def _utc_iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.isoformat().replace("+00:00", "Z")


class UserService:
    """Handles user registration, authentication, profile updates, and password reset."""

    def __init__(
        self,
        settings: Settings,
        workspace_service: WorkspaceService,
        inbox_scoring: InboxScoringService,
        email_service: EmailService,
    ) -> None:
        self._settings = settings
        self._workspace = workspace_service
        self._inbox_scoring = inbox_scoring
        self._email_service = email_service

    def register_user(self, db: Session, req: UserCreateRequest) -> AuthTokenResponse:
        return self._create_user_internal(db, req, issue_token=True)

    def admin_create_user(self, db: Session, req: UserCreateRequest) -> UserResponse:
        token_resp = self._create_user_internal(db, req, issue_token=False)
        return token_resp.user

    def _create_user_internal(
        self, db: Session, req: UserCreateRequest, issue_token: bool
    ) -> AuthTokenResponse:
        email = validate_email(req.email)
        username = validate_username(req.username)
        validate_strong_password(req.password)

        if req.confirm_password is not None and req.confirm_password != req.password:
            raise UnprocessableEntityError("confirm_password: Passwords do not match")

        github_username = validate_github_handle(req.github_username)
        display_name = (req.name or "").strip()[:120]

        existing_email = db.scalars(
            select(User.id).where(func.lower(User.email) == email.lower())
        ).first()
        if existing_email is not None:
            raise ConflictError("Email already registered")

        existing_username = db.scalars(
            select(User.id).where(func.lower(User.username) == username.lower())
        ).first()
        if existing_username is not None:
            raise ConflictError("Username already taken")

        avatar_url = (
            f"https://github.com/{github_username}.png?size=120"
            if github_username
            else ""
        )

        user = User(
            email=email,
            username=username,
            name=display_name or username,
            password_hash=hash_password(req.password or ""),
            github_username=github_username,
            github_token="",
            avatar_url=avatar_url,
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        org = self._workspace.ensure_user_workspace(db, user)
        self._inbox_scoring.recompute_developer_inbox(db, user.id, org.id)

        token = (
            create_access_token(
                user.id,
                self._settings.secret_key,
                self._settings.jwt_algorithm,
                self._settings.access_token_expire_minutes,
            )
            if issue_token
            else ""
        )
        return AuthTokenResponse(
            access_token=token,
            token_type="bearer",
            user=UserResponse.model_validate(user),
        )

    def login(
        self, db: Session, raw_username: str | None, raw_password: str | None
    ) -> AuthTokenResponse:
        identifier = (raw_username or "").strip()
        if not identifier or len(identifier) > 254 or any(c.isspace() for c in identifier):
            raise UnprocessableEntityError(
                "username: Enter a valid username or email address"
            )

        if not raw_password or len(raw_password) > 128:
            raise UnprocessableEntityError(
                "password: Password must be between 1 and 128 characters"
            )

        lowered = identifier.lower()
        user = db.scalars(
            select(User).where(
                (func.lower(User.email) == lowered)
                | (User.username == identifier)
                | (func.lower(User.username) == lowered)
            )
        ).first()

        if user is None or not verify_password(raw_password, user.password_hash):
            raise UnauthorizedError("Incorrect username or password")

        self._workspace.ensure_user_workspace(db, user)
        token = create_access_token(
            user.id,
            self._settings.secret_key,
            self._settings.jwt_algorithm,
            self._settings.access_token_expire_minutes,
        )
        return AuthTokenResponse(
            access_token=token,
            token_type="bearer",
            user=UserResponse.model_validate(user),
        )

    def demo_login(self, db: Session) -> AuthTokenResponse:
        demo_email = "demo@devnest.dev"
        user = db.scalars(
            select(User).where(func.lower(User.email) == demo_email)
        ).first()
        if user is None:
            random_pw = f"Demo!{secrets.token_hex(8)}"
            user = User(
                email=demo_email,
                username="devnest-demo",
                name="Demo Engineer",
                password_hash=hash_password(random_pw),
                github_username="",
                github_token="",
                avatar_url="",
            )
            db.add(user)
            db.commit()
            db.refresh(user)

        org = self._workspace.ensure_user_workspace(db, user)
        self._inbox_scoring.recompute_developer_inbox(db, user.id, org.id)
        token = create_access_token(
            user.id,
            self._settings.secret_key,
            self._settings.jwt_algorithm,
            self._settings.access_token_expire_minutes,
        )
        return AuthTokenResponse(
            access_token=token,
            token_type="bearer",
            user=UserResponse.model_validate(user),
        )

    def get_user_or_404(self, db: Session, user_id: int) -> User:
        user = db.get(User, user_id)
        if user is None:
            raise NotFoundError("User not found")
        return user

    def list_users(
        self, db: Session, page: int = 1, limit: int = 20
    ) -> PaginatedUsersResponse:
        safe_page = max(1, page)
        safe_limit = min(100, max(1, limit))
        offset = (safe_page - 1) * safe_limit

        total = int(db.scalar(select(func.count()).select_from(User)) or 0)
        users = list(
            db.scalars(
                select(User).order_by(User.id.asc()).offset(offset).limit(safe_limit)
            ).all()
        )
        total_pages = max(1, (total + safe_limit - 1) // safe_limit) if total > 0 else 1
        return PaginatedUsersResponse(
            items=[UserResponse.model_validate(u) for u in users],
            page=safe_page,
            limit=safe_limit,
            total=total,
            total_pages=total_pages,
        )

    def update_user(
        self,
        db: Session,
        target_user_id: int,
        req: UserUpdateRequest,
        current_user: User,
    ) -> UserResponse:
        if target_user_id != current_user.id:
            raise ForbiddenError("You can only update your own profile")

        user = self.get_user_or_404(db, target_user_id)

        if req.email is not None:
            new_email = validate_email(req.email)
            existing = db.scalars(
                select(User.id).where(
                    func.lower(User.email) == new_email.lower(),
                    User.id != user.id,
                )
            ).first()
            if existing is not None:
                raise ConflictError("Email already registered")
            user.email = new_email

        if req.username is not None:
            new_username = validate_username(req.username)
            existing = db.scalars(
                select(User.id).where(
                    func.lower(User.username) == new_username.lower(),
                    User.id != user.id,
                )
            ).first()
            if existing is not None:
                raise ConflictError("Username already taken")
            user.username = new_username

        if req.name is not None:
            user.name = req.name.strip()[:120]

        if req.github_username is not None:
            gh = validate_github_handle(req.github_username)
            user.github_username = gh
            if gh and (not user.avatar_url or "github.com/" in user.avatar_url):
                user.avatar_url = f"https://github.com/{gh}.png?size=120"
            elif not gh:
                user.avatar_url = ""

        if req.github_token is not None:
            user.github_token = req.github_token.strip()[:500]

        db.commit()
        db.refresh(user)
        return UserResponse.model_validate(user)

    def delete_user(
        self, db: Session, target_user_id: int, current_user: User
    ) -> dict[str, object]:
        if target_user_id != current_user.id:
            raise ForbiddenError("You can only delete your own account")

        user = self.get_user_or_404(db, target_user_id)
        db.execute(
            delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id)
        )
        db.execute(delete(Notification).where(Notification.user_id == user.id))
        db.execute(
            delete(OrganizationMember).where(OrganizationMember.user_id == user.id)
        )
        db.delete(user)
        db.commit()
        return {"deleted": True, "id": target_user_id}

    def request_password_reset(
        self, db: Session, raw_email: str | None, client_ip: str = ""
    ) -> dict[str, str]:
        email = validate_email(raw_email)
        user = db.scalars(
            select(User).where(func.lower(User.email) == email.lower())
        ).first()
        configured_mode = self._email_service.delivery_mode()
        response_mode = "console" if configured_mode == "console" else "email"

        if user is not None:
            now = datetime.now(timezone.utc)
            db.execute(
                update(PasswordResetToken)
                .where(
                    PasswordResetToken.user_id == user.id,
                    PasswordResetToken.used_at.is_(None),
                )
                .values(used_at=now)
            )

            raw_token, token_hash = generate_reset_token_pair()
            expires_minutes = max(1, self._settings.password_reset_expire_minutes)
            expires_at = now + timedelta(minutes=expires_minutes)
            db.add(
                PasswordResetToken(
                    user_id=user.id,
                    token_hash=token_hash,
                    expires_at=expires_at,
                    requested_ip=(client_ip or "")[:100],
                )
            )
            db.commit()

            frontend_base = (self._settings.frontend_url or "http://localhost:5173").rstrip("/")
            reset_url = f"{frontend_base}/#reset-password?token={raw_token}"
            try:
                self._email_service.send_password_reset(
                    PasswordResetEmailPayload(
                        to_email=user.email,
                        username=user.username,
                        reset_url=reset_url,
                        expires_minutes=expires_minutes,
                    )
                )
            except Exception as exc:
                logger.warning("Failed to dispatch password reset email: %s", exc)
                response_mode = "error"

        return {
            "message": "If an account exists for that email, a password reset link has been sent.",
            "delivery_mode": response_mode,
        }

    def verify_reset_token(
        self, db: Session, raw_token: str | None
    ) -> tuple[int, dict[str, object]]:
        token_hash = hash_reset_token(raw_token)
        if not token_hash:
            return 422, {"valid": False, "detail": "Invalid reset token format"}

        row = db.scalars(
            select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
        ).first()
        now = datetime.now(timezone.utc)

        if row is None or row.used_at is not None or row.expires_at <= now:
            return 400, {
                "valid": False,
                "detail": "Password reset link is invalid or has expired",
            }

        return 200, {
            "valid": True,
            "expires_at": _utc_iso(row.expires_at),
        }

    def reset_password_with_token(
        self,
        db: Session,
        raw_token: str | None,
        new_password: str | None,
        confirm_password: str | None,
    ) -> dict[str, str]:
        token_hash = hash_reset_token(raw_token)
        if not token_hash:
            raise UnprocessableEntityError("token: Invalid reset token format")

        validate_strong_password(new_password)
        if confirm_password is not None and confirm_password != new_password:
            raise UnprocessableEntityError("confirm_password: Passwords do not match")

        row = db.scalars(
            select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
        ).first()
        now = datetime.now(timezone.utc)
        if row is None or row.used_at is not None or row.expires_at <= now:
            raise BadRequestError("Password reset link is invalid or has expired")

        claim = db.execute(
            update(PasswordResetToken)
            .where(
                PasswordResetToken.id == row.id,
                PasswordResetToken.used_at.is_(None),
            )
            .values(used_at=now)
        )
        if claim.rowcount != 1:
            db.rollback()
            raise BadRequestError("Password reset link has already been used")

        user = db.get(User, row.user_id)
        if user is None:
            db.rollback()
            raise NotFoundError("Account associated with reset token not found")

        user.password_hash = hash_password(new_password or "")
        db.execute(
            update(PasswordResetToken)
            .where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None),
            )
            .values(used_at=now)
        )
        db.commit()

        return {
            "message": "Password has been reset successfully. You can now sign in."
        }
