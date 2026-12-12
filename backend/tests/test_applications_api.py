from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient, Response
from itsdangerous import SignatureExpired
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core import security
from app.core.config import settings
from app.models import Application, ApplicationStage, EmailOutbox
from app.services import email as email_service
from app.services import erasure, private_links
from tests.db import database_reachable, s3_reachable
from tests.helpers import upload_pdf

pytestmark = pytest.mark.skipif(
    not (database_reachable() and s3_reachable()),
    reason="database and object storage required (start postgres+minio or use CI)",
)

PDF_BYTES = b"%PDF-1.4 fake but good enough for a smoke"


@pytest.fixture
def multi_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mode", "multi")


async def _publishing_company(client: AsyncClient, *, with_quiz: bool = False) -> tuple[str, str]:
    """Registers a company with one published job; returns (company_slug, job_slug)."""
    name = f"Apply Co {uuid4().hex[:6]}"
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "company_name": name,
            "email": f"admin-{uuid4().hex[:8]}@ganek-ci.dev",
            "password": "a-long-secure-password",
        },
    )
    assert resp.status_code == 201, resp.text
    job_payload: dict[str, object] = {"title": "Backend Engineer"}
    if with_quiz:
        job_payload["tags"] = ["python"]
        job_payload["quiz_config"] = {"enabled": True, "question_count": 3}
    job = (await client.post("/api/v1/jobs", json=job_payload)).json()
    assert (await client.post(f"/api/v1/jobs/{job['id']}/publish")).status_code == 200
    await client.post("/api/v1/auth/logout")
    return name.lower().replace(" ", "-"), job["slug"]


async def _uploaded_cv(client: AsyncClient, company_slug: str, job_slug: str) -> str:
    resp = await client.post(
        f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply/upload-url"
    )
    assert resp.status_code == 200, resp.text
    ticket = resp.json()
    assert ticket["object_key"].startswith("cvs/")
    assert (await upload_pdf(ticket, PDF_BYTES)).is_success
    return str(ticket["object_key"])


def _submission(object_key: str, **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "name": "Jane Applicant",
        "email": f"jane-{uuid4().hex[:8]}@ganek-ci.dev",
        "message": "Excited to apply!",
        "github": "https://github.com/jane",
        "cv_object_key": object_key,
        "cv_filename": "jane-cv.pdf",
    }
    payload.update(overrides)
    return payload


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_full_application_flow(client: AsyncClient) -> None:
    company_slug, job_slug = await _publishing_company(client)
    key = await _uploaded_cv(client, company_slug, job_slug)
    apply_url = f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply"

    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    resp = await client.post(apply_url, json=_submission(key, email=email))
    assert resp.status_code == 201, resp.text

    # same candidate applying to the same job again → 409
    key2 = await _uploaded_cv(client, company_slug, job_slug)
    resp = await client.post(apply_url, json=_submission(key2, email=email))
    assert resp.status_code == 409


async def _private_link_rows(email: str) -> list[EmailOutbox]:
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine)() as db:
            rows = await db.execute(
                select(EmailOutbox)
                .where(
                    EmailOutbox.kind == private_links.KIND,
                    EmailOutbox.payload["to"].astext == email,
                )
                .order_by(EmailOutbox.created_at)
            )
            return list(rows.scalars())
    finally:
        await engine.dispose()


