import datetime

from app.core.config import COLLECTION_CARS, COLLECTION_CHARGES, COLLECTION_EXPENSES
from app.core.db import AsyncIOMotorClient
from app.models.charging import Car, CarInDb
from app.operations.crud_base import CRUDBase, get_collection


class CarCrud(CRUDBase[Car, CarInDb]):
    def __init__(self):
        super().__init__(COLLECTION_CARS, Car, CarInDb)

    async def get_owned(
        self, db: AsyncIOMotorClient, car_id: str, owner_id: str, entry_date: datetime.date | None = None
    ) -> CarInDb:
        """
        The car with this id, which must belong to the owner (raises ValueError otherwise).
        If entry_date is given, entries after the car's sale date are rejected (retired cars are frozen).
        """
        car = await self.get_by_id(db, car_id, owner_id)
        if not car:
            msg = f"car_id '{car_id}' is invalid"
            raise ValueError(msg)
        if entry_date is not None and car.sale_date:
            if isinstance(entry_date, datetime.datetime):
                entry_date = entry_date.date()
            if entry_date > car.sale_date:
                msg = f'car was retired on {car.sale_date.isoformat()}'
                raise ValueError(msg)
        return car

    async def validate(self, db: AsyncIOMotorClient, car: Car, owner_id: str | None, car_id: str | None) -> None:
        """Validate (and fill defaults of) the sale fields. car_id is None for cars that do not exist yet."""
        if car.sale_date is None:
            if car.sale_price is not None or car.sale_odometer is not None:
                msg = 'sale_date required when sale_price or sale_odometer is set'
                raise ValueError(msg)
            return
        if car.purchase_date is not None and car.sale_date < car.purchase_date:
            msg = 'sale_date must not be before purchase_date'
            raise ValueError(msg)
        if car.sale_odometer is None:
            car.sale_odometer = car.odometer
        if car_id is not None:
            newest = await get_collection(db, COLLECTION_CHARGES).find_one(
                {'car_id': car_id}, sort=[('car_odometer', -1)], projection=['car_odometer']
            )
            if newest and car.sale_odometer < newest['car_odometer']:
                msg = f'sale_odometer must not be lower than the latest charge ({newest["car_odometer"]})'
                raise ValueError(msg)
        if car.sale_price is None:
            car.sale_price = 0

    async def delete_by_id(self, db: AsyncIOMotorClient, by_id: str, owner_id: str | None = None) -> bool:
        deleted = await super().delete_by_id(db, by_id, owner_id)
        if deleted and owner_id is not None:
            # Remove everything that belongs to this car
            for collection in (COLLECTION_CHARGES, COLLECTION_EXPENSES):
                await get_collection(db, collection).delete_many({'car_id': by_id, 'owner_id': owner_id})
        return deleted


CarCRUD = CarCrud()
