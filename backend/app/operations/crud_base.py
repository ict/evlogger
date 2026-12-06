from datetime import datetime
from decimal import Decimal
from typing import Generic, TypeVar

import bson
from bson.codec_options import CodecOptions, TypeCodec, TypeRegistry
from bson.errors import InvalidId
from pydantic import BaseModel

from app.core import config
from app.core.db import AsyncIOMotorClient

InCls = TypeVar('InCls')
DbCls = TypeVar('DbCls')


class DecimalCodec(TypeCodec):
    python_type = Decimal  # the Python type acted upon by this type codec
    bson_type = bson.Decimal128  # the BSON type acted upon by this type codec

    def transform_python(self, value):
        """Function that transforms a custom type value into a type
        that BSON can encode."""
        return bson.Decimal128(value)

    def transform_bson(self, value):
        """Function that transforms a vanilla BSON type value into our
        custom type."""
        return value.to_decimal()


def get_collection(db: AsyncIOMotorClient, collection_name: str):
    def fallback_encoder(value):
        # BSON has no date-only type: datetime.date is stored as an ISO string (YYYY-MM-DD),
        # which pydantic parses back into a date when loading
        return str(value)

    decimal_codec = DecimalCodec()
    type_registry = TypeRegistry([decimal_codec], fallback_encoder=fallback_encoder)
    codec_options = CodecOptions(type_registry=type_registry, tz_aware=True)
    return db[config.DATABASE_NAME].get_collection(collection_name, codec_options=codec_options)


def dump_for_db(item: BaseModel) -> dict:
    """Dump a model for storage, leaving out computed fields (they are derived on read)"""
    return item.model_dump(exclude=set(type(item).model_computed_fields))


def id_filter(by_id: str, owner_id: str | None = None) -> dict | None:
    """Mongo filter for one document by its string id (and owner, if given); None if the id is malformed"""
    try:
        find_filter: dict = {'_id': bson.ObjectId(by_id)}
    except (TypeError, InvalidId):
        return None
    if owner_id is not None:
        find_filter['owner_id'] = owner_id
    return find_filter


def date_range_filter(from_date: datetime | None, to_date: datetime | None) -> dict:
    """{'date': {...}} for inclusive bounds on both ends, or {} without bounds"""
    bounds = {}
    if from_date:
        bounds['$gte'] = from_date
    if to_date:
        bounds['$lte'] = to_date
    return {'date': bounds} if bounds else {}


class CRUDBase(Generic[InCls, DbCls]):
    def __init__(self, collection: str, incls, dbcls):
        self.collection = collection
        self.incls = incls
        self.dbcls = dbcls

    def _col(self, db: AsyncIOMotorClient):
        return get_collection(db, self.collection)

    def _from_doc(self, doc: dict) -> DbCls:
        doc['id'] = str(doc['_id'])
        return self.dbcls(**doc)

    async def validate(self, db: AsyncIOMotorClient, item: InCls, owner_id: str | None, item_id: str | None) -> None:
        """Hook for subclasses: check (and fill) an item before it is stored. item_id is None on create."""

    async def get_by_id(self, db: AsyncIOMotorClient, by_id: str, owner_id: str | None = None) -> DbCls | None:
        find_filter = id_filter(by_id, owner_id)
        if find_filter is None:
            return None
        doc = await self._col(db).find_one(find_filter)
        return self._from_doc(doc) if doc else None

    async def get_by_property(
        self, db: AsyncIOMotorClient, property_name: str, property_value: str, owner_id: str | None = None
    ) -> DbCls | None:
        find_filter = {property_name: property_value}
        if owner_id is not None:
            find_filter['owner_id'] = owner_id
        doc = await self._col(db).find_one(find_filter)
        return self._from_doc(doc) if doc else None

    async def list(
        self,
        db: AsyncIOMotorClient,
        limit: int = 20,
        offset: int = 0,
        owner_id: str | None = None,
        extra_filter: dict | None = None,
        sort: list | None = None,
    ) -> list[DbCls]:
        find_filter = dict(extra_filter or {})
        if owner_id:
            find_filter['owner_id'] = owner_id
        cursor = self._col(db).find(find_filter, limit=limit, skip=offset, sort=sort)
        return [self._from_doc(doc) async for doc in cursor]

    async def create(self, db: AsyncIOMotorClient, new_item: InCls, owner_id: str | None = None) -> DbCls:
        await self.validate(db, new_item, owner_id, None)
        doc = dump_for_db(new_item)
        if owner_id:
            doc['owner_id'] = owner_id
        result = await self._col(db).insert_one(doc)
        return await self.get_by_id(db, result.inserted_id)

    async def delete_by_id(self, db: AsyncIOMotorClient, by_id: str, owner_id: str | None = None) -> bool:
        find_filter = id_filter(by_id, owner_id)
        if find_filter is None:
            return False
        res = await self._col(db).delete_one(find_filter)
        return res.deleted_count > 0

    def merge(self, old_item: DbCls, new_item: InCls) -> InCls:
        """The item as it will look after the update. Default: only fields the client sent change,
        an explicit null clears the field."""
        return self.incls(**{**dump_for_db(old_item), **new_item.model_dump(exclude_unset=True)})

    async def update_by_id(
        self, db: AsyncIOMotorClient, by_id: str, new_item: InCls, owner_id: str | None = None
    ) -> DbCls | None:
        old_item = await self.get_by_id(db, by_id, owner_id)
        if not old_item:
            return None
        merged = self.merge(old_item, new_item)
        await self.validate(db, merged, owner_id, by_id)
        await self._col(db).update_one({'_id': bson.ObjectId(by_id)}, {'$set': dump_for_db(merged)})
        return await self.get_by_id(db, by_id)
