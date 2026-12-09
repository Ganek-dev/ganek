"""Recruiter-facing schemas for company-private questions.

correct_key IS present here: recruiters author these questions. The hard
rule forbids it in candidate-facing schemas only.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import QuestionSource, QuestionStatus

OPTION_KEYS = ("a", "b", "c", "d")


class QuestionCreate(BaseModel):
    prompt_md: str = Field(min_length=10, max_length=500)
    options: dict[str, str]
    correct_key: str = Field(pattern=r"^[a-d]$")
    explanation_md: str = Field(default="", max_length=2000)
    tags: list[str] = Field(min_length=1, max_length=10)
    difficulty: int = Field(default=3, ge=1, le=5)
    time_limit_seconds: int = Field(default=15, ge=10, le=60)

    @field_validator("options")
    @classmethod
    def _four_options(cls, value: dict[str, str]) -> dict[str, str]:
        if set(value) != set(OPTION_KEYS):
            raise ValueError("options must have exactly the keys a, b, c, d")
        if any(not text.strip() for text in value.values()):
            raise ValueError("options must not be empty")
        return value

    @field_validator("tags")
    @classmethod
    def _normalize_tags(cls, value: list[str]) -> list[str]:
        return sorted({tag.strip().lower() for tag in value if tag.strip()})


class QuestionUpdate(BaseModel):
    prompt_md: str | None = Field(default=None, min_length=10, max_length=500)
    options: dict[str, str] | None = None
    correct_key: str | None = Field(default=None, pattern=r"^[a-d]$")
    explanation_md: str | None = Field(default=None, max_length=2000)
    tags: list[str] | None = Field(default=None, min_length=1, max_length=10)
    difficulty: int | None = Field(default=None, ge=1, le=5)
    time_limit_seconds: int | None = Field(default=None, ge=10, le=60)
    status: QuestionStatus | None = None

    @field_validator("options")
    @classmethod
    def _four_options(cls, value: dict[str, str] | None) -> dict[str, str] | None:
        if value is not None and set(value) != set(OPTION_KEYS):
            raise ValueError("options must have exactly the keys a, b, c, d")
        return value


class QuestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    prompt_md: str
    options: dict[str, str]
    correct_key: str
    explanation_md: str
    tags: list[str]
    difficulty: int
    time_limit_seconds: int
    status: QuestionStatus
    created_at: datetime
    # a candidate has been served this question: edits now go to a copy
    # (Duplicate and edit) and PATCH answers 409
    answered: bool = False


class BankQuestionOut(BaseModel):
    """Open-bank question as recruiters browse it. Admin-side only - the bank
    is public content, but this schema must never be reused candidate-facing."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    domain: str
    prompt_md: str
    options: dict[str, str]
    correct_key: str
    explanation_md: str
    tags: list[str]
    difficulty: int
    time_limit_seconds: int
    blocked: bool = False  # on this company's blocklist


class TagCoverageOut(BaseModel):
    """Active bank questions per difficulty for one tag. The whole bank, so the
    numbers say whether it covers a role; ``blocked`` counts how many of them
    this company has turned off."""

    tag: str
    total: int
    by_difficulty: dict[int, int]  # level 1-5 -> questions at that level; absent = 0
    blocked: int


class BankQuestionPage(BaseModel):
    items: list[BankQuestionOut]
    total: int
    tags: list[str]  # all distinct bank tags, for filter UIs
    coverage: list[TagCoverageOut]  # one row per tag, same order as ``tags``


class QuizMatchOut(BaseModel):
    """How many questions a tag-auto quiz could draw from right now.

    Mirrors the pool query a real attempt uses (active, tag overlap, allowed
    levels, this company's private questions, company blocklist applied). A
    count for the job form only; nothing is persisted and no sample is drawn.
    """

    total: int
    by_difficulty: dict[int, int]  # level 1-5 -> matching questions at that level
    time_limit_seconds_total: int  # sum of the pool's own per-question limits


class QuestionStatsOut(BaseModel):
    """Calibration report for one question over this workspace's completed
    quizzes. ``hint`` is the fixed rule from the questions service; nothing
    in scoring or selection reads any of this."""

    served: int
    correct_rate: float
    timeout_rate: float
    avg_response_ms: int | None
    hint: Literal["easier", "harder"] | None


class ResolvedQuestion(BaseModel):
    """Question metadata resolved from a ref id - same shape whether it comes
    from the open bank or a company-private set. Used by the questionnaire
    builder to render rows and compute the difficulty mix + total time."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    prompt_md: str
    tags: list[str]
    difficulty: int
    time_limit_seconds: int
    source: QuestionSource
    status: QuestionStatus
    blocked: bool = False  # on this company's blocklist (bank only)
    # option texts for the builder's candidate preview; never correct_key
    options: dict[str, str] = {}
