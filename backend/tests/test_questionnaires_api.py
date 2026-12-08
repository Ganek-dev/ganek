from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import Job
from tests.db import database_reachable

pytestmark = pytest.mark.skipif(
    not database_reachable(), reason="database not reachable (start postgres or use CI)"
)


@pytest.fixture
def multi_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mode", "multi")


async def _register(client: AsyncClient) -> str:
    """Registers a fresh company and returns its admin email."""
    email = f"admin-{uuid4().hex[:8]}@ganek-ci.dev"
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "company_name": f"Qn Co {uuid4().hex[:6]}",
            "email": email,
            "password": "a-long-secure-password",
        },
    )
    assert resp.status_code == 201, resp.text
    return email


def _payload(**overrides: object) -> dict[str, object]:
    body: dict[str, object] = {
        "name": "Frontend basics v2",
        "description": "12-question sweep across HTML, CSS and React.",
        "shuffle": False,
        "question_refs": ["py-gil-1", "js-closure-3", "css-box-2"],
    }
    body.update(overrides)
    return body


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_questionnaire_crud_lifecycle(client: AsyncClient) -> None:
    await _register(client)

    created = await client.post("/api/v1/questionnaires", json=_payload())
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["name"] == "Frontend basics v2"
    assert body["shuffle"] is False
    assert body["question_refs"] == ["py-gil-1", "js-closure-3", "css-box-2"]

    listed = await client.get("/api/v1/questionnaires")
    assert [q["id"] for q in listed.json()] == [body["id"]]

    fetched = await client.get(f"/api/v1/questionnaires/{body['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["description"].startswith("12-question")

    patched = await client.patch(
        f"/api/v1/questionnaires/{body['id']}",
        json={"shuffle": True, "question_refs": ["py-gil-1", "new-q-4"]},
    )
    assert patched.status_code == 200
    assert patched.json()["shuffle"] is True
    assert patched.json()["question_refs"] == ["py-gil-1", "new-q-4"]

    deleted = await client.delete(f"/api/v1/questionnaires/{body['id']}")
    assert deleted.status_code == 204
    assert (await client.get(f"/api/v1/questionnaires/{body['id']}")).status_code == 404


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_question_refs_are_deduped_preserving_order(client: AsyncClient) -> None:
    await _register(client)
    resp = await client.post(
        "/api/v1/questionnaires",
        json=_payload(question_refs=["a", "b", "a", "c", "b"]),
    )
    assert resp.status_code == 201
    assert resp.json()["question_refs"] == ["a", "b", "c"]


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_duplicate_name_returns_409(client: AsyncClient) -> None:
    await _register(client)
    assert (await client.post("/api/v1/questionnaires", json=_payload())).status_code == 201
    dup = await client.post("/api/v1/questionnaires", json=_payload())
    assert dup.status_code == 409
    assert "already exists" in dup.json()["detail"]


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_validation_rejects_empty_name_and_oversized_refs(client: AsyncClient) -> None:
    await _register(client)
    empty = await client.post("/api/v1/questionnaires", json=_payload(name=""))
    assert empty.status_code == 422

    too_long = await client.post(
        "/api/v1/questionnaires",
        json=_payload(name="Long refs", question_refs=[f"ref-{i}" for i in range(201)]),
    )
    assert too_long.status_code == 422


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_questionnaires_require_auth(client: AsyncClient) -> None:
    assert (await client.get("/api/v1/questionnaires")).status_code == 401
    assert (await client.post("/api/v1/questionnaires", json=_payload())).status_code == 401


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_tenant_isolation(client: AsyncClient) -> None:
    await _register(client)
    created = (await client.post("/api/v1/questionnaires", json=_payload())).json()

    await client.post("/api/v1/auth/logout")
    await _register(client)
    assert (await client.get(f"/api/v1/questionnaires/{created['id']}")).status_code == 404
    assert (
        await client.patch(f"/api/v1/questionnaires/{created['id']}", json={"name": "X"})
    ).status_code == 404
    assert (await client.get("/api/v1/questionnaires")).json() == []


def _company_question(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "prompt_md": "What does our internal tool `frobnicator` do?",
        "options": {"a": "Frobnicates", "b": "Compiles", "c": "Deploys", "d": "Nothing"},
        "correct_key": "a",
        "explanation_md": "It frobnicates, obviously.",
        "tags": ["internal"],
        "difficulty": 3,
        "time_limit_seconds": 20,
    }
    payload.update(overrides)
    return payload


@pytest.mark.usefixtures("seeded_bank", "multi_mode")
async def test_list_counts_only_what_the_quiz_would_serve(client: AsyncClient) -> None:
    """active_count skips retired, missing and blocked refs; the mix and the
    total time come from the same rows; used_by lists attached jobs."""
    await _register(client)
    kept = (await client.post("/api/v1/questions", json=_company_question())).json()
    retired = (
        await client.post(
            "/api/v1/questions",
            json=_company_question(
                prompt_md="Which tool did we retire?", difficulty=5, time_limit_seconds=45
            ),
        )
    ).json()
    assert (await client.delete(f"/api/v1/questions/{retired['id']}")).status_code == 200

    # py-gil-1 is bank difficulty 2 with the 15s default limit
    refs = ["py-gil-1", kept["id"], retired["id"], "no-such-question-9"]
    created = await client.post(
        "/api/v1/questionnaires", json=_payload(name="Mixed", question_refs=refs)
    )
    assert created.status_code == 201, created.text
    questionnaire = created.json()
    spare = await client.post("/api/v1/questionnaires", json=_payload(name="Spare"))
    assert spare.status_code == 201, spare.text

    job = await client.post(
        "/api/v1/jobs",
        json={
            "title": "SRE",
            "description_md": "On call.",
            "quiz_config": {"enabled": True, "questionnaire_id": questionnaire["id"]},
        },
    )
    assert job.status_code == 201, job.text

    rows = {row["name"]: row for row in (await client.get("/api/v1/questionnaires")).json()}
    mixed = rows["Mixed"]
    assert mixed["question_refs"] == refs  # the stored set is untouched
    assert mixed["active_count"] == 2
    assert (mixed["easy_count"], mixed["medium_count"], mixed["hard_count"]) == (1, 1, 0)
    assert mixed["total_seconds"] == 15 + 20
    assert mixed["used_by"] == [{"id": job.json()["id"], "title": "SRE", "status": "draft"}]
    # _payload's other two refs are not bank ids: only py-gil-1 resolves
    assert rows["Spare"]["active_count"] == 1
    assert rows["Spare"]["used_by"] == []

    # a company-wide block removes the bank question from what the set serves
    assert (await client.put("/api/v1/questions/bank/py-gil-1/block")).status_code == 204
    rows = {row["name"]: row for row in (await client.get("/api/v1/questionnaires")).json()}
    assert rows["Mixed"]["active_count"] == 1
    assert rows["Mixed"]["total_seconds"] == 20
    assert rows["Spare"]["active_count"] == 0


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_delete_is_refused_while_a_job_uses_the_set(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """GET names the attached jobs; DELETE answers 409 with the same list
    until every job of this company lets go; a foreign tenant's job pointing
    at the id (no FK, so only possible outside the API) is never counted."""
    owner_email = await _register(client)
    questionnaire = (await client.post("/api/v1/questionnaires", json=_payload())).json()
    job = await client.post(
        "/api/v1/jobs",
        json={
            "title": "Platform engineer",
            "description_md": "Keeps the lights on.",
            "quiz_config": {"enabled": True, "questionnaire_id": questionnaire["id"]},
        },
    )
    assert job.status_code == 201, job.text
    job_ref = {"id": job.json()["id"], "title": "Platform engineer", "status": "draft"}

    detail = await client.get(f"/api/v1/questionnaires/{questionnaire['id']}")
    assert detail.status_code == 200, detail.text
    assert detail.json()["used_by"] == [job_ref]

    refused = await client.delete(f"/api/v1/questionnaires/{questionnaire['id']}")
    assert refused.status_code == 409, refused.text
    body = refused.json()["detail"]
    assert body["code"] == "questionnaire_in_use"
    assert body["jobs"] == [job_ref]
    assert "Platform engineer" in body["message"]
    # still there
    assert (await client.get(f"/api/v1/questionnaires/{questionnaire['id']}")).status_code == 200

    # another tenant's job pointing at the id (only possible around the API)
    # never blocks this company's delete
    await client.post("/api/v1/auth/logout")
    await _register(client)
    foreign = await client.post(
        "/api/v1/jobs",
        json={"title": "Foreign role", "description_md": "Elsewhere.", "quiz_config": {}},
    )
    assert foreign.status_code == 201, foreign.text
    foreign_job = (
        await db_session.execute(select(Job).where(Job.id == foreign.json()["id"]))
    ).scalar_one()
    foreign_job.quiz_config = {**foreign_job.quiz_config, "questionnaire_id": questionnaire["id"]}
    await db_session.commit()

    await client.post("/api/v1/auth/logout")
    # back as the owner tenant: the detach is what unblocks the delete
    owner_resp = await client.post(
        "/api/v1/auth/login",
        json={"email": owner_email, "password": "a-long-secure-password"},
    )
    assert owner_resp.status_code == 200, owner_resp.text
    assert (await client.get(f"/api/v1/questionnaires/{questionnaire['id']}")).json()[
        "used_by"
    ] == [job_ref]
    assert (await client.delete(f"/api/v1/questionnaires/{questionnaire['id']}")).status_code == 409

    detach = await client.patch(
        f"/api/v1/jobs/{job.json()['id']}",
        json={"quiz_config": {"enabled": True, "questionnaire_id": None}},
    )
    assert detach.status_code == 200, detach.text
    assert (await client.get(f"/api/v1/questionnaires/{questionnaire['id']}")).json()[
        "used_by"
    ] == []
    assert (await client.delete(f"/api/v1/questionnaires/{questionnaire['id']}")).status_code == 204
