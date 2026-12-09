import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, status

from app.api.deps import AdminUser, CurrentCompany, CurrentUser, DbSession
from app.core import urls
from app.core.security import create_invite_token
from app.models import Company, User, UserInvite, UserRole
from app.schemas.auth import UserOut
from app.schemas.users import (
    AvailabilityIn,
    AvailabilityOut,
    DayWindow,
    InviteCreate,
    InviteOut,
    ProfileUpdate,
    TeamMemberOut,
    TeamUserOut,
    UserCreate,
    UserUpdate,
)
from app.services import demo_mode
from app.services import interviews as interviews_service
from app.services import invites as invites_service
from app.services import outbox as outbox_service
from app.services import users as users_service

# routes require an admin of the current company, except the team list (any role:
# interviewer pickers and scorecard labels need it)
router = APIRouter(prefix="/users", tags=["users"], dependencies=[])


# /me routes stay ABOVE any /{user_id} routes so "me" never parses as an id.
@router.get("/me/availability", response_model=AvailabilityOut)
async def my_availability(user: CurrentUser) -> AvailabilityOut:
    tz, windows = interviews_service.effective_availability(user)
    days = {
        day: DayWindow(start=f"{start:%H:%M}", end=f"{end:%H:%M}")
        for day, (start, end) in windows.items()
    }
    return AvailabilityOut(
        timezone=tz or "",
        days=days,
        is_default=tz is None,
        location=user.interview_location or "",
    )


@router.put("/me/availability", response_model=AvailabilityOut)
async def set_availability(
    payload: AvailabilityIn, db: DbSession, user: CurrentUser
) -> AvailabilityOut:
    user.interview_availability = {
        "timezone": payload.timezone,
        "days": {day: {"start": w.start, "end": w.end} for day, w in payload.days.items()},
    }
    user.interview_location = payload.location.strip() or None
    await db.commit()
    return AvailabilityOut(
        timezone=payload.timezone,
        days=payload.days,
        is_default=False,
        location=user.interview_location or "",
    )


_SHARED_ACCOUNT_DETAIL = (
    "This person also belongs to another company, so their account cannot be"
    " deactivated or removed from here"
)


def _team_user_out(mate: users_service.Teammate) -> TeamUserOut:
    # the role shown is the seat's in this company, not the user's active one
    return TeamUserOut.model_validate(mate.user).model_copy(
        update={"role": mate.role, "in_other_companies": mate.in_other_companies}
    )


@router.get("", response_model=list[TeamUserOut] | list[TeamMemberOut])
async def list_users(db: DbSession, company: CurrentCompany, user: CurrentUser) -> list[Any]:
    mates = await users_service.list_users(db, company)
    if user.role == UserRole.ADMIN:
        return [_team_user_out(m) for m in mates]
    return [TeamMemberOut.model_validate(m.user).model_copy(update={"role": m.role}) for m in mates]


@router.post(
    "",
    response_model=TeamUserOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[demo_mode.locked],
)
async def create_user(
    payload: UserCreate, db: DbSession, company: CurrentCompany, _admin: AdminUser
) -> User:
    try:
        return await users_service.create_user(db, company, payload)
    except users_service.EmailTakenError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists",
        ) from None


async def _queue_invite_email(
    db: DbSession, company: Company, inviter: User, invite: UserInvite
) -> None:
    await outbox_service.queue_email(
        db,
        kind="team_invite",
        company_id=company.id,
        to=invite.email,
        ref=str(invite.id),
        company_name=company.name,
        inviter_email=inviter.email,
        role=invite.role.value,
        invite_url=urls.invite_url(company, create_invite_token(invite.id)),
        expires_at=invite.expires_at,
        brand_primary=(company.theme or {}).get("primary_color"),
        # an existing account signs in to join; a new one sets a password
        existing_account=await invites_service.account_for_email(db, invite.email) is not None,
    )


@router.get("/invites", response_model=list[InviteOut])
async def list_invites(
    db: DbSession, company: CurrentCompany, _admin: AdminUser
) -> list[UserInvite]:
    return await invites_service.list_invites(db, company)


