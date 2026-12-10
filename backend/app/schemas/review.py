"""The reviewer judging view (spec 4.5). Built field by field for this surface:
no correct key, option text, candidate email, notes, integrity telemetry,
rejection reason or preferred answer (test-enforced)."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.public import StatusScreeningAnswer
from app.schemas.scorecards import ScorecardOut
from app.services.scorecards import State

QuizOutcome = Literal["correct", "wrong", "timed_out", "unanswered"]


class ReviewQuizQuestion(BaseModel):
    """One served prompt and how it went. The topic tag and difficulty let a
    reviewer tell an easy miss from a hard one; the options and the correct
    key stay out."""

    prompt: str
    tag: str | None
    difficulty: int
    outcome: QuizOutcome


class ReviewQuizSummary(BaseModel):
    score: float | None
    correct: int
    total: int
    timed_out: int
    questions: list[ReviewQuizQuestion]


class ReviewInterview(BaseModel):
    scheduled_start: datetime | None
    duration_minutes: int
    location: str | None
    timezone: str


class ReviewApplicationListItem(BaseModel):
    application_id: uuid.UUID
    candidate_name: str
    job_title: str
    stage_label: str
    scorecard_state: State | None
    scorecard_due_from: datetime | None
    scorecard_submitted_at: datetime | None
    # who asked (display label) and when the last reminder went out
    scorecard_requested_by: str | None
    scorecard_reminded_at: datetime | None
    interview_start: datetime | None


class ReviewApplicationOut(BaseModel):
    application_id: uuid.UUID
    candidate_name: str
    job_title: str
    # the public job page while the job is published, else None
    job_url: str | None
    stage_label: str
    # presigned on click via GET /review/applications/{id}/cv, so the link
    # never expires on an open tab and only a real open is logged
    has_cv: bool
    # question and answer only, not the recruiter-facing snapshot (0039)
    screening_answers: list[StatusScreeningAnswer]
    quiz: ReviewQuizSummary | None
    interview: ReviewInterview | None
    mine: ScorecardOut | None
    scorecard_requested_by: str | None
    scorecard_reminded_at: datetime | None
    others: list[ScorecardOut]
    hidden_until_submitted: bool
