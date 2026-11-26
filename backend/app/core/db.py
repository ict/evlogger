from urllib.parse import urlsplit

from loguru import logger
from motor.motor_asyncio import AsyncIOMotorClient

from ..core import config


class MongoDatabase:
    client: AsyncIOMotorClient = None


db = MongoDatabase()


def _redact_mongo_url(url: str) -> str:
    """Strip any userinfo from a MongoDB URI before writing it to logs."""
    parts = urlsplit(str(url))
    if parts.username or parts.password:
        host = parts.hostname or ''
        if parts.port:
            host = f'{host}:{parts.port}'
        return f'{parts.scheme}://***@{host}{parts.path}'
    return str(url)


async def get_database() -> AsyncIOMotorClient:
    return db.client


async def ensure_indexes(client: AsyncIOMotorClient) -> None:
    database = client[config.DATABASE_NAME]
    await database[config.COLLECTION_USERS].create_index('username', unique=True)
    await database[config.COLLECTION_USERS].create_index(
        'email',
        unique=True,
        partialFilterExpression={'email': {'$type': 'string', '$gt': ''}},
    )
    await database[config.COLLECTION_API_TOKENS].create_index('token_hash', unique=True)
    await database[config.COLLECTION_SITE_SETTINGS].create_index('_key', unique=True)


async def connect_to_mongo():
    logger.info(f'Connecting to MongoDB at {_redact_mongo_url(config.MONGODB_URL)}')
    db.client = AsyncIOMotorClient(str(config.MONGODB_URL))
    await ensure_indexes(db.client)
    logger.info('Connected to MongoDB')


async def close_mongo_connection():
    logger.info('Closing MongoDB connection...')
    db.client.close()
    logger.info('MongoDB connection closed')
