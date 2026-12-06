from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic.config import Config as AlembicConfig
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from app.core.config import settings
from app.core.db import get_db
from app.main import app

# the whole suite shares one client IP - blanket limits would flake tests;
# the dedicated rate-limit tests re-enable explicitly
settings.rate_limit_enabled = False


@pytest.fixture(autouse=True)
def _eager_outbox(monkeypatch: pytest.MonkeyPatch) -> None:
    """Deliver queued email inline (emulating an instant worker) so API
    tests keep asserting against monkeypatched email_service senders.
    The outbox/worker tests flip this back off to exercise the real path."""
    from app.services import outbox

    monkeypatch.setattr(outbox, "EAGER_DELIVERY_FOR_TESTS", True)


BACKEND_DIR = Path(__file__).parents[1]


@pytest.fixture(scope="session")
def bucket() -> None:
    import time

    from app.services import storage

    last: Exception | None = None
    for _ in range(20):
        try:
            storage.ensure_bucket()
            return
        except Exception as exc:  # noqa: BLE001 - minio may still be starting
            last = exc
            time.sleep(0.5)
    raise RuntimeError(f"minio never became ready: {last}")


@pytest.fixture(scope="session", autouse=True)
def worker_database() -> None:
    """Under pytest-xdist, recreate this worker's own database (named by the
    rootdir conftest.py) and migrate it, like CI's fresh container. Migrating
    here, not only in migrated_db, keeps a test that forgets that fixture
    from landing first on an empty schema. Serial runs, and runs without a
    reachable postgres, skip this."""
    import asyncio
    import os

    from sqlalchemy import text
    from sqlalchemy.engine import make_url

    from tests.db import database_reachable

    if not os.environ.get("PYTEST_XDIST_WORKER") or not database_reachable():
        return
    url = make_url(settings.database_url)
    name = url.database
    assert name and name.replace("_", "").isalnum(), name

    async def _run() -> None:
        # CREATE/DROP DATABASE cannot run in a transaction: AUTOCOMMIT
        engine = create_async_engine(
            url.set(database="postgres"), poolclass=NullPool, isolation_level="AUTOCOMMIT"
        )
        async with engine.connect() as conn:
            await conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
            await conn.execute(text(f'CREATE DATABASE "{name}"'))
        await engine.dispose()

    asyncio.run(_run())
    _upgrade_head()


def _upgrade_head() -> None:
    cfg = AlembicConfig(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(cfg, "head")


@pytest.fixture(scope="session")
def migrated_db(worker_database: None) -> None:
    _upgrade_head()


@pytest.fixture(scope="session")
def seeded_bank(migrated_db: None) -> None:
    """Seed the question bank once per test session (own loop, own engine)."""
    import asyncio

    from app.services.seed import questions_dir, seed_questions

    async def _run() -> None:
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            directory = questions_dir()
            assert directory is not None, "question bank must exist in the checkout"
            await seed_questions(db, directory)
        await engine.dispose()

    asyncio.run(_run())


@pytest.fixture
async def db_session() -> AsyncIterator[AsyncSession]:
    """Direct database session for service/dependency-level tests."""
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as session:
        yield session
    await engine.dispose()


@pytest.fixture
async def client() -> AsyncIterator[AsyncClient]:
    """HTTP client against the app with a per-test database engine.

    NullPool + a fresh engine per test avoids asyncpg connections leaking
    across pytest-asyncio event loops. The engine connects lazily, so
    DB-free tests (e.g. health) never touch postgres.
    """
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def _get_db() -> AsyncIterator[AsyncSession]:
        async with factory() as session:
            yield session

    app.dependency_overrides[get_db] = _get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()
    await engine.dispose()
