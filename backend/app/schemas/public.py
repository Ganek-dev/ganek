"""Candidate-facing schemas.

Deliberately minimal: no ids, no status, no quiz_config, no timestamps
beyond published_at. What is not serialized cannot leak. The job detail
carries three derived assessment facts (whether there is one, how many
questions, seconds per question) and nothing else about the quiz; a job
summary carries only the first.
"""

from datetime import date, datetime
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl, field_validator

from app.core import challenge
from app.core.plans import PoweredBy
from app.models import EmploymentType, RemotePolicy, SalaryPeriod, Seniority
from app.services.screening import MAX_QUESTIONS, ScreeningAnswerIn, ScreeningQuestionType


class PublicJobSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    title: str
    location: str
    remote_policy: RemotePolicy
    employment_type: EmploymentType
    salary_min: int | None
    salary_max: int | None
    salary_currency: str | None
    salary_period: SalaryPeriod
    tags: list[str]
    published_at: datetime | None
    # public job fields (0048); the owner and the internal note never leave
    department: str = ""
    seniority: Seniority | None = None
    language: str | None = None
    # applying to this job leads to a skills assessment right now, derived
    # server-side (quiz.public_assessment). The careers page's "How we hire"
    # strip reads it; nothing else about the quiz is in a summary
    has_assessment: bool = False


class PublicScreeningQuestion(BaseModel):
    """A screening question as the apply form renders it: never the
    recruiter's ``preferred`` answer (extra keys are dropped on validation,
    which is what strips it from the stored JSONB)."""

    id: str
    type: ScreeningQuestionType
    prompt: str
    options: list[str] | None
    required: bool


class PublicJobDetail(PublicJobSummary):
    description_md: str
    # advisory deadline -> JSON-LD validThrough; the posting stays applyable
    closes_at: datetime | None
    screening_questions: list[PublicScreeningQuestion] = []
    # what the "How we hire" card says about the assessment step, derived
    # server-side (quiz.public_assessment): never questions, answers, tags
    # or any other part of quiz_config (has_assessment is on the summary)
    assessment_question_count: int | None = None
    # None with an assessment = each question carries its own limit
    assessment_seconds_per_question: int | None = None


class HostResolution(BaseModel):
    """Which company's careers page a custom domain serves (the frontend
    middleware rewrites the request to ``/c/{slug}``)."""

    slug: str
    domain: str


class PublicCompanyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    name: str
    description: str
    logo_url: str | None
    website: str | None
    socials: dict[str, Any]
    theme: dict[str, Any]
    # BM10 attribution, from the plan policy (badge / credit / none)
    powered_by: PoweredBy = PoweredBy.CREDIT
    # absolute canonical careers URL (urls.careers_url): the verified custom
    # domain when the company has one, else the slug URL or the single-mode
    # root. The frontend builds rel=canonical and the JSON-LD url from it.
    careers_url: str | None = None


class ReissueRequest(BaseModel):
    """Body of the expired-quiz "request a new link" form (optional)."""

    altcha: str | None = Field(default=None, max_length=2000)


class PublicPrivacyNotice(BaseModel):
    """Per-company variables for the candidate privacy notice page (M5.6 G1).

    The notice text itself is platform truth rendered by the frontend; this
    payload carries only the company-specific values, with fallbacks already
    applied server-side. Never serializes the settings JSONB wholesale -
    internal keys stay server-side.
    """

    company_name: str
    legal_name: str
    privacy_contact_email: str | None
    retention_months: int
    # a self-hosted proof-of-work check runs before public forms submit
    captcha_enabled: bool = Field(default_factory=challenge.active)
    privacy_policy_url: str | None
    brand_primary: str | None
    # the branding page's corner radius, like the status and interview pages
    brand_radius: Literal["sharp", "default", "round"] | None = None
    logo_url: str | None


class JobsFeedItem(BaseModel):
    """One role in the public jobs feed (screen 25) - third-party friendly."""

    title: str
    slug: str
    location: str
    remote_policy: RemotePolicy
    employment_type: EmploymentType
    department: str = ""
    seniority: Seniority | None = None
    language: str | None = None
    tags: list[str]
    apply_url: str
    posted_at: datetime | None


class JobsFeed(BaseModel):
    """Public JSON feed for the embed widget and company-site integrations."""

    company: str
    brand_primary: str | None
    jobs: list[JobsFeedItem]


class PublicCompanyPage(BaseModel):
    company: PublicCompanyOut
    jobs: list[PublicJobSummary]


class CvUploadTicket(BaseModel):
    """Presigned POST: send ``upload_fields`` plus the file (last) as
    multipart/form-data to ``upload_url``. The signed policy caps the
    size at ``max_size_mb``; the bucket rejects anything larger."""

    upload_url: str
    upload_fields: dict[str, str]
    object_key: str
    content_type: str
    max_size_mb: int


