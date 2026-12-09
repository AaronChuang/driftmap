from typing import Annotated

from fastapi import Depends, HTTPException

from app.core.db import get_session
from app.models import User
from sqlmodel import Session

SessionDep = Annotated[Session, Depends(get_session)]


def get_current_user(session: SessionDep) -> User:
    user = session.get(User, 1)
    if not user:
        raise HTTPException(status_code=404)
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
