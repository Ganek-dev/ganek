import uuid
from datetime import datetime, time
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import UserRole


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    role: UserRole = UserRole.MEMBER


class UserUpdate(BaseModel):
    role: UserRole | None = None
    is_active: bool | None = None


class ProfileUpdate(BaseModel):
    """The signed-in user's own editable profile (card D14)."""

    display_name: str | None = Field(default=None, max_length=100)


class TeamUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    role: UserRole
    display_name: str | None = None
    display_label: str = ""
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime
    # the person also holds a seat in another company: the team page offers
    # "Remove from company" instead of the account-wide deactivate / anonymize
    in_other_companies: bool = False


class TeamMemberOut(BaseModel):
    """The slim teammate view every role may read (pickers, scorecard labels).
    Activity data (last_login_at) stays on the admin-only TeamUserOut."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    role: UserRole
    display_name: str | None = None
    display_label: str = ""
    is_active: bool


class InviteCreate(BaseModel):
    email: EmailStr
    role: UserRole = UserRole.MEMBER


class InviteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    role: UserRole
    created_at: datetime
    expires_at: datetime


class PublicInviteOut(BaseModel):
    """What the accept page may see before the invitee has an account."""

    email: EmailStr
    company_name: str
    role: UserRole
    # the email already has an account (in another company): the invitee
    # signs in and joins instead of setting a password
    existing_account: bool = False
    # that account already holds a seat in the inviting company: the page
    # offers "Go to <company>" instead of Join
    already_member: bool = False
    # "Name (email)" or the email of the admin who sent it; None for old
    # invites or a deleted inviter (the page then falls back)
    inviter_label: str | None = None
    expires_at: datetime | None = None


class InviteJoinRequest(BaseModel):
    token: str = Field(min_length=1, max_length=512)


class InviteAcceptRequest(BaseModel):
    password: str = Field(min_length=10, max_length=128)


DayKey = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


class DayWindow(BaseModel):
    start: str
    end: str

    @field_validator("start", "end")
    @classmethod
    def on_half_hour_grid(cls, v: str) -> str:
        parsed = time.fromisoformat(v)  # raises ValueError -> pydantic error
        if parsed.minute not in (0, 30) or parsed.second or parsed.microsecond:
            raise ValueError("times must be on the 30-minute grid")
        return v

    @model_validator(mode="after")
    def ordered(self) -> "DayWindow":
        if time.fromisoformat(self.start) >= time.fromisoformat(self.end):
            raise ValueError("start must be before end")
        return self


class AvailabilityIn(BaseModel):
    timezone: str = Field(min_length=1, max_length=60)
    days: dict[DayKey, DayWindow]
    # default meeting place for this user's interviews (room or video link)
    location: str = Field(default="", max_length=500)

    @field_validator("timezone")
    @classmethod
    def known_zone(cls, v: str) -> str:
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError(f"unknown timezone {v!r}") from None
        return v


class AvailabilityOut(BaseModel):
    timezone: str
    days: dict[DayKey, DayWindow]
    is_default: bool
    location: str = ""