@router.post(
    "/invites",
    response_model=InviteOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[demo_mode.locked],
)
async def create_invite(
    payload: InviteCreate,
    db: DbSession,
    company: CurrentCompany,
    admin: AdminUser,
) -> UserInvite:
    try:
        invite = await invites_service.create_invite(db, company, payload, inviter=admin)
    except invites_service.AlreadyMemberError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This person is already on your team",
        ) from None
    except invites_service.AccountInactiveError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email belongs to a deactivated account",
        ) from None
    except invites_service.InviteExistsError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This email already has a pending invite",
        ) from None
    await _queue_invite_email(db, company, admin, invite)
    return invite


@router.post(
    "/invites/{invite_id}/resend", response_model=InviteOut, dependencies=[demo_mode.locked]
)
async def resend_invite(
    invite_id: uuid.UUID,
    db: DbSession,
    company: CurrentCompany,
    admin: AdminUser,
) -> UserInvite:
    invite = await invites_service.get_invite(db, company, invite_id)
    if invite is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found")
    invite = await invites_service.resend_invite(db, invite, inviter=admin)
    await _queue_invite_email(db, company, admin, invite)
    return invite


@router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_invite(
    invite_id: uuid.UUID, db: DbSession, company: CurrentCompany, _admin: AdminUser
) -> None:
    invite = await invites_service.get_invite(db, company, invite_id)
    if invite is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found")
    await invites_service.revoke_invite(db, invite)


@router.patch("/me", response_model=UserOut)
async def update_profile(payload: ProfileUpdate, db: DbSession, user: CurrentUser) -> User:
    """Own display name (card D14); an empty value returns to the email fallback."""
    cleaned = (payload.display_name or "").strip()
    user.display_name = cleaned or None
    await db.commit()
    await db.refresh(user)
    return user


@router.patch("/{user_id}", response_model=TeamUserOut, dependencies=[demo_mode.locked])
async def update_user(
    user_id: uuid.UUID,
    payload: UserUpdate,
    db: DbSession,
    company: CurrentCompany,
    _admin: AdminUser,
) -> TeamUserOut:
    mate = await users_service.get_user(db, company, user_id)
    if mate is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    try:
        return _team_user_out(await users_service.update_user(db, company, mate, payload))
    except users_service.LastAdminError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the company's last active admin",
        ) from None
    except users_service.SharedAccountError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=_SHARED_ACCOUNT_DETAIL
        ) from None


@router.post(
    "/{user_id}/anonymize", status_code=status.HTTP_204_NO_CONTENT, dependencies=[demo_mode.locked]
)
async def anonymize_user(
    user_id: uuid.UUID,
    db: DbSession,
    company: CurrentCompany,
    admin: AdminUser,
) -> None:
    """GDPR removal for a teammate: tombstone in place (hard delete is
    FK-blocked by their interviews). Cannot be undone."""
    mate = await users_service.get_user(db, company, user_id)
    if mate is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    try:
        await users_service.anonymize_user(db, company, mate.user, actor_user_id=admin.id)
    except users_service.LastAdminError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the company's last active admin",
        ) from None
    except users_service.SharedAccountError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=_SHARED_ACCOUNT_DETAIL
        ) from None
    except users_service.HasUpcomingInterviewsError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Reassign or cancel their upcoming interviews first",
        ) from None


@router.delete(
    "/{user_id}/membership",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[demo_mode.locked],
)
async def remove_from_company(
    user_id: uuid.UUID,
    db: DbSession,
    company: CurrentCompany,
    admin: AdminUser,
) -> None:
    """Take a teammate's seat in this company away. Their account and their
    seats in other companies stay; a person who belongs only here is
    deactivated or anonymized instead."""
    mate = await users_service.get_user(db, company, user_id)
    if mate is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    try:
        await users_service.remove_seat(db, company, mate, actor_user_id=admin.id)
    except users_service.SelfRemovalError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You cannot remove yourself. Ask another admin to remove you",
        ) from None
    except users_service.OnlySeatError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This person belongs only to this company. Deactivate or remove and"
            " anonymize them instead",
        ) from None
    except users_service.LastAdminError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the company's last active admin",
        ) from None
    except users_service.HasUpcomingInterviewsError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Reassign or cancel their upcoming interviews first",
        ) from None
