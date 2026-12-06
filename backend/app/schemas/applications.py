"""Recruiter-facing application schemas."""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import ApplicationStage, AttemptStatus, CvScanStatus
from app.services.rejection_reasons import ReasonKey


class CandidateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: str
    links: dict[str, Any]


class QuizResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    status: AttemptStatus
    score: float | None
    per_tag_scores: dict[str, Any]
    completed_at: datetime | None
    question_ids: list[str]
    time_multiplier: float
    integrity: dict[str, Any]


class AccessEntryOut(BaseModel):
    """One read of this candidate: a person (session) or an API key."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    action: str
    actor_email: str | None
    actor_label: str | None
    api_key_name: str | None
    created_at: datetime


class TimelineEventOut(BaseModel):
    """One row of the applicant panel's timeline (board card "Candidate
    timeline"): a merged read model, see services/timeline.py. ``kind`` is
    an activity type or one of applied / quiz.invited / quiz.started /
    quiz.completed / quiz.expired / email; ``payload`` carries the facts
    the copy needs (from/to, score, template + status, reason)."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    kind: str
    at: datetime
    actor_label: str | None
    actor_email: str | None
    payload: dict[str, object]


class AccessLogRowOut(AccessEntryOut):
    """Company-wide row: the entry plus who the candidate was."""

    application_id: uuid.UUID
    candidate_name: str
    job_title: str


class AccessLogPage(BaseModel):
    items: list[AccessLogRowOut]
    total: int


class ExtraTimeIn(BaseModel):
    """Recruiter-side accommodation: 1 removes it, 1.5 and 2 are the grants."""

    time_multiplier: float

    @field_validator("time_multiplier")
    @classmethod
    def _known_multiplier(cls, value: float) -> float:
        if value not in (1.0, 1.5, 2.0):
            raise ValueError("time_multiplier must be 1, 1.5 or 2")
        return float(value)


class FlagReviewIn(BaseModel):
    """'Mark reviewed - no concern' on the integrity page: an optional
    one-line note kept on the review."""

    note: str | None = Field(default=None, max_length=200)

    @field_validator("note")
    @classmethod
    def _one_line(cls, value: str | None) -> str | None:
        return " ".join(value.split()) or None if value is not None else None


class ApplicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    job_id: uuid.UUID
    candidate: CandidateOut
    # None for an application created without a CV (0046)
    cv_filename: str | None
    cv_size: int | None
    # virus scan verdict (0055); null = not scanned (no CV, scanning not
    # configured, or uploaded before scanning existed)
    cv_scan_status: CvScanStatus | None = None
    cv_scan_signature: str | None = None
    message: str | None
    stage: ApplicationStage
    source: str | None
    quiz_attempt: QuizResultOut | None
    created_at: datetime
    stage_changed_at: datetime
    # internal, recruiter-facing only (0036); never in a candidate schema
    rejection_reason: str | None
    rejection_note: str | None
    # answer snapshots with preferred + match (0039): recruiter-facing only
    screening_answers: list[dict[str, Any]] = []
    # the team's own decision date for this candidate (0047); null = the
    # status page derives it from the company's decision window
    decision_expected_on: date | None = None


class DecisionDateIn(BaseModel):
    """Set (or, with null, clear) the decision date the candidate sees."""

    decision_expected_on: date | None


class ApplicationPage(BaseModel):
    """One page of the pipeline (M5.7 H4). `stage_counts` covers the whole
    set the other filters match - the stage pills are how you switch
    stages, so the stage filter never narrows them."""

    items: list[ApplicationOut]
    total: int
    stage_counts: dict[str, int]
    # source facet for the filter control: company-wide distinct values,
    # NULL folded into "direct"
    sources: list[str] = []


class RejectionFields(BaseModel):
    """The optional internal reason (PR 2): a fixed key and a free note,
    stripped, empty becomes null. Never part of an email."""

    rejection_reason: ReasonKey | None = None
    rejection_note: str | None = Field(default=None, max_length=1000)
    # the email template for the mail this move sends (PR 3): a workspace
    # template id, "builtin" for the Ganek default, None for the kind's
    # default; ignored when no mail goes out
    template_id: uuid.UUID | Literal["builtin"] | None = None

    @field_validator("rejection_note")
    @classmethod
    def _strip_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        stripped = value.strip()
        return stripped or None

    @property
    def has_reason(self) -> bool:
        return self.rejection_reason is not None or self.rejection_note is not None


