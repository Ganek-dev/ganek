import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Company, Job, Question, Questionnaire, QuestionStatus
from app.schemas.questionnaires import (
    QuestionnaireCreate,
    QuestionnaireJobRef,
    QuestionnaireListItem,
    QuestionnaireUpdate,
)


class DuplicateNameError(Exception):
    def __init__(self, name: str) -> None:
        super().__init__(f"a questionnaire named {name!r} already exists")
        self.name = name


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

    ids = [str(row.id) for row in rows]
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


async def delete_questionnaire(db: AsyncSession, questionnaire: Questionnaire) -> None:
    await db.delete(questionnaire)
    await db.commit()
