import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _dedupe_preserve_order(items: list[str]) -> list[str]:
    seen: set[str] = set()
    kept: list[str] = []
    for item in items:
        if item in seen:
            continue
        seen.add(item)
        kept.append(item)
    return kept


class QuestionnaireCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    shuffle: bool = False
    question_refs: list[str] = Field(
        default_factory=list,
        max_length=200,
        description="Ordered question ids (open-bank slugs or company UUIDs)",
    )

    @field_validator("question_refs")
    @classmethod
    def _validate_refs(cls, value: list[str]) -> list[str]:
        cleaned = [ref.strip() for ref in value if ref.strip()]
        if any(len(ref) > 100 for ref in cleaned):
            raise ValueError("question ref must be <= 100 characters")
        return _dedupe_preserve_order(cleaned)


class QuestionnaireUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    shuffle: bool | None = None
    question_refs: list[str] | None = Field(default=None, max_length=200)

    @field_validator("question_refs")
    @classmethod
    def _validate_refs(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        cleaned = [ref.strip() for ref in value if ref.strip()]
        if any(len(ref) > 100 for ref in cleaned):
            raise ValueError("question ref must be <= 100 characters")
        return _dedupe_preserve_order(cleaned)


class QuestionnaireOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    description: str
    shuffle: bool
    question_refs: list[str]
    created_at: datetime
    updated_at: datetime


class QuestionnaireJobRef(BaseModel):
    """A job whose quiz is attached to the questionnaire. Admin-side only."""

    id: uuid.UUID
    title: str
    status: str


class QuestionnaireDetail(QuestionnaireOut):
    """One set as the builder loads it: the stored row plus ``used_by``, the
    jobs whose quiz points at it, so the header can name them and say that
    edits reach candidates who start from now on."""

    used_by: list[QuestionnaireJobRef]


class QuestionnaireListItem(QuestionnaireOut):
    """List row: the stored set plus what it would serve today.

    ``active_count`` counts refs that resolve to an active, tenant-visible,
    unblocked question - the same filter the quiz engine applies, so a set
    whose refs point at retired or missing questions shows fewer than
    ``len(question_refs)``. The difficulty split and ``total_seconds`` (sum
    of each question's own limit; a job's per-question override is not
    applied) use the same rows. ``used_by`` lists the jobs attached to it.
    """

    active_count: int
    easy_count: int
    medium_count: int
    hard_count: int
    total_seconds: int
    used_by: list[QuestionnaireJobRef]
