from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy import func, select

from app.models.user import User
from app.schemas.user import UserCreate


def create_user(db: Session, user_data: UserCreate) -> User:
    user = User(
        email=user_data.email,
        username=user_data.username,
    )

    db.add(user)

    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise

    return user

def get_users(
    db: Session,
    page: int, 
    limit: int,
    search: str | None = None,
    sort_by: str = "id",
    order: str = "asc"
) -> tuple [list[User], int]:
    query = select(User)
    count_query = select(func.count()).select_from(User)

    if search:
        search_pattern = f"%{search}%"

        query = query.where(
            (User.username.ilike(search_pattern))
            | (User.email.ilike(search_pattern))
        )

        count_query = count_query.where(
            (User.username.ilike(search_pattern))
            | (User.email.ilike(search_pattern))
        )


    sort_columns = {
        "id": User.id,
        "username": User.username,
        "email": User.email,
        "created_at": User.created_at
    }

    sort_columns = sort_columns.get(sort_by, User.id)

    if order == "desc":
        query = query.order_by(sort_columns.desc())
    else:
        query = query.order_by(sort_columns.asc())

    offset = (page - 1) * limit

    query = query.offset(offset).limit(limit)

    result = db.execute(query)
    users = list(result.scalars().all())

    total = db.execute(count_query).scalar_one()

    return users, total


def get_user_by_id(db: Session, user_id: int) -> User | None:
    return db.get(User, user_id)

def update_user(db: Session, user: User, user_data: UserUpdate,) -> User:
    update_data = user_data.model_dump(exclude_unset = True) 

    for field, value in update_data.items():
        setattr(user, field, value)

    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise

    return user

def delete_user(db: Session, user: User) -> None:
    db.delete(user)
    db.commit()
    