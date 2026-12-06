"""Re-send a candidate's private links (board card "Duplicate application:
recover instead of dead end").

Applying twice with the same email used to end in a bare "already applied".
A candidate who lost the status or assessment mail had no way back. The
duplicate now mails the links again, to the address on file only: the page
never shows them, so typing someone else's email reveals nothing.

Throttled per application through the outbox itself (one mail per
RESEND_WINDOW), so it holds across workers without redis and a retried
submit cannot flood an inbox.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core import urls
from app.core.security import create_quiz_token, create_status_token
from app.models import Application, ApplicationStage, Candidate, Company, EmailOutbox, Job
from app.models.quiz import AttemptStatus
from app.services import company as company_service
from app.services import outbox as outbox_service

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
    )
    return row is not None
