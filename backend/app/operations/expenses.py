from datetime import datetime

from app.core.config import COLLECTION_EXPENSES
from app.core.db import AsyncIOMotorClient
from app.models.expenses import Expense, ExpenseCategory, ExpenseInDb, ExpenseKind
from app.operations.cars import CarCRUD
from app.operations.crud_base import CRUDBase, date_range_filter


class ExpenseCrud(CRUDBase[Expense, ExpenseInDb]):
    def __init__(self, collection_name: str):
        super().__init__(collection_name, Expense, ExpenseInDb)

    async def validate(self, db: AsyncIOMotorClient, item: Expense, owner_id: str | None, item_id: str | None) -> None:
        """Check the car (owned, not retired at the expense date) and fill the denormalized car_name"""
        car = await CarCRUD.get_owned(db, item.car_id, owner_id, entry_date=item.date)
        item.car_name = car.name

    async def list(
        self,
        db: AsyncIOMotorClient,
        limit: int = 100,
        offset: int = 0,
        owner_id: str | None = None,
        from_date: datetime | None = None,
        to_date: datetime | None = None,
        car_id: str | None = None,
        category: ExpenseCategory | None = None,
        kind: ExpenseKind | None = None,
    ) -> list[ExpenseInDb]:
        filters: dict = date_range_filter(from_date, to_date)
        if car_id is not None:
            filters['car_id'] = car_id
        if category is not None:
            filters['category'] = category.value
        if kind == ExpenseKind.expense:
            # entries stored before `kind` existed have no field and count as expenses
            filters['kind'] = {'$ne': ExpenseKind.income.value}
        elif kind is not None:
            filters['kind'] = kind.value
        return await super().list(db, limit, offset, owner_id, filters, sort=[('date', -1)])


ExpenseCrudOp = ExpenseCrud(COLLECTION_EXPENSES)