def _blank_to_none(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


SEND_AFTER_MIN = timedelta(seconds=60)
SEND_AFTER_MAX = timedelta(days=14)


class SendAfterField(BaseModel):
    """Delayed rejection mail: hold the mail until this moment. Aware, at
    least a minute out and at most 14 days ahead."""

    send_after: datetime | None = None

    @field_validator("send_after")
    @classmethod
    def _send_after_window(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("send_after needs a time zone")
        now = datetime.now(UTC)
        if value < now + SEND_AFTER_MIN:
            raise ValueError("send_after must be in the future")
        if value > now + SEND_AFTER_MAX:
            raise ValueError("send_after is at most 14 days ahead")
        return value


class EmailEditFields(BaseModel):
    """One-off edit of this send (PR 4): literal text, no placeholder
    processing, never saved to a template; both or neither."""

    subject: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=10000)

    @field_validator("subject", "body")
    @classmethod
    def _strip_override(cls, value: str | None) -> str | None:
        return _blank_to_none(value)

    @model_validator(mode="after")
    def _edit_pair(self) -> "EmailEditFields":
        if (self.subject is None) != (self.body is None):
            raise ValueError("Subject and body go together")
        if self.subject is not None and ("\n" in self.subject or "\r" in self.subject):
            raise ValueError("Subject must be one line")
        return self


class StageUpdate(RejectionFields, SendAfterField, EmailEditFields):
    stage: ApplicationStage
    # opt-in: emails the candidate for stages with a template (22a/22b);
    # silently ignored for the rest
    notify_candidate: bool = False

    @model_validator(mode="after")
    def _reason_needs_rejected(self) -> "StageUpdate":
        if self.has_reason and self.stage is not ApplicationStage.REJECTED:
            raise ValueError("rejection reason needs the rejected stage")
        if self.send_after is not None and self.stage is not ApplicationStage.REJECTED:
            raise ValueError("send_after needs the rejected stage")
        return self


class RemindIn(EmailEditFields):
    """The manual assessment reminder (17b) as the recruiter confirmed it in
    the email dialog: the template picked and an optional one-off edit. An
    empty or missing body sends the kind's default, as before."""

    template_id: uuid.UUID | Literal["builtin"] | None = None


class BulkRejectIn(RejectionFields, SendAfterField):
    application_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)
    # opt-in: emails each newly-rejected candidate (22b); already-rejected/
    # withdrawn/foreign/unknown ids are silently skipped, no email either way
    notify_candidates: bool = False


class BulkRejectOut(BaseModel):
    rejected: int
    skipped: int


class BulkStageIn(RejectionFields, SendAfterField):
    """The bulk bar's "Move to": same cap as bulk reject; withdrawn is the
    candidate's stage and never a recruiter target."""

    application_ids: list[uuid.UUID] = Field(min_length=1, max_length=100)
    stage: ApplicationStage
    notify_candidates: bool = False

    @field_validator("stage")
    @classmethod
    def _not_withdrawn(cls, value: ApplicationStage) -> ApplicationStage:
        if value is ApplicationStage.WITHDRAWN:
            raise ValueError("withdrawn is set by the candidate, not the team")
        return value

    @model_validator(mode="after")
    def _reason_needs_rejected(self) -> "BulkStageIn":
        if self.has_reason and self.stage is not ApplicationStage.REJECTED:
            raise ValueError("rejection reason needs the rejected stage")
        if self.send_after is not None and self.stage is not ApplicationStage.REJECTED:
            raise ValueError("send_after needs the rejected stage")
        return self


class BulkStageOut(BaseModel):
    updated: int
    skipped: int


EmailKind = Literal["quiz_invite", "quiz_reminder", "stage_advance", "rejection"]
# the application confirmation is templated too (Settings > Emails) but is
# never sent from the stage dialog, so it is not selectable on GET /email-preview
TemplateKind = EmailKind | Literal["application_received"]
# a preview can also be a one-off message (PR 4)
PreviewKind = TemplateKind | Literal["message"]


class EmailPreviewOut(BaseModel):
    """A candidate stage mail rendered for one application: what the
    recruiter reads in the preview and what the sender delivers."""

    kind: PreviewKind
    subject: str
    text: str
    html: str
    # the template part alone (before the fixed action block): what "Edit
    # this email" prefills (PR 4)
    body: str


class MessageIn(BaseModel):
    """A recruiter's one-off message to a candidate (PR 4): literal text,
    no placeholders, stripped; a blank field is a 422 naming it."""

    subject: str = Field(max_length=200)
    body: str = Field(max_length=10000)

    @field_validator("subject")
    @classmethod
    def _subject(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Subject is required")
        if "\n" in stripped or "\r" in stripped:
            raise ValueError("Subject must be one line")
        return stripped

    @field_validator("body")
    @classmethod
    def _body(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Body is required")
        return stripped


class MessageOut(BaseModel):
    # False on a demo instance, where nothing is ever mailed
    queued: bool


class EmailDeliveryOut(BaseModel):
    """One outbox row for the applicant panel's delivery trail (M5.7 H4).

    Deliberately WITHOUT the payload - the panel needs kind + state, not
    the stored kwargs (which carry capability URLs). ``subject`` and
    ``text`` are the mail as rendered at delivery (PR 4), None before, with
    the candidate's signed links masked like the preview."""

    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: uuid.UUID
    kind: str
    status: str
    attempts: int
    last_error: str | None
    created_at: datetime
    sent_at: datetime | None
    send_after: datetime | None = None
    cancelled_at: datetime | None = None
    subject: str | None = Field(default=None, validation_alias="rendered_subject")
    text: str | None = Field(default=None, validation_alias="rendered_text")


class CvDownload(BaseModel):
    download_url: str


class EraseCandidateOut(BaseModel):
    applications: int
    cancel_notices: int


class CandidateEmailUpdate(BaseModel):
    email: EmailStr


class ReviewIntegrityEvent(BaseModel):
    type: str
    duration_ms: int | None


class NoteCreate(BaseModel):
    body: str = Field(min_length=1, max_length=4000)


class NoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    body: str
    author_email: str | None
    created_at: datetime


class QuizAnswerReview(BaseModel):
    """One answered (or timed-out) question, recruiter-facing.

    correct_key IS present - recruiters review answers. The hard rule
    forbids it in candidate-facing schemas only.
    """

    question_id: str
    prompt_md: str
    options: dict[str, Any]
    correct_key: str
    explanation_md: str
    tags: list[str]
    answer_key: str | None  # None = time ran out
    is_correct: bool
    response_ms: int | None
    # seconds this candidate had for the question (per-job limit or the
    # question's own, after the extra-time multiplier), so a review can read
    # an answer time or a time away against it
    time_limit_seconds: int
    integrity_events: list[ReviewIntegrityEvent]
