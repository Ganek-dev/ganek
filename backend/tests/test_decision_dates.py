"""Decision date on the candidate status page: the date promised when the
candidate applied (applied + the company's decision window at that moment),
or the team's own date for one application. A later window change applies
to new applicants only. A date, never a timestamp."""

import asyncio
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic.config import Config as AlembicConfig
from httpx import AsyncClient
from sqlalchemy import insert, text, update
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from app.core.config import settings
from app.models import Application, Candidate, Company, Job
from app.services import decision_dates
from tests.db import database_reachable, s3_reachable
from tests.test_attempt_reissue import (
    _apply_with_quiz,
    _login_and_get_application,
    _publish_job_and_apply,
    _register_admin,
)

BACKEND_DIR = Path(__file__).parents[1]

db_required = pytest.mark.skipif(
    not (database_reachable() and s3_reachable()),
    reason="database and object storage required (start postgres+minio or use CI)",
)


@pytest.fixture
def multi_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mode", "multi")


def _company(stored: dict[str, Any] | None) -> Company:
    return Company(name="x", slug="x", settings=stored)


def _application(
    created_at: datetime, override: date | None = None, promised: date | None = None
) -> Application:
    return Application(created_at=created_at, decision_expected_on=override, promised_on=promised)


# --- DB-free ----------------------------------------------------------------


def test_window_defaults_to_fourteen_days_and_ignores_junk() -> None:
    assert decision_dates.window_days(_company(None)) == 14
    assert decision_dates.window_days(_company({})) == 14
    assert decision_dates.window_days(_company({"decision_window_days": 21})) == 21
    for junk in (0, 91, -3, "10", True, 7.5):
        assert decision_dates.window_days(_company({"decision_window_days": junk})) == 14


def test_date_is_applied_day_plus_the_window() -> None:
    applied = datetime(2026, 10, 28, 9, 30, tzinfo=UTC)
    app = _application(applied)
    assert decision_dates.decision_expected_on(app, _company(None)) == date(2026, 11, 11)
    assert decision_dates.decision_expected_on(app, _company({"decision_window_days": 5})) == date(
        2026, 11, 2
    )


def test_applied_day_is_taken_in_utc() -> None:
    # 23:30 at UTC-5 is already the next day in UTC: one day, one answer
    from zoneinfo import ZoneInfo

    applied = datetime(2026, 10, 28, 23, 30, tzinfo=ZoneInfo("America/New_York"))
    app = _application(applied)
    assert decision_dates.applied_on(app) == date(2026, 10, 29)
    assert decision_dates.decision_expected_on(app, _company(None)) == date(2026, 11, 12)


def test_the_teams_own_date_wins_over_the_window() -> None:
    applied = datetime(2026, 10, 28, 9, 30, tzinfo=UTC)
    app = _application(applied, override=date(2026, 12, 1))
    assert decision_dates.decision_expected_on(app, _company({"decision_window_days": 3})) == date(
        2026, 12, 1
    )


def test_the_promise_outlives_a_window_change() -> None:
    applied = datetime(2026, 10, 28, 9, 30, tzinfo=UTC)
    app = _application(applied, promised=date(2026, 11, 11))
    # the team shortened the window to 5 days after this candidate applied
    assert decision_dates.decision_expected_on(app, _company({"decision_window_days": 5})) == date(
        2026, 11, 11
    )
    # the team's own date still wins over the promise
    app = _application(applied, override=date(2026, 12, 1), promised=date(2026, 11, 11))
    assert decision_dates.decision_expected_on(app, _company(None)) == date(2026, 12, 1)


def test_a_new_application_is_promised_today_plus_the_window() -> None:
    today = date(2026, 12, 8)
    company = _company({"decision_window_days": 5})
    assert decision_dates.promise_for_new_application(company, today) == date(2026, 12, 13)
    assert decision_dates.promise_for_new_application(_company(None), today) == date(2026, 12, 22)


def test_override_bounds() -> None:
    app = _application(datetime(2026, 10, 28, 9, 30, tzinfo=UTC))
    assert decision_dates.override_problem(app, date(2026, 10, 28)) is None
    assert decision_dates.override_problem(app, date(2027, 10, 28)) is None
    assert decision_dates.override_problem(app, date(2026, 10, 27)) is not None
    assert decision_dates.override_problem(app, date(2027, 10, 29)) is not None


# --- API ---------------------------------------------------------------------


