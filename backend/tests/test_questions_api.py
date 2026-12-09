from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import Application, AttemptStatus
from tests.db import database_reachable, s3_reachable
from tests.test_dashboard_api import _company_with_applicant
from tests.test_question_stats import _attempt_with_answers

pytestmark = pytest.mark.skipif(
    not database_reachable(), reason="database not reachable (start postgres or use CI)"
)

s3_required = pytest.mark.skipif(
    not s3_reachable(), reason="object storage required (start minio or use CI)"
)


@pytest.fixture
def multi_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mode", "multi")


async def _register(client: AsyncClient) -> None:
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "company_name": f"QCo {uuid4().hex[:6]}",
            "email": f"admin-{uuid4().hex[:8]}@ganek-ci.dev",
            "password": "a-long-secure-password",
        },
    )
    assert resp.status_code == 201, resp.text


def _question_payload(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "prompt_md": "What does our internal tool `frobnicator` do?",
        "options": {"a": "Frobnicates", "b": "Compiles", "c": "Deploys", "d": "Nothing"},
        "correct_key": "a",
        "explanation_md": "It frobnicates, obviously.",
        "tags": ["  Frobnication ", "internal"],
        "difficulty": 2,
        "time_limit_seconds": 20,
    }
    payload.update(overrides)
    return payload


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_question_crud_and_retire(client: AsyncClient) -> None:
    await _register(client)

    resp = await client.post("/api/v1/questions", json=_question_payload())
    assert resp.status_code == 201, resp.text
    question = resp.json()
    assert question["id"].startswith("co-")
    assert question["tags"] == ["frobnication", "internal"]  # normalized + sorted
    assert question["status"] == "active"
    assert question["correct_key"] == "a"  # recruiter-facing: allowed

    listed = (await client.get("/api/v1/questions")).json()
    assert [q["id"] for q in listed] == [question["id"]]

    resp = await client.patch(f"/api/v1/questions/{question['id']}", json={"difficulty": 5})
    assert resp.status_code == 200
    assert resp.json()["difficulty"] == 5

    resp = await client.delete(f"/api/v1/questions/{question['id']}")
    assert resp.status_code == 200
    assert resp.json()["status"] == "retired"

    # unretire restores active; the question keeps its id and content
    resp = await client.post(f"/api/v1/questions/{question['id']}/unretire")
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "active"
    assert resp.json()["id"] == question["id"]
    assert resp.json()["difficulty"] == 5

    resp = await client.post("/api/v1/questions/co-does-not-exist/unretire")
    assert resp.status_code == 404


