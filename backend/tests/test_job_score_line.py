"""jobs.score_line (0058): the recruiter's own per-job line, 0-100 or none.
Visualisation only - it round-trips through the job API and nothing else
reads it."""

from uuid import uuid4

import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import Company, Job
from app.schemas.jobs import JobCreate, JobOut, JobUpdate
from tests.db import database_reachable

needs_db = pytest.mark.skipif(
    not database_reachable(), reason="database not reachable (start postgres or use CI)"
)


@pytest.fixture
def multi_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mode", "multi")


@pytest.mark.parametrize("value", [0, 1, 70, 100, None])
def test_score_line_accepts_the_range_and_none(value: int | None) -> None:
    assert JobCreate(title="Engineer", score_line=value).score_line == value
    assert JobUpdate(score_line=value).score_line == value


@pytest.mark.parametrize("value", [-1, 101, 1000, 59.5, "high"])
def test_score_line_refuses_values_outside_the_range(value: object) -> None:
    with pytest.raises(ValidationError):
        JobCreate(title="Engineer", score_line=value)  # type: ignore[arg-type]
    with pytest.raises(ValidationError):
        JobUpdate(score_line=value)  # type: ignore[arg-type]


def test_score_line_defaults_to_no_line() -> None:
    assert JobCreate(title="Engineer").score_line is None
    # left out of an update = untouched, an explicit null = remove the line
    assert "score_line" not in JobUpdate(title="Engineer").model_dump(exclude_unset=True)
    assert JobUpdate(score_line=None).model_dump(exclude_unset=True) == {"score_line": None}
    assert JobOut.model_fields["score_line"].default is None


async def _register(client: AsyncClient) -> str:
    name = f"Line Co {uuid4().hex[:6]}"
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "company_name": name,
            "email": f"admin-{uuid4().hex[:8]}@ganek-ci.dev",
            "password": "a-long-secure-password",
        },
    )
    assert resp.status_code == 201, resp.text
    return name.lower().replace(" ", "-")


@needs_db
@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_score_line_roundtrips_through_the_job_api(client: AsyncClient) -> None:
    slug = await _register(client)
    created = await client.post("/api/v1/jobs", json={"title": "Platform Engineer"})
    assert created.status_code == 201, created.text
    job = created.json()
    assert job["score_line"] is None

    resp = await client.patch(f"/api/v1/jobs/{job['id']}", json={"score_line": 70})
    assert resp.status_code == 200, resp.text
    assert resp.json()["score_line"] == 70

    # an unrelated edit leaves the line alone
    resp = await client.patch(f"/api/v1/jobs/{job['id']}", json={"location": "Berlin"})
    assert resp.json()["score_line"] == 70
    assert (await client.get(f"/api/v1/jobs/{job['id']}")).json()["score_line"] == 70
    listed = (await client.get("/api/v1/jobs")).json()
    assert [row["score_line"] for row in listed if row["id"] == job["id"]] == [70]

    for bad in (-1, 101):
        resp = await client.patch(f"/api/v1/jobs/{job['id']}", json={"score_line": bad})
        assert resp.status_code == 422, resp.text
    assert (
        await client.post("/api/v1/jobs", json={"title": "X", "score_line": 101})
    ).status_code == 422

    # the copy keeps the line with the rest of the quiz setup
    copy = (await client.post(f"/api/v1/jobs/{job['id']}/duplicate")).json()
    assert copy["score_line"] == 70

    # team only: the public posting never carries it
    assert (await client.post(f"/api/v1/jobs/{job['id']}/publish")).status_code == 200
    public = await client.get(f"/api/v1/public/companies/{slug}/jobs/{job['slug']}")
    assert public.status_code == 200, public.text
    assert "score_line" not in public.text

    resp = await client.patch(f"/api/v1/jobs/{job['id']}", json={"score_line": None})
    assert resp.status_code == 200, resp.text
    assert resp.json()["score_line"] is None

    created = await client.post("/api/v1/jobs", json={"title": "Data Engineer", "score_line": 0})
    assert created.status_code == 201, created.text
    assert created.json()["score_line"] == 0


@needs_db
@pytest.mark.usefixtures("migrated_db")
async def test_database_refuses_a_line_outside_the_range(db_session: AsyncSession) -> None:
    company = Company(slug=f"lineco-{uuid4().hex[:8]}", name="Line Co")
    db_session.add(company)
    await db_session.commit()
    db_session.add(Job(company_id=company.id, slug="over", title="Over", score_line=101))
    with pytest.raises(IntegrityError):
        await db_session.commit()
    await db_session.rollback()
