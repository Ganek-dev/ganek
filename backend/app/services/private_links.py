"""Re-send a candidate's private links (board card "Duplicate application:
recover instead of dead end").

Applying twice with the same email used to end in a bare "already applied".
A candidate who lost the status or assessment mail had no way back. The
duplicate now mails the links again, to the address on file only: the page
never shows them, so typing someone else's email reveals nothing.

Throttled per application through the outbox itself (one mail per
RESEND_WINDOW), so it holds across workers without redis and a retried
submit cannot flood an inbox.

The invalid status page asks for the address too (``recover``): status
links live 30 days, a decision can come later. Recovery covers closed
applications as well: a rejected or withdrawn candidate still has the
status page's privacy requests for as long as the application is kept.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core import urls
from app.core.security import create_quiz_token, create_status_token, read_status_token_any_age
from app.models import Application, ApplicationStage, Candidate, Company, EmailOutbox, Job
from app.models.quiz import AttemptStatus
from app.services import company as company_service
from app.services import outbox as outbox_service
from app.services import quotas

KIND = "private_links"
RESEND_WINDOW = timedelta(hours=1)

_CLOSED_STAGES = (ApplicationStage.REJECTED, ApplicationStage.WITHDRAWN)
_OPEN_ATTEMPTS = (AttemptStatus.PENDING, AttemptStatus.IN_PROGRESS)


async def _recently_sent(db: AsyncSession, application_id: uuid.UUID, now: datetime) -> bool:
    return (
        await db.execute(
            select(EmailOutbox.id)
            .where(
                EmailOutbox.application_id == application_id,
                EmailOutbox.kind == KIND,
                EmailOutbox.created_at > now - RESEND_WINDOW,
            )
            .limit(1)
        )
    ).first() is not None


async def resend(db: AsyncSession, company_id: uuid.UUID, job_id: uuid.UUID, email: str) -> bool:
    """Mail the status link, plus the assessment link while the assessment
    can still be taken, to the address the existing application was made
    with. True when a mail was queued; False when there is no such
    application, one was already sent inside the window, or the instance is
    a demo. Callers must answer the same either way.

    Takes ids, not rows: the caller arrives here from the rollback of the
    duplicate insert, which expired every loaded object."""
    company = await db.get(Company, company_id)
    job = await db.get(Job, job_id)
    if company is None or job is None:
        return False
    application = (
        await db.execute(
            select(Application)
            .join(Candidate, Candidate.id == Application.candidate_id)
            .where(
                Application.company_id == company.id,
                Application.job_id == job.id,
                Candidate.company_id == company.id,
                Candidate.email == email,
            )
            .options(
                selectinload(Application.candidate),
                selectinload(Application.quiz_attempts),
            )
        )
    ).scalar_one_or_none()
    if application is None:
        return False
    return await _queue(db, company, job, application, requested=False)


async def recover(db: AsyncSession, token: str, email: str) -> int:
    """Mail fresh links for every application of ``email`` that still
    exists (card "Status links: a fresh link in every candidate email and a
    way to get one back"). Closed ones count too (card "Status links:
    recovery for closed applications"): the status page is where a rejected
    or withdrawn candidate asks for a copy or the deletion of their data,
    until retention or erasure removes the application. Returns how many
    mails were queued; callers answer the same whatever it is.

    A genuine token, however old, names the application and so the company:
    only that company's applications qualify. A token that is not genuine
    (cut off by a mail client, mistyped) names nothing, so every company
    where the address has an application mails its own links. Either
    way the links go only to the address on file and never onto the page,
    and each application is throttled like the duplicate-apply resend."""
    known_id = read_status_token_any_age(token)
    company_id: uuid.UUID | None = None
    if known_id is not None:
        known = await db.get(Application, known_id)
        if known is not None:
            company_id = known.company_id
    return await _recover_address(db, email, company_id)


async def recover_for_company(db: AsyncSession, company_id: uuid.UUID, email: str) -> int:
    """The privacy notice's way back (card "Privacy notice always gives a
    contact, and a way back to fresh status links"): no token at all, only
    the company whose notice the candidate is reading. Fresh links for every
    application of ``email`` at that company, same throttle and same rules
    as ``recover``. Callers answer the same whatever it returns."""
    return await _recover_address(db, email, company_id)


async def _recover_address(db: AsyncSession, email: str, company_id: uuid.UUID | None) -> int:
    """Queue fresh links for the address, at ``company_id`` only when given,
    else at every company where it applied. Returns how many were queued."""
    address = email.strip().lower()
    query = (
        select(Application)
        .join(Candidate, Candidate.id == Application.candidate_id)
        .where(
            Candidate.company_id == Application.company_id,
            func.lower(Candidate.email) == address,
        )
        .options(
            selectinload(Application.candidate),
            selectinload(Application.job),
            selectinload(Application.quiz_attempts),
        )
        .order_by(Application.created_at)
    )
    if company_id is not None:
        query = query.where(Application.company_id == company_id)
    applications = list((await db.execute(query)).scalars())
    companies: dict[uuid.UUID, Company | None] = {}
    queued = 0
    for application in applications:
        if application.company_id not in companies:
            company = await db.get(Company, application.company_id)
            if company is not None and company.suspended_at is not None:
                company = None
            if company is not None:
                try:
                    # emails are counted where they are queued: a pre-check only
                    await quotas.guard(db, company, quotas.EMAILS, consume=False)
                except quotas.QuotaExceeded:
                    company = None
            companies[application.company_id] = company
        company = companies[application.company_id]
        if company is None:
            continue
        if await _queue(db, company, application.job, application, requested=True):
            queued += 1
    return queued


async def _queue(
    db: AsyncSession, company: Company, job: Job, application: Application, *, requested: bool
) -> bool:
    now = datetime.now(UTC)
    if await _recently_sent(db, application.id, now):
        return False
    attempt = application.quiz_attempt
    quiz_open = (
        attempt is not None
        and application.stage not in _CLOSED_STAGES
        and attempt.status in _OPEN_ATTEMPTS
        and attempt.expires_at > now
    )
    row = await outbox_service.queue_email(
        db,
        kind=KIND,
        company_id=company.id,
        application_id=application.id,
        to=application.candidate.email,
        ref=str(application.id),
        candidate_name=application.candidate.name,
        job_title=job.title,
        company_name=company.name,
        status_url=urls.status_url(company, create_status_token(application.id)),
        quiz_url=(
            urls.quiz_url(company, create_quiz_token(attempt.id))
            if quiz_open and attempt is not None
            else None
        ),
        quiz_expires_at=attempt.expires_at if quiz_open and attempt is not None else None,
        brand_primary=(company.theme or {}).get("primary_color"),
        controller_name=company_service.controller_name(company),
        privacy_url=urls.privacy_notice_url(company),
        requested=requested,
    )
    return row is not None
