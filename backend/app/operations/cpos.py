from app.core.config import COLLECTION_CHARGES, COLLECTION_CPOS
from app.core.db import AsyncIOMotorClient
from app.models.charging import CPO, CPOInDb
from app.operations.crud_base import CRUDBase, get_collection

CPOCrud = CRUDBase[CPO, CPOInDb](COLLECTION_CPOS, CPO, CPOInDb)


async def set_cpo_archived(db: AsyncIOMotorClient, cpo: CPOInDb, archived: bool) -> CPOInDb | None:
    return await CPOCrud.update_by_id(db, cpo.id, CPO(**{**cpo.model_dump(), 'archived': archived}), cpo.owner_id)


async def delete_or_archive_cpo(db: AsyncIOMotorClient, cpo_id: str, owner_id: str) -> bool:
    """Delete a CPO, or archive it if charges reference it. Returns False if it does not exist for this owner."""
    cpo = await CPOCrud.get_by_id(db, cpo_id, owner_id)
    if not cpo:
        return False
    in_use = await get_collection(db, COLLECTION_CHARGES).count_documents(
        {'cpo_id': cpo_id, 'owner_id': owner_id}, limit=1
    )
    if in_use:
        await set_cpo_archived(db, cpo, True)
        return True
    return await CPOCrud.delete_by_id(db, cpo_id, owner_id)
