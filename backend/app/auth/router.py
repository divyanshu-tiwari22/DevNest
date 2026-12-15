from __future__ import annotations

import json

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.container import AppContainer, get_container, get_current_user, get_db
from app.core.exceptions import BadRequestError
from app.core.rate_limit import resolve_client_ip
from app.core.validation import parse_positive_id
from app.models.models import User
from app.schemas.dtos import (
    AuthTokenResponse,
    ForgotPasswordRequest,
    PaginatedUsersResponse,
    ResetPasswordRequest,
    UserCreateRequest,
    UserResponse,
    UserUpdateRequest,
    VerifyResetTokenRequest,
)

router = APIRouter(tags=["Authentication & Users"])


@router.post("/auth/register", response_model=AuthTokenResponse, status_code=201)
def register(
    req: UserCreateRequest,
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    """Register a new developer account, bootstrap workspace, and return a Bearer JWT."""
    return container.user_service.register_user(db, req)


@router.post("/auth/login", response_model=AuthTokenResponse)
async def login(
    request: Request,
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    """Authenticate using either JSON `{username, password}` or OAuth2 form-urlencoded body."""
    content_type = (request.headers.get("content-type") or "").lower()
    raw_username: str | None = None
    raw_password: str | None = None

    if "application/x-www-form-urlencoded" in content_type or "multipart/form-data" in content_type:
        form = await request.form()
        u_val = form.get("username")
        p_val = form.get("password")
        raw_username = str(u_val) if u_val is not None else None
        raw_password = str(p_val) if p_val is not None else None
    else:
        raw_body = await request.body()
        if not raw_body:
            raise BadRequestError("Request body is required")
        try:
            data = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise BadRequestError("Malformed JSON request body") from exc
        if not isinstance(data, dict):
            raise BadRequestError("JSON body must be an object")
        u_val = data.get("username")
        p_val = data.get("password")
        raw_username = str(u_val) if u_val is not None else None
        raw_password = str(p_val) if p_val is not None else None

    return container.user_service.login(db, raw_username, raw_password)


@router.post("/auth/demo", response_model=AuthTokenResponse)
def demo_login(
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    """Authenticate or provision the workspace demo account."""
    return container.user_service.demo_login(db)


@router.post("/auth/forgot-password")
def forgot_password(
    req: ForgotPasswordRequest,
    request: Request,
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Request a single-use password reset link without enumerating account existence."""
    client_ip = resolve_client_ip(request.headers, request.scope)
    return container.user_service.request_password_reset(db, req.email, client_ip)


@router.post("/auth/verify-reset-token")
def verify_reset_token(
    req: VerifyResetTokenRequest,
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Verify whether a password reset token is well-formed, unconsumed, and unexpired."""
    status_code, payload = container.user_service.verify_reset_token(db, req.token)
    return JSONResponse(status_code=status_code, content=payload)


@router.post("/auth/reset-password")
def reset_password(
    req: ResetPasswordRequest,
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Atomically consume a valid reset token and rotate the account password."""
    return container.user_service.reset_password_with_token(
        db, req.token, req.password, req.confirm_password
    )


@router.get("/auth/me", response_model=UserResponse)
def auth_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Return the authenticated user's profile."""
    return UserResponse.model_validate(current_user)


@router.patch("/auth/me", response_model=UserResponse)
def update_auth_me(
    req: UserUpdateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Update the authenticated user's own profile or GitHub credentials."""
    return container.user_service.update_user(db, current_user.id, req, current_user)


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Alias returning the authenticated user's profile."""
    return UserResponse.model_validate(current_user)


@router.patch("/me", response_model=UserResponse, include_in_schema=False)
def update_me(
    req: UserUpdateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Alias updating the authenticated user's profile."""
    return container.user_service.update_user(db, current_user.id, req, current_user)


@router.post("/users", response_model=UserResponse, status_code=201)
def create_user(
    req: UserCreateRequest,
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Create a user record and ensure its default workspace."""
    return container.user_service.admin_create_user(db, req)


@router.get("/users", response_model=PaginatedUsersResponse)
def list_users(
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=20, ge=1, le=100),
    _current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> PaginatedUsersResponse:
    """List users paginated by page and limit."""
    return container.user_service.list_users(db, page=page, limit=limit)


@router.get("/users/{user_id}", response_model=UserResponse)
def get_user(
    user_id: str,
    _current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Get a single user by numeric ID."""
    parsed_id = parse_positive_id(user_id, "user ID")
    user = container.user_service.get_user_or_404(db, parsed_id)
    return UserResponse.model_validate(user)


@router.patch("/users/{user_id}", response_model=UserResponse)
def update_user(
    user_id: str,
    req: UserUpdateRequest,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Update the authenticated user's own profile or GitHub credentials."""
    parsed_id = parse_positive_id(user_id, "user ID")
    return container.user_service.update_user(db, parsed_id, req, current_user)


@router.delete("/users/{user_id}")
def delete_user(
    user_id: str,
    current_user: User = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Delete the authenticated user's own account."""
    parsed_id = parse_positive_id(user_id, "user ID")
    return container.user_service.delete_user(db, parsed_id, current_user)
