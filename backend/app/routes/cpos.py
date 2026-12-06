from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.exceptions import HTTPException
from starlette.status import HTTP_204_NO_CONTENT

from app.core.db import AsyncIOMotorClient
from app.models.charging import CPO, CPOInDb
from app.models.users import UserInDb
from app.operations.cpos import CPOCrud, delete_or_archive_cpo
from app.routes.deps import DBDepend, UserDepends

router = APIRouter()


@router.get('/')
async def list_cpos(
    limit: Annotated[int, Query(ge=1, le=500)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    include_archived: bool = False,
    db: AsyncIOMotorClient = DBDepend,
    user: UserInDb = UserDepends,
) -> list[CPOInDb]:
    extra_filter = None if include_archived else {'archived': {'$ne': True}}
    return await CPOCrud.list(db, limit, offset, user.id, extra_filter)


@router.post('/', status_code=201)
async def create_cpo(cpo: CPO, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends) -> CPOInDb:
    return await CPOCrud.create(db, cpo, user.id)


@router.get('/{id}')
async def get_cpo_by_id(id: str, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends) -> CPOInDb:
    cpo = await CPOCrud.get_by_id(db, id, user.id)
    if not cpo:
        raise HTTPException(404, 'Not found')
    return cpo


@router.delete('/{id}', status_code=HTTP_204_NO_CONTENT)
async def delete_cpo_by_id(id: str, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends):
    # CPOs referenced by charges are archived instead of deleted, so old charges stay intact
    success = await delete_or_archive_cpo(db, id, user.id)
    if not success:
        raise HTTPException(404, 'Not found')


@router.put('/{id}')
async def update_cpo_by_id(
    id: str, cpo: CPO, db: AsyncIOMotorClient = DBDepend, user: UserInDb = UserDepends
) -> CPOInDb:
    new_cpo = await CPOCrud.update_by_id(db, id, cpo, user.id)
    if not new_cpo:
        raise HTTPException(404, 'Not found')
    return new_cpo
