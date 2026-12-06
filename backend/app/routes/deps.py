from fastapi import Depends, HTTPException
from starlette.status import HTTP_422_UNPROCESSABLE_CONTENT

from app.core.db import get_database
from app.util.auth import get_current_active_user

DBDepend = Depends(get_database)
UserDepends = Depends(get_current_active_user)


def invalid_input(err: ValueError) -> HTTPException:
    """A business rule rejected the input (unknown car, odometer out of order, ...): same status as schema errors"""
    return HTTPException(HTTP_422_UNPROCESSABLE_CONTENT, str(err))
