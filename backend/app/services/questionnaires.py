import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Company, Job, Question, Questionnaire, QuestionStatus
from app.schemas.questionnaires import (
    QuestionnaireCreate,
    QuestionnaireDetail,
    QuestionnaireJobRef,
    QuestionnaireListItem,
    QuestionnaireUpdate,
)


class DuplicateNameError(Exception):
    def __init__(self, name: str) -> None:
        super().__init__(f"a questionnaire named {name!r} already exists")
        self.name = name


class InUseError(Exception):
    """A job's quiz still points at the questionnaire, so it cannot go.

    ``jobs.quiz_config.questionnaire_id`` is JSON with no foreign key: deleting
    the row would leave the job silently screening nobody (owner decision
    2026-12-08). Draft, open and closed jobs all count."""

    def __init__(self, jobs: list[QuestionnaireJobRef]) -> None:
        names = ", ".join(job.title for job in jobs)
        noun = "job" if len(jobs) == 1 else "jobs"
        super().__init__(
            f"Used by {len(jobs)} {noun} ({names}). Detach it from each job before deleting."
        )
        self.jobs = jobs


async def jobs_using(
    db: AsyncSession, company: Company, questionnaire_ids: list[uuid.UUID]
) -> dict[str, list[QuestionnaireJobRef]]:
    """Tenant-scoped map of questionnaire id -> jobs whose quiz uses it,
    read from ``jobs.quiz_config.questionnaire_id``. One query for any number
    of sets."""
    if not questionnaire_ids:
        return {}
    ids = [str(questionnaire_id) for questionnaire_id in questionnaire_ids]
    jobs = (
        await db.execute(
            select(Job.id, Job.title, Job.status, Job.quiz_config["questionnaire_id"].astext)
            .where(
                Job.company_id == company.id,
                Job.quiz_config["questionnaire_id"].astext.in_(ids),
            )
            .order_by(Job.title)
        )
    ).all()
    used_by: dict[str, list[QuestionnaireJobRef]] = {}
    for job_id, title, status, questionnaire_id in jobs:
        used_by.setdefault(questionnaire_id, []).append(
            QuestionnaireJobRef(id=job_id, title=title, status=str(status))
        )
    return used_by


async def list_questionnaires(db: AsyncSession, company: Company) -> list[Questionnaire]:
    query = (
        select(Questionnaire)
        .where(Questionnaire.company_id == company.id)
        .order_by(Questionnaire.created_at.desc())
    )
    return list((await db.execute(query)).scalars().all())


async def list_questionnaires_with_stats(
    db: AsyncSession, company: Company
) -> list[QuestionnaireListItem]:
    """List rows with what each set serves today (active refs, difficulty
    split, total time) and the jobs attached to it. Two extra queries for
    the whole list, not one per row."""
    rows = await list_questionnaires(db, company)
    if not rows:
        return []

    all_refs = {ref for row in rows for ref in row.question_refs}
    blocked = set(company.blocked_question_ids or [])
    active: dict[str, Question] = {}
    if all_refs:
        questions = (
            (
                await db.execute(
                    select(Question).where(
                        Question.id.in_(all_refs),
                        Question.status == QuestionStatus.ACTIVE,
                        (Question.company_id.is_(None)) | (Question.company_id == company.id),
                    )
                )
            )
            .scalars()
            .all()
        )
        active = {q.id: q for q in questions if q.id not in blocked}

    used_by = await jobs_using(db, company, [row.id for row in rows])

    items: list[QuestionnaireListItem] = []
    for row in rows:
        served = [active[ref] for ref in row.question_refs if ref in active]
        items.append(
            QuestionnaireListItem(
                id=row.id,
                name=row.name,
                description=row.description,
                shuffle=row.shuffle,
                question_refs=row.question_refs,
                created_at=row.created_at,
                updated_at=row.updated_at,
                active_count=len(served),
                easy_count=sum(1 for q in served if q.difficulty <= 2),
                medium_count=sum(1 for q in served if q.difficulty == 3),
                hard_count=sum(1 for q in served if q.difficulty >= 4),
                total_seconds=sum(q.time_limit_seconds for q in served),
                used_by=used_by.get(str(row.id), []),
            )
        )
    return items


async def get_questionnaire(
    db: AsyncSession, company: Company, questionnaire_id: uuid.UUID
) -> Questionnaire | None:
    return (
        await db.execute(
            select(Questionnaire).where(
                Questionnaire.company_id == company.id,
                Questionnaire.id == questionnaire_id,
            )
        )
    ).scalar_one_or_none()


async def get_questionnaire_detail(
    db: AsyncSession, company: Company, questionnaire_id: uuid.UUID
) -> QuestionnaireDetail | None:
    """The stored set plus the jobs attached to it, for the builder header."""
    questionnaire = await get_questionnaire(db, company, questionnaire_id)
    if questionnaire is None:
        return None
    used_by = await jobs_using(db, company, [questionnaire.id])
    return QuestionnaireDetail(
        id=questionnaire.id,
        name=questionnaire.name,
        description=questionnaire.description,
        shuffle=questionnaire.shuffle,
        question_refs=questionnaire.question_refs,
        created_at=questionnaire.created_at,
        updated_at=questionnaire.updated_at,
        used_by=used_by.get(str(questionnaire.id), []),
    )


async def create_questionnaire(
    db: AsyncSession, company: Company, payload: QuestionnaireCreate
) -> Questionnaire:
    questionnaire = Questionnaire(company_id=company.id, **payload.model_dump())
    db.add(questionnaire)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateNameError(payload.name) from None
    return questionnaire


async def update_questionnaire(
    db: AsyncSession, questionnaire: Questionnaire, payload: QuestionnaireUpdate
) -> Questionnaire:
    values = payload.model_dump(exclude_unset=True)
    for field, value in values.items():
        setattr(questionnaire, field, value)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateNameError(questionnaire.name) from None
    await db.refresh(questionnaire)
    return questionnaire


async def delete_questionnaire(
    db: AsyncSession, company: Company, questionnaire: Questionnaire
) -> None:
    """Refuses with ``InUseError`` while any of the company's jobs uses the set."""
    used_by = await jobs_using(db, company, [questionnaire.id])
    jobs = used_by.get(str(questionnaire.id), [])
    if jobs:
        raise InUseError(jobs)
    await db.delete(questionnaire)
    await db.commit()