@s3_required
@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_edit_in_place_until_a_candidate_answers_then_duplicate(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Owner decision 2026-12-08: PATCH edits in place until the first answer,
    then answers 409 and Duplicate and edit takes over: new id, old one retired,
    questionnaires swapped in position."""
    application_id, _, _ = await _company_with_applicant(client)
    question = (await client.post("/api/v1/questions", json=_question_payload())).json()
    assert question["answered"] is False
    qid = question["id"]

    resp = await client.patch(f"/api/v1/questions/{qid}", json={"prompt_md": "What does frob do?"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["prompt_md"] == "What does frob do?"
    assert resp.json()["answered"] is False

    questionnaire = (
        await client.post(
            "/api/v1/questionnaires",
            json={"name": "Internal", "question_refs": ["py-gil-1", qid, "js-closure-3"]},
        )
    ).json()

    application = (
        await db_session.execute(select(Application).where(Application.id == application_id))
    ).scalar_one()
    await _attempt_with_answers(
        db_session, application, status=AttemptStatus.COMPLETED, answers=[(qid, True, 8)]
    )

    listed = {q["id"]: q for q in (await client.get("/api/v1/questions")).json()}
    assert listed[qid]["answered"] is True

    resp = await client.patch(f"/api/v1/questions/{qid}", json={"prompt_md": "Changed again?"})
    assert resp.status_code == 409, resp.text
    assert "Duplicate and edit" in resp.json()["detail"]
    assert listed[qid]["prompt_md"] == "What does frob do?"  # nothing moved

    resp = await client.post(
        f"/api/v1/questions/{qid}/duplicate",
        json=_question_payload(prompt_md="What does the frobnicator do now?", difficulty=4),
    )
    assert resp.status_code == 201, resp.text
    replacement = resp.json()
    assert replacement["id"] != qid
    assert replacement["prompt_md"] == "What does the frobnicator do now?"
    assert replacement["difficulty"] == 4
    assert replacement["status"] == "active"
    assert replacement["answered"] is False

    listed = {q["id"]: q for q in (await client.get("/api/v1/questions")).json()}
    assert listed[qid]["status"] == "retired"
    assert listed[qid]["prompt_md"] == "What does frob do?"  # past results keep the old text
    refs = (await client.get(f"/api/v1/questionnaires/{questionnaire['id']}")).json()[
        "question_refs"
    ]
    assert refs == ["py-gil-1", replacement["id"], "js-closure-3"]


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_bank_show_filter_follows_the_blocklist(client: AsyncClient) -> None:
    await _register(client)
    page = (await client.get("/api/v1/questions/bank?limit=200")).json()
    ids = [row["id"] for row in page["items"]]
    assert "py-gil-1" in ids

    # nothing blocked yet: the blocked view is empty, the active view is the bank
    assert (await client.get("/api/v1/questions/bank?blocked=true")).json()["total"] == 0
    assert (await client.get("/api/v1/questions/bank?blocked=false")).json()["total"] == page[
        "total"
    ]

    resp = await client.put("/api/v1/questions/bank/py-gil-1/block")
    assert resp.status_code == 204

    blocked = (await client.get("/api/v1/questions/bank?blocked=true")).json()
    assert [row["id"] for row in blocked["items"]] == ["py-gil-1"]
    assert blocked["items"][0]["blocked"] is True

    active = (await client.get("/api/v1/questions/bank?blocked=false&limit=200")).json()
    assert active["total"] == page["total"] - 1
    assert "py-gil-1" not in [row["id"] for row in active["items"]]

    # the unfiltered view keeps both and flags the blocked row
    both = (await client.get("/api/v1/questions/bank?limit=200")).json()
    assert both["total"] == page["total"]
    assert next(row for row in both["items"] if row["id"] == "py-gil-1")["blocked"] is True


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_bank_coverage_counts_each_tag_by_level(client: AsyncClient) -> None:
    """The tag select and the coverage strip read one grouped count: per tag
    the levels add up to the total, each level matches the filtered bank, and
    the company blocklist is reported beside the numbers, never subtracted."""
    await _register(client)
    page = (await client.get("/api/v1/questions/bank?limit=1")).json()
    coverage = page["coverage"]
    assert [row["tag"] for row in coverage] == page["tags"]
    assert len(coverage) > 0

    python = next(row for row in coverage if row["tag"] == "python")
    bank_python = (await client.get("/api/v1/questions/bank?tag=python")).json()["total"]
    assert python["total"] == bank_python > 0
    assert sum(python["by_difficulty"].values()) == python["total"]
    for level, count in python["by_difficulty"].items():
        at_level = await client.get(f"/api/v1/questions/bank?tag=python&difficulty={level}")
        assert at_level.json()["total"] == count, level
    assert python["blocked"] == 0

    assert (await client.put("/api/v1/questions/bank/py-gil-1/block")).status_code == 204
    after = (await client.get("/api/v1/questions/bank?limit=1")).json()["coverage"]
    python_after = next(row for row in after if row["tag"] == "python")
    assert python_after["total"] == python["total"]
    assert python_after["by_difficulty"] == python["by_difficulty"]
    assert python_after["blocked"] == 1


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_question_validation(client: AsyncClient) -> None:
    await _register(client)
    bad = _question_payload(options={"a": "One", "b": "Two"})
    assert (await client.post("/api/v1/questions", json=bad)).status_code == 422
    bad = _question_payload(correct_key="e")
    assert (await client.post("/api/v1/questions", json=bad)).status_code == 422
    bad = _question_payload(tags=[])
    assert (await client.post("/api/v1/questions", json=bad)).status_code == 422


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_resolve_returns_bank_and_own_questions_in_order(
    client: AsyncClient,
) -> None:
    await _register(client)
    company_q = (await client.post("/api/v1/questions", json=_question_payload())).json()
    ids = ",".join(["py-gil-1", company_q["id"], "missing-ref"])

    resp = await client.get(f"/api/v1/questions/resolve?ids={ids}")
    assert resp.status_code == 200
    rows = resp.json()
    # missing/unknown refs are silently omitted; own order preserved
    assert [r["id"] for r in rows] == ["py-gil-1", company_q["id"]]

    bank_row = next(r for r in rows if r["id"] == "py-gil-1")
    assert bank_row["source"] == "seed"
    assert "correct_key" not in bank_row  # never the answer key
    # the option texts, for the builder's candidate preview
    assert isinstance(bank_row["options"], dict) and len(bank_row["options"]) >= 2

    company_row = next(r for r in rows if r["id"] == company_q["id"])
    assert company_row["source"] == "company"


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_resolve_does_not_leak_other_workspaces_questions(
    client: AsyncClient,
) -> None:
    await _register(client)
    company_q = (await client.post("/api/v1/questions", json=_question_payload())).json()

    await client.post("/api/v1/auth/logout")
    await _register(client)
    resp = await client.get(f"/api/v1/questions/resolve?ids={company_q['id']}")
    assert resp.status_code == 200
    assert resp.json() == []


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_resolve_requires_auth(client: AsyncClient) -> None:
    assert (await client.get("/api/v1/questions/resolve?ids=py-gil-1")).status_code == 401


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_usage_counts_questionnaires_that_reference_each_id(
    client: AsyncClient,
) -> None:
    await _register(client)
    await client.post(
        "/api/v1/questionnaires",
        json={"name": "A", "question_refs": ["py-gil-1", "js-closure-3"]},
    )
    await client.post(
        "/api/v1/questionnaires",
        json={"name": "B", "question_refs": ["py-gil-1"]},
    )
    resp = await client.get("/api/v1/questions/usage?ids=py-gil-1,js-closure-3,ghost-ref")
    assert resp.status_code == 200
    # ghost-ref has zero usage → omitted from the response
    assert resp.json() == {"py-gil-1": 2, "js-closure-3": 1}


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_usage_is_tenant_scoped(client: AsyncClient) -> None:
    await _register(client)
    await client.post(
        "/api/v1/questionnaires",
        json={"name": "Mine", "question_refs": ["py-gil-1"]},
    )
    await client.post("/api/v1/auth/logout")
    await _register(client)
    resp = await client.get("/api/v1/questions/usage?ids=py-gil-1")
    assert resp.status_code == 200
    assert resp.json() == {}


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_usage_requires_auth(client: AsyncClient) -> None:
    assert (await client.get("/api/v1/questions/usage?ids=py-gil-1")).status_code == 401


@pytest.mark.usefixtures("migrated_db", "multi_mode")
async def test_questions_are_tenant_scoped(client: AsyncClient) -> None:
    await _register(client)
    question = (await client.post("/api/v1/questions", json=_question_payload())).json()

    await client.post("/api/v1/auth/logout")
    await _register(client)
    assert (await client.get("/api/v1/questions")).json() == []
    assert (await client.get(f"/api/v1/questions/{question['id']}")).status_code == 405
    assert (
        await client.patch(f"/api/v1/questions/{question['id']}", json={"difficulty": 4})
    ).status_code == 404
    assert (
        await client.post(f"/api/v1/questions/{question['id']}/duplicate", json=_question_payload())
    ).status_code == 404
    assert (await client.delete(f"/api/v1/questions/{question['id']}")).status_code == 404
