from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.exceptions import HTTPException
from starlette.status import HTTP_201_CREATED, HTTP_204_NO_CONTENT

from app.core.db import AsyncIOMotorClient
from app.models.expenses import Expense, ExpenseCategory, ExpenseInDb, ExpenseKind
from app.models.users import UserInDb
from app.operations.expenses import ExpenseCrudOp
from app.routes.deps import DBDepend, UserDepends, invalid_input

router = APIRouter()


@router.get('/')
async def list_expenses(
    limit: Annotated[int, Query(ge=1, le=1000)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
    car_id: str | None = None,
    from_date: datetime | None = None,
    to_date: datetime | None = None,
    category: ExpenseCategory | None = None,
    kind: ExpenseKind | None = None,
    db: AsyncIOMotorClient = DBDepend,
    user: UserInDb = UserDepends,
) -> list[ExpenseInDb]:
    return await ExpenseCrudOp.list(db, limit, offset, user.id, from_date, to_date, car_id, category, kind)


@router.post('/', status_code=HTTP_201_CREATED)
async def create_expense(
    expense: Expense, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends
) -> ExpenseInDb:
    try:
        return await ExpenseCrudOp.create(db, expense, user.id)
    except ValueError as err:
        raise invalid_input(err) from None


@router.get('/{id}')
async def get_expense_by_id(id: str, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends) -> ExpenseInDb:
    expense = await ExpenseCrudOp.get_by_id(db, id, user.id)
    if not expense:
        raise HTTPException(404, 'Not found')
    return expense


@router.delete('/{id}', status_code=HTTP_204_NO_CONTENT)
async def delete_expense_by_id(id: str, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends):
    success = await ExpenseCrudOp.delete_by_id(db, id, user.id)
    if not success:
        raise HTTPException(404, 'Not found')


@router.put('/{id}')
async def update_expense_by_id(
    id: str, expense: Expense, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends
) -> ExpenseInDb:
    try:
        new_expense = await ExpenseCrudOp.update_by_id(db, id, expense, user.id)
    except ValueError as err:
        raise invalid_input(err) from None
    if not new_expense:
        raise HTTPException(404, 'Not found')
    return new_expense
