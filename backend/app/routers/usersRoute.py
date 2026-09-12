from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.user import (
    UserCreate,
    UserResponse,
    UserUpdate,
    UserListResponse
)
from app.services.user_service import (
    create_user,
    get_users,
    delete_user,
    get_user_by_id,
    update_user
)


router = APIRouter(
    prefix="/users",
    tags=["Users"],
)


@router.post(
    "/",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_user_endpoint(
    user_data: UserCreate,
    db: Session = Depends(get_db),
):
    try:
        return create_user(db, user_data)

    except IntegrityError as exc:
        error_message = str(exc.orig)

        if "users_username_key" in error_message:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Username already exists",
            )

        if "users_email_key" in error_message:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Email already exists",
            )

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="User already exists",
        )


@router.get(
    "/",
    response_model=UserListResponse,
)
def get_users_endpoint(
    page: int = 1,
    limit: int = 20,
    search: str | None = None,
    sort_by: str = "id",
    order: str = "asc",
    db: Session = Depends(get_db),
):
    if page < 1:
        raise HTTPException(
            status_code = 400,
            detail = "Page must be greater that or equal to 1"
        )

    if limit < 1 or limit > 100:
        raise HTTPException(
            status_code = 400,
            detail = "Limit must be between 1 and 100"
        )

    if order not in {"asc", "desc"}:
        raise HTTPException(
            status_code = 400,
            detail = "Order must be 'asc' or 'desc'"
        )

    users, total = get_users(
        db = db,
        page = page,
        limit = limit,
        search = search,
        sort_by = sort_by,
        order = order
    )

    total_pages = (total + limit-1) // limit

    return {
        "items": users,
        "page": page,
        "limit": limit,
        "total": total,
        "total_pages": total_pages
    }

@router.get(
    "/{user_id}",
    response_model= UserResponse
)
def get_user_endpoint(
    user_id: int, 
    db: Session = Depends(get_db),
):
    user = get_user_by_id(db, user_id)

    if user is None:
        raise HTTPException(
            status_code= status.HTTP_404_NOT_FOUND,
            detail= "User not found"
        )

    return user

@router.patch(
    "/{user_id}",
    response_model= UserResponse
)
def update_user_endpoint(
    user_id: int, 
    user_data: UserUpdate,
    db: Session = Depends(get_db)
):
    user = get_user_by_id(db, user_id)

    if user is None:
        raise HTTPException(
            status_code= status.HTTP_404_NOT_FOUND,
            detail= "User not found"
        )

    try: 
        return update_user(db, user, user_data)

    except IntegrityError as exc:
        error_message = str(exc.orig)

        if "users_username_key" in error_message:
            raise HTTPException(
                status_code= status.HTTP_409_CONFLICT,
                detail= "Username already exists"
            )

        if "users_email_key" in error_message:
            raise HTTPException(
                status_code= status.HTTP_409_CONFLICT,
                detail= "Email already exists"
            )

        raise HTTPException(
            status_code= status.HTTP_409_CONFLICT,
            detail= "Update conflicts with existing user data"
        )

@router.delete(
    "/{user_id}",
    status_code=status.HTTP_204_NO_CONTENT
)
def delete_user_endpoint(
    user_id: int,
    db: Session = Depends(get_db)
):
    user = get_user_by_id(db, user_id)

    if user is None:
        raise HTTPException(
            status_code= status.HTTP_404_NOT_FOUND,
            detail= "User not found"
        )

    delete_user(db, user)
    return None