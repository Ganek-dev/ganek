import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


class ActivityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    type: str
    payload: dict[str, object]
    actor_email: str | None
    actor_name: str | None = None
    application_id: uuid.UUID | None
    # the candidate the event is about, for rows tied to one application
    candidate_name: str | None = None
    created_at: datetime


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    note: str = Field(default="", max_length=2000)
    due_date: date | None = None
    assignee_user_id: uuid.UUID | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    note: str | None = Field(default=None, max_length=2000)
    due_date: date | None = None
    done: bool | None = None


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    note: str
    due_date: date | None
    done_at: datetime | None
    assignee_user_id: uuid.UUID | None
    created_by: uuid.UUID | None
    created_at: datetime


class TodayEvent(BaseModel):  # the user's booked Ganek interviews for the day
    start: str | None
    summary: str
    location: str


class TodayOut(BaseModel):
    events: list[TodayEvent]


class QueueItem(BaseModel):
    """A derived "Your queue" entry computed live from company data (card
    D13). ``key`` is stable while the condition holds and is what a
    dismissal stores."""

    key: str
    # "job-quiz" | "integrity" | "extra-time" | "unbooked" | "scorecard-waiting"
    # | "role-stalled" | "scorecard"
    kind: str
    title: str
    hint: str
    href: str
    since: datetime | None


class QueueOut(BaseModel):
    items: list[QueueItem]


class QueueDismiss(BaseModel):
    key: str = Field(min_length=1, max_length=120)