@db_required
@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_status_page_follows_the_setting_and_the_per_application_date(
    client: AsyncClient,
) -> None:
    applied, creds = await _apply_with_quiz(client, with_quiz=False)
    status_url = f"/api/v1/public/applications/{applied['status_token']}"
    first = (await client.get(status_url)).json()
    applied_day = datetime.fromisoformat(first["applied_at"]).astimezone(UTC).date()
    assert first["decision_expected_by"] == (applied_day + timedelta(days=14)).isoformat()
    assert first["decision_overdue"] is False
    # the apply response carries the same day, for the success panel
    assert applied["decision_expected_by"] == first["decision_expected_by"]

    application = await _login_and_get_application(client, creds)
    assert application["decision_expected_on"] is None
    promised = (applied_day + timedelta(days=14)).isoformat()
    resp = await client.patch("/api/v1/company/settings", json={"decision_window_days": 30})
    assert resp.status_code == 200, resp.text
    # the candidate already waiting keeps the date they were promised
    assert (await client.get(status_url)).json()["decision_expected_by"] == promised

    own = (applied_day + timedelta(days=45)).isoformat()
    resp = await client.put(
        f"/api/v1/applications/{application['id']}/decision-date",
        json={"decision_expected_on": own},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["decision_expected_on"] == own
    assert (await client.get(status_url)).json()["decision_expected_by"] == own

    # null hands the date back to the promise, not to the new window
    resp = await client.put(
        f"/api/v1/applications/{application['id']}/decision-date",
        json={"decision_expected_on": None},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["decision_expected_on"] is None
    assert (await client.get(status_url)).json()["decision_expected_by"] == promised


@db_required
@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_a_new_window_applies_to_new_applicants_only(client: AsyncClient) -> None:
    creds, slug = await _register_admin(client)
    first = await _publish_job_and_apply(client, slug, {"title": "Backend Engineer"})
    assert (await client.post("/api/v1/auth/login", json=creds)).status_code == 200
    resp = await client.patch("/api/v1/company/settings", json={"decision_window_days": 5})
    assert resp.status_code == 200, resp.text
    second = await _publish_job_and_apply(client, slug, {"title": "Data Engineer"})

    for applied, window in ((first, 14), (second, 5)):
        status = (await client.get(f"/api/v1/public/applications/{applied['status_token']}")).json()
        applied_day = datetime.fromisoformat(status["applied_at"]).astimezone(UTC).date()
        assert status["decision_expected_by"] == (applied_day + timedelta(days=window)).isoformat()
        assert status["decision_overdue"] is False


@db_required
@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_decision_window_setting_range(client: AsyncClient) -> None:
    _, creds = await _apply_with_quiz(client, with_quiz=False)
    assert (await client.post("/api/v1/auth/login", json=creds)).status_code == 200
    for bad in (0, 91):
        resp = await client.patch("/api/v1/company/settings", json={"decision_window_days": bad})
        assert resp.status_code == 422
    resp = await client.patch("/api/v1/company/settings", json={"decision_window_days": 10})
    assert resp.status_code == 200
    assert (await client.get("/api/v1/company")).json()["settings"]["decision_window_days"] == 10
    # the any-role summary carries the effective window for the applicant panel
    assert (await client.get("/api/v1/company/summary")).json()["decision_window_days"] == 10
    resp = await client.patch("/api/v1/company/settings", json={"decision_window_days": None})
    assert "decision_window_days" not in (await client.get("/api/v1/company")).json()["settings"]
    assert (await client.get("/api/v1/company/summary")).json()["decision_window_days"] == 14


@db_required
@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_decision_date_before_applying_is_refused(client: AsyncClient) -> None:
    _, creds = await _apply_with_quiz(client, with_quiz=False)
    application = await _login_and_get_application(client, creds)
    resp = await client.put(
        f"/api/v1/applications/{application['id']}/decision-date",
        json={"decision_expected_on": "2020-01-01"},
    )
    assert resp.status_code == 422
    assert "before the application" in resp.json()["detail"]


@db_required
@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_a_passed_date_reads_overdue_until_decided(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    applied, creds = await _apply_with_quiz(client, with_quiz=False)
    status_url = f"/api/v1/public/applications/{applied['status_token']}"
    application = await _login_and_get_application(client, creds)
    await db_session.execute(
        update(Application)
        .where(Application.id == UUID(str(application["id"])))
        .values(
            created_at=datetime.now(UTC) - timedelta(days=20),
            promised_on=(datetime.now(UTC) - timedelta(days=6)).date(),
        )
    )
    await db_session.commit()
    assert (await client.get(status_url)).json()["decision_overdue"] is True

    resp = await client.patch(
        f"/api/v1/applications/{application['id']}/stage", json={"stage": "hired"}
    )
    assert resp.status_code == 200, resp.text
    assert (await client.get(status_url)).json()["decision_overdue"] is False


@db_required
@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_quiz_state_carries_the_status_page_date(client: AsyncClient) -> None:
    applied, creds = await _apply_with_quiz(client)
    quiz_url = f"/api/v1/public/quiz/{applied['quiz_token']}"
    status_url = f"/api/v1/public/applications/{applied['status_token']}"
    state = (await client.get(quiz_url)).json()
    assert state["decision_expected_by"] is not None
    assert (
        state["decision_expected_by"]
        == (await client.get(status_url)).json()["decision_expected_by"]
    )
    assert "correct_key" not in str(state)

    application = await _login_and_get_application(client, creds)
    applied_day = date.fromisoformat(state["decision_expected_by"]) - timedelta(days=14)
    own = (applied_day + timedelta(days=20)).isoformat()
    resp = await client.put(
        f"/api/v1/applications/{application['id']}/decision-date",
        json={"decision_expected_on": own},
    )
    assert resp.status_code == 200, resp.text
    assert (await client.get(quiz_url)).json()["decision_expected_by"] == own

    # a closed application promises nothing
    resp = await client.patch(
        f"/api/v1/applications/{application['id']}/stage", json={"stage": "hired"}
    )
    assert resp.status_code == 200, resp.text
    assert (await client.get(quiz_url)).json()["decision_expected_by"] is None


def _alembic() -> AlembicConfig:
    cfg = AlembicConfig(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return cfg


@pytest.mark.skipif(not database_reachable(), reason="database required")
@pytest.mark.usefixtures("migrated_db")
def test_0059_backfills_the_date_each_status_page_shows_today() -> None:
    """Existing rows get applied + the company's window as it stands at
    migration time, junk windows fall back to 14, and a team date is left
    alone (it still wins at read time)."""
    cfg = _alembic()
    command.downgrade(cfg, "0058")
    applied = datetime(2026, 11, 30, 23, 30, tzinfo=UTC)
    seeded: dict[UUID, date] = {}
    try:

        async def _seed() -> None:
            engine = create_async_engine(settings.database_url, poolclass=NullPool)
            async with engine.begin() as conn:
                for window, expected_days in ((5, 5), (None, 14), ("10", 14), (120, 14)):
                    company_id = uuid4()
                    stored = {} if window is None else {"decision_window_days": window}
                    await conn.execute(
                        insert(Company.__table__).values(
                            id=company_id,
                            slug=f"pre-{company_id.hex[:8]}",
                            name="Pre Co",
                            settings=stored,
                        )
                    )
                    job_id, candidate_id, application_id = uuid4(), uuid4(), uuid4()
                    await conn.execute(
                        insert(Job.__table__).values(
                            id=job_id, company_id=company_id, slug="role", title="Role"
                        )
                    )
                    await conn.execute(
                        insert(Candidate.__table__).values(
                            id=candidate_id,
                            company_id=company_id,
                            email=f"pre-{candidate_id.hex[:8]}@ganek-ci.dev",
                            name="Pre Candidate",
                        )
                    )
                    # Core insert: column defaults apply; promised_on has none,
                    # so the statement leaves it out (the column is gone at 0058)
                    await conn.execute(
                        insert(Application.__table__).values(
                            id=application_id,
                            company_id=company_id,
                            job_id=job_id,
                            candidate_id=candidate_id,
                            created_at=applied,
                        )
                    )
                    seeded[application_id] = applied.date() + timedelta(days=expected_days)
            await engine.dispose()

        asyncio.run(_seed())
    finally:
        command.upgrade(cfg, "head")

    async def _check() -> dict[UUID, date]:
        engine = create_async_engine(settings.database_url, poolclass=NullPool)
        async with engine.connect() as conn:
            rows = (
                await conn.execute(
                    text("SELECT id, promised_on FROM applications WHERE id = ANY(:ids)"),
                    {"ids": list(seeded)},
                )
            ).all()
        await engine.dispose()
        return {r[0]: r[1] for r in rows}

    assert asyncio.run(_check()) == seeded
