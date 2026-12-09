"""Tenant activity feed (dashboard 06).

record() only stages the row - it joins the caller's transaction and
commits with it, so a rolled-back action never leaves a phantom event.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ActivityLog, Application, Candidate, Company

APPLICATION_RECEIVED = "application.received"
QUIZ_FINISHED = "quiz.finished"
STAGE_CHANGED = "stage.changed"
QUIZ_REISSUED = "quiz.reissued"
QUIZ_EXTRA_TIME = "quiz.extra_time"
INTERVIEW_REQUESTED = "interview.requested"
INTERVIEW_BOOKED = "interview.booked"
INTERVIEW_CANCELLED = "interview.cancelled"
NOTE_ADDED = "note.added"
BULK_REJECTED = "applications.bulk_rejected"
BULK_MOVED = "applications.bulk_moved"
APPLICATIONS_IMPORTED = "applications.imported"  # one CSV import (who, how many, skipped)
CANDIDATE_ERASED = "candidate.erased"
CANDIDATE_EMAIL_UPDATED = "candidate.email_updated"
CV_REPLACED = "cv.replaced"  # the candidate replaced a CV the virus scanner flagged
EMAIL_CANCELLED = "email.cancelled"  # a scheduled rejection mail was held back
EMAIL_MESSAGE = "email.message"  # a recruiter's one-off message (PR 4)
DATA_REQUESTED = "candidate.data_requested"
DELETION_REQUESTED = "candidate.deletion_requested"
USER_ANONYMIZED = "user.anonymized"
USER_REMOVED = "user.removed"  # a seat taken away, the account lives on elsewhere
USER_LEFT = "user.left"  # the person gave up their own seat, the account lives on elsewhere
RETENTION_PURGED = "retention.purged"
QUOTA_EXCEEDED = "quota.exceeded"
APPLICATIONS_EXPORTED = "applications.exported"
ACCESS_LOG_EXPORTED = "access_log.exported"
API_KEY_CREATED = "api_key.created"
API_KEY_REVOKED = "api_key.revoked"
API_KEY_ROTATED = "api_key.rotated"  # old key keeps working for ROTATION_OVERLAP
WEBHOOK_CREATED = "webhook.created"
WEBHOOK_DELETED = "webhook.deleted"
WEBHOOK_UPDATED = "webhook.updated"
WEBHOOK_SECRET_ROTATED = "webhook.secret_rotated"  # noqa: S105 - an event name
SCORECARD_REQUESTED = "scorecard.requested"
SCORECARD_SUBMITTED = "scorecard.submitted"
SCORECARD_DECLINED = "scorecard.declined"
SCORECARD_DISMISSED = "scorecard.dismissed"
JOB_AUTO_CLOSED = "job.auto_closed"
TENANT_SUSPENDED = "tenant.suspended"  # by the instance operator (api/ops.py)
TENANT_UNSUSPENDED = "tenant.unsuspended"
TENANT_EXPORTED = "tenant.exported"
TENANT_PLAN_OVERRIDDEN = "tenant.plan_overridden"  # operator plan override or trial end
TENANT_IMPERSONATION_STARTED = "tenant.impersonation_started"  # operator views as a user
TENANT_IMPERSONATION_ENDED = "tenant.impersonation_ended"


def record(
    db: AsyncSession,
    *,
    company_id: uuid.UUID,
    type: str,
    actor_user_id: uuid.UUID | None = None,
    application_id: uuid.UUID | None = None,
    payload: dict[str, object] | None = None,
) -> None:
    db.add(
        ActivityLog(
            company_id=company_id,
            actor_user_id=actor_user_id,
            application_id=application_id,
            type=type,
            payload=payload or {},
        )
    )


async def list_recent(db: AsyncSession, company: Company, *, limit: int) -> list[ActivityLog]:
    """The dashboard feed. Per-row `bulk: true` entries are left out: each
    bulk call also records one summary (BULK_MOVED / BULK_REJECTED), so a
    20-row move reads as one line. The applicant timeline and the DSAR
    bundle read activity_log per application and keep the per-row rows."""
    return list(
        (
            await db.execute(
                select(ActivityLog)
                .where(
                    ActivityLog.company_id == company.id,
                    ActivityLog.payload["bulk"].astext.is_distinct_from("true"),
                )
                .order_by(ActivityLog.created_at.desc())
                .limit(limit)
            )
        )
        .scalars()
        .all()
    )


async def candidate_names(
    db: AsyncSession, company: Company, rows: list[ActivityLog]
) -> dict[uuid.UUID, str]:
    """Candidate name per application for the feed rows that point at one,
    in a single query scoped to the company."""
    ids = {row.application_id for row in rows if row.application_id is not None}
    if not ids:
        return {}
    found = await db.execute(
        select(Application.id, Candidate.name)
        .join(Candidate, Candidate.id == Application.candidate_id)
        .where(Application.company_id == company.id, Application.id.in_(ids))
    )
    return {application_id: name for application_id, name in found.all()}