@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_duplicate_apply_resends_the_private_links_once_per_window(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Card "Duplicate application: recover instead of dead end": the links
    go to the address on file, at most once per window, and the page answer
    carries no application detail and never changes."""
    resent: list[dict[str, object]] = []
    monkeypatch.setattr(email_service, "send_private_links", lambda **kwargs: resent.append(kwargs))
    company_slug, job_slug = await _publishing_company(client, with_quiz=True)
    apply_url = f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply"
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"

    async def apply(**overrides: object) -> Response:
        key = await _uploaded_cv(client, company_slug, job_slug)
        return await client.post(apply_url, json=_submission(key, email=email, **overrides))

    first = await apply()
    assert first.status_code == 201, first.text
    assert resent == []

    again = await apply(name="Someone Else")
    assert again.status_code == 409
    assert again.json() == {
        "detail": "You already applied with this email. We've sent your private links again."
    }
    # nothing about the application rides on the response
    assert first.json()["status_token"] not in again.text
    assert first.json()["quiz_token"] not in again.text

    assert len(resent) == 1
    mail = resent[0]
    assert mail["to"] == email
    # addressed to the name on file, not to whatever the second submit typed
    assert mail["candidate_name"] == "Jane Applicant"
    assert mail["job_title"] == "Backend Engineer"
    assert "/application/" in str(mail["status_url"])
    # the assessment is still open, so its link rides along: a fresh signed
    # token (timestamped) for the same attempt as the one issued at apply
    attempt_part = first.json()["quiz_token"].split(".")[0]
    assert f"/quiz/{attempt_part}." in str(mail["quiz_url"])
    assert mail["quiz_expires_at"] is not None

    # inside the window: same answer, no second mail
    third = await apply()
    assert (third.status_code, third.json()) == (again.status_code, again.json())
    assert len(resent) == 1
    rows = await _private_link_rows(email)
    assert len(rows) == 1

    # once the window has passed the next duplicate mails again
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine)() as db:
            await db.execute(
                update(EmailOutbox)
                .where(EmailOutbox.id == rows[0].id)
                .values(
                    created_at=datetime.now(UTC)
                    - private_links.RESEND_WINDOW
                    - timedelta(minutes=1)
                )
            )
            await db.commit()
    finally:
        await engine.dispose()
    fourth = await apply()
    assert (fourth.status_code, fourth.json()) == (again.status_code, again.json())
    assert len(resent) == 2
    assert len(await _private_link_rows(email)) == 2


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_duplicate_apply_without_assessment_resends_the_status_link_only(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    resent: list[dict[str, object]] = []
    monkeypatch.setattr(email_service, "send_private_links", lambda **kwargs: resent.append(kwargs))
    company_slug, job_slug = await _publishing_company(client)
    apply_url = f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply"
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    for expected in (201, 409):
        key = await _uploaded_cv(client, company_slug, job_slug)
        resp = await client.post(apply_url, json=_submission(key, email=email))
        assert resp.status_code == expected, resp.text
    assert len(resent) == 1
    assert resent[0]["quiz_url"] is None and resent[0]["quiz_expires_at"] is None
    assert "/application/" in str(resent[0]["status_url"])

    # a first application from a new address mails no links again
    key = await _uploaded_cv(client, company_slug, job_slug)
    other = await client.post(apply_url, json=_submission(key))
    assert other.status_code == 201
    assert len(resent) == 1


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_apply_rejects_missing_or_foreign_cv(client: AsyncClient) -> None:
    company_slug, job_slug = await _publishing_company(client)
    apply_url = f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply"

    # nonexistent upload
    resp = await client.post(apply_url, json=_submission(f"cvs/{uuid4()}/{uuid4().hex}.pdf"))
    assert resp.status_code == 422

    # key outside the cvs/ namespace of this company
    resp = await client.post(apply_url, json=_submission("something/else.pdf"))
    assert resp.status_code == 422


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_apply_rejects_oversized_cv(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    company_slug, job_slug = await _publishing_company(client)
    key = await _uploaded_cv(client, company_slug, job_slug)
    monkeypatch.setattr(settings, "cv_max_size_mb", 0)
    resp = await client.post(
        f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply",
        json=_submission(key),
    )
    assert resp.status_code == 422
    assert "limit" in resp.json()["detail"]


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_bucket_itself_rejects_uploads_above_the_cap(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The presigned POST policy carries content-length-range, so an
    oversized body never lands in the bucket (no 24h orphan window)."""
    monkeypatch.setattr(settings, "cv_max_size_mb", 1)
    company_slug, job_slug = await _publishing_company(client)
    resp = await client.post(
        f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply/upload-url"
    )
    ticket = resp.json()
    assert ticket["max_size_mb"] == 1
    assert {"policy", "Content-Type", "key"} <= set(ticket["upload_fields"])

    too_big = b"%PDF-1.4 " + b"0" * (1024 * 1024)
    rejected = await upload_pdf(ticket, too_big)
    assert rejected.status_code == 400, rejected.text
    assert "EntityTooLarge" in rejected.text

    fits = await upload_pdf(ticket, PDF_BYTES)
    assert fits.is_success, fits.text


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_upload_url_404s_for_unpublished_job(client: AsyncClient) -> None:
    company_slug, _ = await _publishing_company(client)
    resp = await client.post(f"/api/v1/public/companies/{company_slug}/jobs/nope/apply/upload-url")
    assert resp.status_code == 404


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_apply_sends_confirmation_email(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: list[dict[str, str]] = []

    def _capture(**kwargs: str) -> None:
        sent.append(kwargs)

    monkeypatch.setattr(email_service, "send_application_received", _capture)
    company_slug, job_slug = await _publishing_company(client)
    key = await _uploaded_cv(client, company_slug, job_slug)
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    resp = await client.post(
        f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply",
        json=_submission(key, email=email),
    )
    assert resp.status_code == 201
    assert len(sent) == 1
    assert sent[0]["to"] == email
    assert sent[0]["job_title"] == "Backend Engineer"
    # card "Status links: a fresh link in every candidate email": the
    # confirmation carries a status link that opens the status page
    status_url = sent[0]["status_url"]
    assert "/application/" in status_url
    token = status_url.rsplit("/", 1)[1]
    page = await client.get(f"/api/v1/public/applications/{token}")
    assert page.status_code == 200, page.text
    assert page.json()["job_title"] == "Backend Engineer"


async def _apply_once(client: AsyncClient, company_slug: str, job_slug: str, email: str) -> str:
    """Applies with ``email``; returns the status token."""
    key = await _uploaded_cv(client, company_slug, job_slug)
    resp = await client.post(
        f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply",
        json=_submission(key, email=email),
    )
    assert resp.status_code == 201, resp.text
    return str(resp.json()["status_token"])


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_status_link_recovery_mails_fresh_links_and_answers_the_same(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Card "Status links: a fresh link in every candidate email and a way to
    get one back": the invalid page's form mails fresh links for the open
    application, and the answer is identical for an unknown address."""
    resent: list[dict[str, object]] = []
    monkeypatch.setattr(email_service, "send_private_links", lambda **kwargs: resent.append(kwargs))
    company_slug, job_slug = await _publishing_company(client)
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    token = await _apply_once(client, company_slug, job_slug, email)

    known = await client.post(
        f"/api/v1/public/applications/{token}/links", json={"email": email.upper()}
    )
    assert known.status_code == 202, known.text
    assert len(resent) == 1
    mail = resent[0]
    assert mail["to"] == email
    assert mail["requested"] is True
    fresh = str(mail["status_url"]).rsplit("/", 1)[1]
    assert (await client.get(f"/api/v1/public/applications/{fresh}")).status_code == 200

    unknown = await client.post(
        f"/api/v1/public/applications/{token}/links",
        json={"email": f"nobody-{uuid4().hex[:8]}@ganek-ci.dev"},
    )
    assert (unknown.status_code, unknown.json()) == (known.status_code, known.json())
    assert len(resent) == 1

    # throttled per application like the duplicate-apply resend
    again = await client.post(f"/api/v1/public/applications/{token}/links", json={"email": email})
    assert (again.status_code, again.json()) == (known.status_code, known.json())
    assert len(resent) == 1


async def _set_stage(application_id: UUID, stage: ApplicationStage) -> None:
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine)() as db:
            await db.execute(
                update(Application).where(Application.id == application_id).values(stage=stage)
            )
            await db.commit()
    finally:
        await engine.dispose()


async def _erase(application_id: UUID) -> None:
    engine = create_async_engine(settings.database_url, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine)() as db:
            application = await db.get(Application, application_id)
            assert application is not None
            await erasure.erase_application(db, application)
            await db.commit()
    finally:
        await engine.dispose()


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_privacy_notice_recovery_is_company_scoped_and_answers_the_same(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Card "Privacy notice always gives a contact, and a way back to fresh
    status links": the notice's form needs no token. It mails fresh links
    for the address's applications at that company only, one mail per
    application, and answers an unknown address exactly the same."""
    resent: list[dict[str, object]] = []
    monkeypatch.setattr(email_service, "send_private_links", lambda **kwargs: resent.append(kwargs))
    company_slug, job_slug = await _publishing_company(client)
    other_slug, other_job = await _publishing_company(client)
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    await _apply_once(client, company_slug, job_slug, email)
    await _apply_once(client, other_slug, other_job, email)

    known = await client.post(
        f"/api/v1/public/companies/{company_slug}/privacy/links", json={"email": email.upper()}
    )
    assert known.status_code == 202, known.text
    assert len(resent) == 1
    mail = resent[0]
    assert mail["to"] == email
    assert mail["requested"] is True
    fresh = str(mail["status_url"]).rsplit("/", 1)[1]
    page = await client.get(f"/api/v1/public/applications/{fresh}")
    assert page.status_code == 200, page.text

    unknown = await client.post(
        f"/api/v1/public/companies/{company_slug}/privacy/links",
        json={"email": f"nobody-{uuid4().hex[:8]}@ganek-ci.dev"},
    )
    assert (unknown.status_code, unknown.json()) == (known.status_code, known.json())
    assert len(resent) == 1

    # throttled per application like every other resend
    again = await client.post(
        f"/api/v1/public/companies/{company_slug}/privacy/links", json={"email": email}
    )
    assert (again.status_code, again.json()) == (known.status_code, known.json())
    assert len(resent) == 1

    # a company that does not exist is a 404, like its notice
    missing = await client.post(
        f"/api/v1/public/companies/no-such-{uuid4().hex[:6]}/privacy/links",
        json={"email": email},
    )
    assert missing.status_code == 404


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_status_link_recovery_covers_closed_applications_until_erasure(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Card "Status links: recovery for closed applications": a rejected
    candidate whose link expired still gets fresh links (the status page is
    where they ask for their data), until the application is erased. The
    answer is identical for an unknown address throughout."""
    resent: list[dict[str, object]] = []
    monkeypatch.setattr(email_service, "send_private_links", lambda **kwargs: resent.append(kwargs))
    company_slug, job_slug = await _publishing_company(client)
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    token = await _apply_once(client, company_slug, job_slug, email)
    application_id = security.read_status_token(token)
    assert application_id is not None
    await _set_stage(application_id, ApplicationStage.REJECTED)

    real_loads = security._status_serializer.loads

    def expired(raw: str, max_age: int | None = None) -> object:
        if max_age is not None:
            raise SignatureExpired("expired")
        return real_loads(raw)

    monkeypatch.setattr(security._status_serializer, "loads", expired)
    # the page knows this genuine link is only too old: "not affected" holds
    page = await client.get(f"/api/v1/public/applications/{token}")
    assert (page.status_code, page.json()["detail"]) == (404, "Status link expired")
    cut = await client.get(f"/api/v1/public/applications/{token[:12]}")
    assert (cut.status_code, cut.json()["detail"]) == (404, "Application not found")

    known = await client.post(f"/api/v1/public/applications/{token}/links", json={"email": email})
    assert known.status_code == 202, known.text
    assert [m["to"] for m in resent] == [email]
    assert resent[0]["quiz_url"] is None
    monkeypatch.setattr(security._status_serializer, "loads", real_loads)
    fresh = str(resent[0]["status_url"]).rsplit("/", 1)[1]
    reopened = await client.get(f"/api/v1/public/applications/{fresh}")
    assert reopened.status_code == 200, reopened.text
    assert reopened.json()["stage"] == "rejected"

    unknown = await client.post(
        f"/api/v1/public/applications/{token}/links",
        json={"email": f"nobody-{uuid4().hex[:8]}@ganek-ci.dev"},
    )
    assert (unknown.status_code, unknown.json()) == (known.status_code, known.json())

    # erased: nothing left to link to, same answer, no mail, plain not found
    await _erase(application_id)
    resent.clear()
    erased = await client.post(f"/api/v1/public/applications/{token}/links", json={"email": email})
    assert (erased.status_code, erased.json()) == (known.status_code, known.json())
    assert resent == []
    monkeypatch.setattr(security._status_serializer, "loads", expired)
    gone = await client.get(f"/api/v1/public/applications/{token}")
    assert (gone.status_code, gone.json()["detail"]) == (404, "Application not found")


@pytest.mark.usefixtures("migrated_db", "bucket", "multi_mode")
async def test_status_link_recovery_scopes_to_the_company_a_genuine_token_names(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """An expired but genuine token names its company: only that company
    mails. A cut-off token names nothing: every open application mails."""
    resent: list[dict[str, object]] = []
    monkeypatch.setattr(email_service, "send_private_links", lambda **kwargs: resent.append(kwargs))
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    first_slug, first_job = await _publishing_company(client)
    second_slug, second_job = await _publishing_company(client)
    token = await _apply_once(client, first_slug, first_job, email)
    await _apply_once(client, second_slug, second_job, email)

    real_loads = security._status_serializer.loads

    def expired(raw: str, max_age: int | None = None) -> object:
        if max_age is not None:
            raise SignatureExpired("expired")
        return real_loads(raw)

    monkeypatch.setattr(security._status_serializer, "loads", expired)
    assert (await client.get(f"/api/v1/public/applications/{token}")).status_code == 404
    resp = await client.post(f"/api/v1/public/applications/{token}/links", json={"email": email})
    assert resp.status_code == 202
    assert [str(m["company_name"]).lower().replace(" ", "-") for m in resent] == [first_slug]

    resent.clear()
    resp = await client.post(
        f"/api/v1/public/applications/{token[:12]}/links", json={"email": email}
    )
    assert resp.status_code == 202
    # the first company's application is inside its resend window already
    assert [str(m["company_name"]).lower().replace(" ", "-") for m in resent] == [second_slug]


@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_apply_sends_quiz_invite_when_assessment_enabled(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    invites: list[dict[str, object]] = []
    received: list[dict[str, object]] = []
    monkeypatch.setattr(email_service, "send_quiz_invite", lambda **kwargs: invites.append(kwargs))
    monkeypatch.setattr(
        email_service, "send_application_received", lambda **kwargs: received.append(kwargs)
    )
    company_slug, job_slug = await _publishing_company(client, with_quiz=True)
    key = await _uploaded_cv(client, company_slug, job_slug)
    email = f"jane-{uuid4().hex[:8]}@ganek-ci.dev"
    resp = await client.post(
        f"/api/v1/public/companies/{company_slug}/jobs/{job_slug}/apply",
        json=_submission(key, email=email),
    )
    assert resp.status_code == 201
    quiz_token = resp.json()["quiz_token"]
    assert quiz_token

    # the invite replaces the generic confirmation and links the same attempt
    assert received == []
    assert len(invites) == 1
    invite = invites[0]
    assert invite["to"] == email
    assert str(invite["quiz_url"]).endswith(f"/quiz/{quiz_token}")
    assert str(invite["quiz_url"]).startswith(settings.public_base_url)
    assert invite["question_count"] == 3
    assert invite["company_name"].startswith("Apply Co")
