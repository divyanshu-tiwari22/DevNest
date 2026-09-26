from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth.security import decode_access_token, oauth2_schema
from app.db.session import get_db
from app.models.user import User

def get_current_user(
        token: str = Depends(oauth2_schema),
        db: Session = Depends(get_db)
) -> User:

    user_id = decode_access_token(token)

    user = db.get(User, user_id)

    if user is None:
        raise HTTPException(
            status_code = status.HTTP_401_UNAUTHORIZED,
            detail = "User not found",
            headers = {"WWW-Authenticate": "Bearer"},
        )

    return user