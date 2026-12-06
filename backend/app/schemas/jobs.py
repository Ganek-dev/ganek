import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from app.models import EmploymentType, JobStatus, RemotePolicy, SalaryPeriod, Seniority
from app.schemas.scorecard_template import ScorecardCriterion, validate_criteria
from app.services.screening import ScreeningQuestion, validate_questions

DifficultyLevel = Annotated[int, Field(ge=1, le=5)]


def _as_utc(value: datetime | None) -> datetime | None:
    """Date-only input parses naive; a timestamptz column needs an aware value."""
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


ClosesAt = Annotated[datetime | None, AfterValidator(_as_utc)]

# ISO 639-1, optionally with a region ("en", "pl", "pt-BR")
Language = Annotated[str | None, Field(pattern=r"^[a-z]{2}(-[A-Z]{2})?$")]
Department = Annotated[str, Field(max_length=100)]
InternalNote = Annotated[str, Field(max_length=5_000)]
# the recruiter's own line for a job, in percent; shown as a marker, never acted on
ScoreLine = Annotated[int | None, Field(ge=0, le=100)]


def _screening_list(value: object) -> object:
    """Ids filled in, duplicates and the ceiling refused (ValueError -> 422)."""
    if isinstance(value, list):
        raw: list[dict[str, Any]] = [
            item.model_dump() if isinstance(item, ScreeningQuestion) else item for item in value
        ]
        return validate_questions(raw)
    return value


class QuizConfigSchema(BaseModel):
    enabled: bool = False
    tags: list[str] | None = Field(
        default=None, max_length=10, description="Question pool tags; None = use the job's tags"
    )
    question_count: int = Field(default=6, ge=1, le=20)
    include_company_questions: bool = True
    time_limit_seconds: int | None = Field(
        default=20,
        ge=10,
        le=60,
        description="Seconds per question; None = each question's own limit",
    )
    difficulties: list[DifficultyLevel] | None = Field(
        default=None, description="Allowed difficulty levels 1-5; None = all"
    )
    exclude_ids: list[str] = Field(
        default_factory=list, max_length=500, description="Question ids excluded from this job"
    )
    questionnaire_id: uuid.UUID | None = Field(
        default=None,
        description=(
            "Attach a curated questionnaire - its ordered question_refs replace "
            "tag-auto selection; tags and question_count are ignored while attached."
        ),
    )


class QuizPreviewQuestion(BaseModel):
    """Pool entry in the recruiter-side quiz preview. Admin-side only."""

    id: str
    source: str  # "seed" (open bank) or "company"
    tags: list[str]
    difficulty: int
    prompt_md: str
    options: dict[str, str]
    correct_key: str
    excluded: bool  # in this job's exclude_ids
    blocked: bool  # on the company-wide blocklist


class QuizPreviewOut(BaseModel):
    enabled: bool
    tags: list[str]
    question_count: int
    time_limit_seconds: int | None
    difficulties: list[int]
    pool: list[QuizPreviewQuestion]
    eligible_count: int
    eligible_by_tag: dict[str, int]
    sample_question_ids: list[str]


class JobCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description_md: str = Field(default="", max_length=50_000)
    location: str = Field(default="", max_length=200)
    remote_policy: RemotePolicy = RemotePolicy.ONSITE
    employment_type: EmploymentType = EmploymentType.FULL_TIME
    salary_min: int | None = Field(default=None, ge=0)
    salary_max: int | None = Field(default=None, ge=0)
    salary_currency: str | None = Field(default=None, min_length=3, max_length=3)
    salary_period: SalaryPeriod = SalaryPeriod.YEAR
    closes_at: ClosesAt = None
    # close the posting once the closes-on day is over (worker, hourly)
    auto_close: bool = False
    department: Department = ""
    seniority: Seniority | None = None
    language: Language = None
    # a teammate in this workspace (checked in services.jobs)
    owner_user_id: uuid.UUID | None = None
    internal_note: InternalNote = ""
    tags: list[str] = Field(default_factory=list, max_length=20)
    quiz_config: QuizConfigSchema = Field(default_factory=QuizConfigSchema)
    # None = no line; visual only (a labelled marker next to the quiz score)
    score_line: ScoreLine = None
    # None = copy the company default set (services.jobs.create_job)
    screening_questions: list[ScreeningQuestion] | None = None
    # None = copy the company default criteria (services.jobs.create_job)
    scorecard_template: list[ScorecardCriterion] | None = None

    @field_validator("screening_questions", mode="before")
    @classmethod
    def _validate_questions(cls, value: object) -> object:
        return _screening_list(value)

    @field_validator("scorecard_template")
    @classmethod
    def _validate_template(cls, value: list[ScorecardCriterion] | None) -> object:
        return validate_criteria(value)

    @model_validator(mode="after")
    def _salary_range_valid(self) -> "JobCreate":
        if (
            self.salary_min is not None
            and self.salary_max is not None
            and self.salary_min > self.salary_max
        ):
            raise ValueError("salary_min cannot exceed salary_max")
        return self


class JobUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description_md: str | None = Field(default=None, max_length=50_000)
    location: str | None = Field(default=None, max_length=200)
    remote_policy: RemotePolicy | None = None
    employment_type: EmploymentType | None = None
    salary_min: int | None = Field(default=None, ge=0)
    salary_max: int | None = Field(default=None, ge=0)
    salary_currency: str | None = Field(default=None, min_length=3, max_length=3)
    salary_period: SalaryPeriod | None = None
    closes_at: ClosesAt = None
    auto_close: bool | None = None
    department: Department | None = None
    seniority: Seniority | None = None
    language: Language = None
    owner_user_id: uuid.UUID | None = None
    internal_note: InternalNote | None = None
    tags: list[str] | None = Field(default=None, max_length=20)
    quiz_config: QuizConfigSchema | None = None
    # left out = untouched; an explicit null removes the line
    score_line: ScoreLine = None
    # None = untouched; a list replaces the job's questions
    screening_questions: list[ScreeningQuestion] | None = None
    # None = untouched; a list replaces the job's criteria
    scorecard_template: list[ScorecardCriterion] | None = None

    @field_validator("screening_questions", mode="before")
    @classmethod
    def _validate_questions(cls, value: object) -> object:
        return _screening_list(value)

    @field_validator("scorecard_template")
    @classmethod
    def _validate_template(cls, value: list[ScorecardCriterion] | None) -> object:
        return validate_criteria(value)


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    slug: str
    title: str
    description_md: str
    location: str
    remote_policy: RemotePolicy
    employment_type: EmploymentType
    salary_min: int | None
    salary_max: int | None
    salary_currency: str | None
    salary_period: SalaryPeriod
    closes_at: datetime | None
    auto_close: bool = False
    department: str = ""
    seniority: Seniority | None = None
    language: str | None = None
    owner_user_id: uuid.UUID | None = None
    internal_note: str = ""
    tags: list[str]
    status: JobStatus
    quiz_config: QuizConfigSchema
    score_line: int | None = None
    screening_questions: list[ScreeningQuestion] = []
    scorecard_template: list[ScorecardCriterion] = []
    published_at: datetime | None
    closed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class PreviewLinkOut(BaseModel):
    """A recruiter-made link that renders an unpublished job as candidates
    will see it (spec job posts v2 5.3). Signed, bound to the job, expires."""

    url: str
    expires_at: datetime


class ImportRowIn(BaseModel):
    """One mapped CSV row. Lenient on purpose: a row the service cannot use
    (blank name, bad email) is counted as invalid, never a 422 for the file."""

    name: str = Field(default="", max_length=500)
    email: str = Field(default="", max_length=500)
    source: str | None = Field(default=None, max_length=200)


class CandidateImportIn(BaseModel):
    """CSV import of candidates into a job: rows mapped in the browser, plus
    where the data came from (named in the GDPR art. 14 paragraph of the
    first email). ``dry_run`` is the preview: counts only, nothing written."""

    rows: list[ImportRowIn] = Field(min_length=1, max_length=1000)
    origin: str = Field(min_length=2, max_length=200)
    dry_run: bool = False

    @field_validator("origin")
    @classmethod
    def _strip_origin(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 2:
            raise ValueError("Say where these candidates came from")
        return value


class CandidateImportOut(BaseModel):
    imported: int
    duplicates: int
    invalid: int
    duplicate_rows: list[int]
    invalid_rows: list[int]
    dry_run: bool
