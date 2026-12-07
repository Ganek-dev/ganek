"""Recruiter dashboard stats. Everything here is tenant-scoped aggregates."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

from app.models import ApplicationStage, JobStatus


class JobCounts(BaseModel):
    draft: int = 0
    published: int = 0
    closed: int = 0


class ApplicationCounts(BaseModel):
    total: int = 0
    new: int = 0  # stage == "new"
    last_7_days: int = 0  # per job: today and the 6 UTC days before it; dashboard: rolling


class QuizCounts(BaseModel):
    attempts_total: int = 0  # issued attempts; superseded (invalidated) ones excluded
    attempts_started: int = 0  # opened by the candidate (started_at set)
    attempts_completed: int = 0
    completion_rate: float | None = None  # None when no attempts yet
    avg_score: float | None = None  # across completed attempts
    median_score: float | None = None  # across completed attempts (0-1 fraction)
    avg_duration_seconds: float | None = None  # completed_at - started_at
    # Histogram of completed scores (0-1 fractions) in ten 10%-wide buckets:
    # index 0 = [0, 0.1), ..., index 9 = [0.9, 1.0]. Purely informational -
    # any "pass" line drawn over it is visualization only (never auto-rejects).
    score_distribution: list[int] = []


class PerJobStats(BaseModel):
    job_id: uuid.UUID
    title: str
    status: JobStatus
    applications: int
    new: int
    views_30d: int = 0  # counted job page loads, today and the 29 days before


class ViewCounts(BaseModel):
    """Job page loads that passed the SSR filters (spec 5.5). Not unique."""

    total: int = 0
    last_30_days: int = 0


class DailyPoint(BaseModel):
    day: date  # UTC
    views: int
    applications: int


class WeeklyPoint(BaseModel):
    week_start: date
    count: int


class RecentApplication(BaseModel):
    id: uuid.UUID
    candidate_name: str
    job_id: uuid.UUID
    job_title: str
    stage: ApplicationStage
    quiz_score: float | None
    created_at: datetime


class StatsOverview(BaseModel):
    jobs: JobCounts
    applications: ApplicationCounts
    quiz: QuizCounts
    per_job: list[PerJobStats]
    weekly: list[WeeklyPoint]  # last 8 ISO weeks, oldest first, gaps filled
    recent: list[RecentApplication]  # newest 5


class JobStats(BaseModel):
    """One job's numbers for the overview page. Counts only: nothing here
    ranks, passes or recommends (rule 5)."""

    applications: ApplicationCounts
    last_30_days: int  # today and the 29 UTC days before it: the same days as daily and views
    last_application_at: datetime | None  # newest application, any age; None when there is none
    by_stage: dict[str, int]  # stage value -> count; stages with 0 are absent
    by_source: dict[str, int]  # source label -> count; NULL counts as "direct"
    quiz: QuizCounts  # attempts of this job's applications; rates None when none
    weekly: list[WeeklyPoint]  # last 8 ISO weeks for this job, gaps filled
    days_open: int | None  # None for drafts; closed_at (or now) minus published_at
    views: ViewCounts
    views_by_source: dict[str, int]  # same labels as by_source (plus "other"), all time
    daily: list[DailyPoint]  # last 30 UTC days, oldest first, gaps filled


BoardStatus = Literal["empty", "stalled", "attention", "on_track"]


class StageCounts(BaseModel):
    new: int = 0
    screening: int = 0
    interview: int = 0
    offer: int = 0


class BoardJob(BaseModel):
    job_id: uuid.UUID
    title: str
    job_status: JobStatus  # published, or closed with live applications
    status: BoardStatus  # the chip: about the process, never about a person
    live_by_stage: StageCounts
    waiting_on_team: int
    longest_wait_days: int | None  # None when nobody waits on the team
    overdue: int
    new_7d: int  # rolling 7 days
    moved_7d: int  # rolling 7 days
    days_open: int | None  # published_at to now, or to closed_at for a closed job
    last_movement_at: datetime | None  # all-time, not bounded by the stage limit window
    reason: str  # the tooltip sentence, built server side


class BoardTotals(BaseModel):
    active_jobs: int
    live: int
    waiting_on_team: int
    overdue: int
    new_7d: int


class BoardOut(BaseModel):
    stage_limit_days: int
    totals: BoardTotals
    jobs: list[BoardJob]


Period = Literal["30d", "90d", "12m", "all"]


class CohortKpis(BaseModel):
    applications: int
    reached_interview: int
    hires: int
    median_time_to_hire_days: float | None  # None below n = 3
    hires_n: int  # hires the median is based on
    hire_days: list[float]  # one per counted hire, ascending; the dot strip


class FunnelStep(BaseModel):
    stage: ApplicationStage
    reached: int  # held this stage or a later one, ever (a skipped stage counts)
    pass_through: float | None  # percent (0-100) reached next / reached this; None when undefined
    rejected_from: int
    withdrawn_from: int
    still_here: int  # live at this stage now


class QuizLine(BaseModel):
    invited: int
    completed: int
    expired: int


class StageTime(BaseModel):
    stage: ApplicationStage
    median_days: float | None  # None below n = 3
    n: int  # completed stays
    oldest_live_days: int | None  # longest current stay among live candidates


class SourceRow(BaseModel):
    source: str  # NULL shows as "direct"
    applications: int
    reached_interview: int
    hires: int


class ReportsOut(BaseModel):
    period: Period
    job_id: uuid.UUID | None
    cohort: CohortKpis
    previous: CohortKpis | None  # None for "all"
    funnel: list[FunnelStep]
    quiz: QuizLine
    time_in_stage: list[StageTime]
    sources: list[SourceRow]
    diagnosis: list[str]
    quiz_scores: QuizCounts
    weekly: list[WeeklyPoint]
