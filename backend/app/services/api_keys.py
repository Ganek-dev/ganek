"""Per-company API keys (card D4, part A): mint, list, revoke, authenticate.

The secret ``gk_<43 url-safe chars>`` is returned exactly once; the row
keeps sha256(secret) and a 12-char prefix for display. Authentication is a
hash lookup; ``last_used_at`` is touched at most once a minute so a busy
integration does not turn every read into a write.

Rotation mints a successor with the same name and scope and gives the old
key a ``revoked_at`` ROTATION_OVERLAP in the future: until then both keys
authenticate, so an integration can switch without downtime. A
``revoked_at`` in the past (or now) means revoked.
"""

import hashlib
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Company, User
from app.models.api_key import ApiKey, ApiKeyScope
from app.services import activity

KEY_PREFIX = "gk_"
PREFIX_LENGTH = 12
_TOUCH_INTERVAL = timedelta(minutes=1)
ROTATION_OVERLAP = timedelta(hours=24)


class KeyRejected(Exception):
    """Unknown, malformed or revoked key (401 at the edge)."""


class ScopeTooLow(Exception):
    """A read key on a write route (403 at the edge)."""


class AlreadyRotating(Exception):
    """The key was rotated already and is in its overlap (409 at the edge)."""


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def looks_like_key(token: str) -> bool:
    return token.startswith(KEY_PREFIX)


def is_live(key: ApiKey, now: datetime | None = None) -> bool:
    """Not revoked, or rotated and still inside its overlap."""
    return key.revoked_at is None or key.revoked_at > (now or datetime.now(UTC))


def _mint(company: Company, *, name: str, scope: ApiKeyScope, actor: User) -> tuple[ApiKey, str]:
    secret = KEY_PREFIX + secrets.token_urlsafe(32)
    key = ApiKey(
        company_id=company.id,
        name=name,
        prefix=secret[:PREFIX_LENGTH],
        key_hash=_hash(secret),
        scope=scope,
        created_by_user_id=actor.id,
    )
    return key, secret


async def create(
    db: AsyncSession, company: Company, *, name: str, scope: ApiKeyScope, actor: User
) -> tuple[ApiKey, str]:
    key, secret = _mint(company, name=name, scope=scope, actor=actor)
    db.add(key)
    await db.flush()
    activity.record(
        db,
        company_id=company.id,
        type=activity.API_KEY_CREATED,
        actor_user_id=actor.id,
        payload={"name": name, "prefix": key.prefix, "scope": scope.value},
    )
    await db.commit()
    await db.refresh(key)
    return key, secret


async def list_keys(db: AsyncSession, company: Company) -> list[ApiKey]:
    result = await db.execute(
        select(ApiKey).where(ApiKey.company_id == company.id).order_by(ApiKey.created_at.desc())
    )
    return list(result.scalars().all())


async def _get(db: AsyncSession, company: Company, key_id: uuid.UUID) -> ApiKey | None:
    return (
        await db.execute(select(ApiKey).where(ApiKey.id == key_id, ApiKey.company_id == company.id))
    ).scalar_one_or_none()


async def revoke(db: AsyncSession, company: Company, key_id: uuid.UUID, *, actor: User) -> bool:
    """False when the key is unknown to this tenant or already revoked. A
    rotated key inside its overlap can be revoked early."""
    key = await _get(db, company, key_id)
    now = datetime.now(UTC)
    if key is None or not is_live(key, now):
        return False
    key.revoked_at = now
    activity.record(
        db,
        company_id=company.id,
        type=activity.API_KEY_REVOKED,
        actor_user_id=actor.id,
        payload={"name": key.name, "prefix": key.prefix},
    )
    await db.commit()
    return True


async def rotate(
    db: AsyncSession, company: Company, key_id: uuid.UUID, *, actor: User
) -> tuple[ApiKey, str] | None:
    """A successor with the same name and scope, its secret returned once.
    The old key stops working ROTATION_OVERLAP from now. None when the key
    is unknown to this tenant or revoked; AlreadyRotating when it is in an
    overlap already (rotate the successor instead)."""
    old = await _get(db, company, key_id)
    now = datetime.now(UTC)
    if old is None or not is_live(old, now):
        return None
    if old.revoked_at is not None:
        raise AlreadyRotating
    key, secret = _mint(company, name=old.name, scope=old.scope, actor=actor)
    old.revoked_at = now + ROTATION_OVERLAP
    db.add(key)
    await db.flush()
    activity.record(
        db,
        company_id=company.id,
        type=activity.API_KEY_ROTATED,
        actor_user_id=actor.id,
        payload={
            "name": old.name,
            "prefix": old.prefix,
            "new_prefix": key.prefix,
            "old_expires_at": old.revoked_at.isoformat(),
        },
    )
    await db.commit()
    await db.refresh(key)
    return key, secret


async def authenticate(db: AsyncSession, token: str, *, write: bool = False) -> Company:
    """Resolve a bearer token to its company, or raise. ``write`` demands
    the write scope."""
    _, company = await authenticate_key(db, token, write=write)
    return company


async def authenticate_key(
    db: AsyncSession, token: str, *, write: bool = False
) -> tuple[ApiKey, Company]:
    """Like ``authenticate`` but also hands back the key, for routes that
    name the key in an audit row."""
    if not looks_like_key(token):
        raise KeyRejected
    key = (
        await db.execute(select(ApiKey).where(ApiKey.key_hash == _hash(token)))
    ).scalar_one_or_none()
    now = datetime.now(UTC)
    if key is None or not is_live(key, now):
        raise KeyRejected
    if write and key.scope is not ApiKeyScope.WRITE:
        raise ScopeTooLow
    company = await db.get(Company, key.company_id)
    if company is None:
        raise KeyRejected
    if key.last_used_at is None or now - key.last_used_at > _TOUCH_INTERVAL:
        key.last_used_at = now
        await db.commit()
    return key, company