class ApplicationSubmit(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    email: EmailStr
    message: str | None = Field(default=None, max_length=5000)
    github: HttpUrl | None = None
    linkedin: HttpUrl | None = None
    portfolio: HttpUrl | None = None
    # both required outside demo mode (the service answers 422 without them);
    # a demo-mode apply sends neither and gets the sample CV attached
    cv_object_key: Annotated[str, Field(min_length=1, max_length=500)] | None = None
    cv_filename: (
        Annotated[str, Field(min_length=1, max_length=255, pattern=r"(?i)\.pdf$")] | None
    ) = None
    # solved proof-of-work payload (core/challenge.py); required only in
    # multi mode with GANEK_CAPTCHA_ENABLED
    altcha: str | None = Field(default=None, max_length=2000)
    # where the candidate came from, resolved by the page that rendered the
    # form (core/sources.py grammar); anything else is stored as NULL and an
    # odd value never blocks an application (no 422 from this field)
    source: str | None = Field(default=None, max_length=200)
    # answers to the job's screening questions, validated against the job's
    # current list in the apply route (services.screening.build_answers)
    screening_answers: list[ScreeningAnswerIn] = Field(
        default_factory=list, max_length=MAX_QUESTIONS
    )

    @field_validator("source", mode="before")
    @classmethod
    def _lenient_source(cls, value: object) -> str | None:
        if isinstance(value, str) and len(value) <= 200:
            return value
        return None

    def links(self) -> dict[str, str]:
        return {
            key: str(url)
            for key, url in (
                ("github", self.github),
                ("linkedin", self.linkedin),
                ("portfolio", self.portfolio),
            )
            if url is not None
        }


class CvReplace(BaseModel):
    """A new CV for an application whose file the virus scanner flagged
    (status page). Upload it first with the ticket from ``cv/upload-url``."""

    cv_object_key: str = Field(min_length=1, max_length=500)
    cv_filename: str = Field(min_length=1, max_length=255, pattern=r"(?i)\.pdf$")


class ApplicationReceived(BaseModel):
    status: str = "received"
    quiz_token: str | None = None
    status_token: str | None = None
    # the assessment's length for the success panel: the same two numbers the
    # invite prints, so the candidate reads one duration everywhere
    question_count: int | None = None
    seconds_per_question: int | None = None
    # the day the status page promises, so the panel can say it right away
    decision_expected_by: date | None = None


class StatusQuizOut(BaseModel):
    """Quiz progress on the candidate status page. Never carries a score."""

    status: str
    answered: int
    timed_out: int
    total: int
    completed_at: datetime | None
    # the candidate's own assessment link while it can still be taken, minted
    # fresh for this application; None once completed, expired or decided
    url: str | None = None
    # an expired link that is still the latest attempt: its quiz page asks
    # for a new link through the reissue route (27c)
    reissue_url: str | None = None


class StatusScreeningAnswer(BaseModel):
    """A screening answer as the candidate may see it (status page, Article
    15 bundle): the question and their answer, never the recruiter's
    preferred answer or the match."""

    prompt: str
    answer: str | bool | None


class StatusInterviewOut(BaseModel):
    """One interview round on the candidate status page (no interviewer data)."""

    round_number: int
    status: Literal["pending", "booked"]
    completed: bool
    title: str
    scheduled_start: datetime | None
    duration_minutes: int
    # the booking page (pick a time, or reschedule a booked round) while the
    # round is not over and the application is open; None otherwise
    url: str | None = None
    # where to meet, as the team set it (a room or a video-call link); booked
    # rounds only
    location: str | None = None
    # the booked round as a calendar file (the booking page's invite.ics),
    # same lifetime as url; a path on this site
    calendar_url: str | None = None


class ApplicationStatusOut(BaseModel):
    company_name: str
    brand_primary: str | None
    # the header shows the company's own logo (letter tile when unset) and
    # the branding page's corner radius, like the quiz and careers pages
    logo_url: str | None = None
    brand_radius: Literal["sharp", "default", "round"] | None = None
    job_title: str
    candidate_name: str
    cv_filename: str | None
    # the virus scanner flagged the CV and the application is open: the page
    # asks for a new file (never the signature: that is for the team)
    cv_reupload_requested: bool = False
    applied_at: datetime
    stage: str
    quiz: StatusQuizOut | None
    # a day, not a timestamp: the team's date for this application, else
    # applied + the company's decision window (services.decision_dates)
    decision_expected_by: date
    # true once that day has passed without a decision: the page says the
    # team is running late instead of showing an expired promise
    decision_overdue: bool = False
    # G2: honest retention copy + the notice link, server-resolved defaults
    retention_months: int
    privacy_url: str
    # the company name links back to the careers page, and one quiet line
    # says where questions go: the privacy contact when the company set
    # one, else a reply to any of its emails. No screening answers here:
    # the candidate gave them, the page has no use for them (minimisation)
    careers_url: str
    contact_email: str | None = None
    # non-cancelled interview rounds, oldest first
    interviews: list[StatusInterviewOut] = []


class PrivacyRequestReceipt(BaseModel):
    status: Literal["received"]


class StatusLinksRequest(BaseModel):
    """The invalid status page's recovery form: the address applied with."""

    email: EmailStr


class StatusLinksReceipt(BaseModel):
    """Always the same answer, whether or not a mail went out."""

    status: Literal["received"]


class QuizOptionOut(BaseModel):
    key: str
    text_md: str


class QuizQuestionOut(BaseModel):
    """Candidate-facing question. correct_key/explanation MUST never appear here."""

    id: str
    prompt_md: str
    options: list[QuizOptionOut]  # in served (shuffled) order
    time_limit_seconds: int
    deadline_at: datetime
    # server clock at serve time: the client corrects its own clock skew with it
    server_now: datetime
    index: int
    total: int


class QuizStateOut(BaseModel):
    """Attempt progress + the intro context the start gate (screen 18) shows."""

    status: str
    answered: int
    timed_out: int
    total: int
    candidate_name: str
    company_name: str
    job_title: str
    brand_primary: str | None
    # the branding page's logo and corner radius: the quiz header carries the
    # company like the careers page does (None = letter chip / default scale)
    logo_url: str | None = None
    brand_radius: Literal["sharp", "default", "round"] | None = None
    seconds_per_question: int | None
    expires_at: datetime
    practice_available: bool
    # the finished screen links the candidate status page with this
    status_token: str
    # the acknowledgment checkbox links the full telemetry disclosure
    privacy_url: str
    # the intro's "Need more time?" link: shown while the attempt is unstarted
    # and no extra time was granted (the multiplier itself stays server-side)
    can_request_extra_time: bool = False
    # the candidate already asked the team for extra time on this attempt
    extra_time_requested: bool = False
    # the finished screen's "You'll hear back by" line: the same day the
    # status page promises; None once the application is closed
    decision_expected_by: date | None = None


class QuizNextOut(BaseModel):
    done: bool
    question: QuizQuestionOut | None = None


class PracticeQuestionOut(BaseModel):
    """Practice question (screen 19). correct_key/explanation MUST never appear
    here either - practice never reveals answers."""

    id: str
    prompt_md: str
    options: list[QuizOptionOut]  # shuffled per serve
    time_limit_seconds: int


class PracticeOut(BaseModel):
    question: PracticeQuestionOut | None = None


class QuizAnswerIn(BaseModel):
    question_id: str = Field(min_length=1, max_length=100)
    answer_key: str = Field(pattern=r"^[a-d]$")


class QuizAnswerOut(BaseModel):
    recorded: bool = True


class QuizEvent(BaseModel):
    type: Literal["blur", "paste", "resize"]
    duration_ms: int | None = Field(default=None, ge=0, le=600_000)
    question_id: str | None = Field(default=None, max_length=100)


class QuizEventsIn(BaseModel):
    events: list[QuizEvent] = Field(max_length=100)


class QuizEventsOut(BaseModel):
    recorded: bool = True


class InterviewSlotBody(BaseModel):
    start: datetime
    # the candidate's browser zone (IANA); an unknown name is dropped, not
    # rejected, so a quirky browser can still book
    timezone: str | None = None
    # the browser's hour cycle (true: 12-hour); mails read the time on it
    hour12: bool | None = None

    @field_validator("timezone", mode="before")
    @classmethod
    def _known_zone(cls, value: object) -> str | None:
        if not isinstance(value, str) or not value or len(value) > 60:
            return None
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError, OSError):
            return None
        return value


class InterviewPublicOut(BaseModel):
    """Candidate booking page (screen 23). Slots render in `timezone`."""

    company_name: str
    brand_primary: str | None
    logo_url: str | None
    brand_radius: Literal["sharp", "default", "round"] | None = None
    job_title: str
    candidate_first_name: str
    title: str
    description: str
    duration_minutes: int
    timezone: str
    status: str
    interviewer_display: str
    available_slots: list[datetime]
    scheduled_start: datetime | None
    location: str
    # booked and its end has passed: no reschedule, cancel or meeting link
    completed: bool = False
    # booked, its start has passed and its end has not: happening now, so
    # only the meeting link shows; reschedule and cancel answer 409
    started: bool = False
    # set when completed or cancelled, for the status-page link
    status_token: str | None = None
    # set only when cancelled: the candidate's own cancel reads differently
    cancelled_by: Literal["candidate", "team"] | None = None
    # the quiet footer line: the company's candidate privacy notice
    privacy_url: str
