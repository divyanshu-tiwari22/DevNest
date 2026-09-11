from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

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


def get_users(db: Session) -> list[User]:
    result = db.execute(
        select(User).order_by(User.id)
    )

    return list(result.scalars().all())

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
    