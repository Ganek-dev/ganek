from fastapi import APIRouter, HTTPException, Query, status

from app.api.deps import AdminUser, DbSession, StaffCompany
from app.models import Question
from app.schemas.questions import (
    BankQuestionOut,
    BankQuestionPage,
    QuestionCreate,
    QuestionOut,
    QuestionStatsOut,
    QuestionUpdate,
    QuizMatchOut,
    ResolvedQuestion,
    TagCoverageOut,
)
from app.services import questions as questions_service
from app.services import quiz as quiz_service

router = APIRouter(prefix="/questions", tags=["questions"])


async def _get_or_404(db: DbSession, company: StaffCompany, question_id: str) -> Question:
    question = await questions_service.get_company_question(db, company, question_id)
    if question is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")
    return question


ANSWERED_DETAIL = (
    "Candidates have already answered this question, so it cannot change in place. "
    "Use Duplicate and edit: the copy takes your changes and this one is retired "
    "with its results kept."
)


async def _serialize(db: DbSession, items: list[Question]) -> list[QuestionOut]:
    """QuestionOut rows with the answered flag the edit action depends on."""
    answered = await questions_service.answered_question_ids(db, [q.id for q in items])
    out: list[QuestionOut] = []
    for question in items:
        row = QuestionOut.model_validate(question)
        row.answered = question.id in answered
        out.append(row)
    return out


async def _serialize_one(db: DbSession, question: Question) -> QuestionOut:
    return (await _serialize(db, [question]))[0]


@router.get("", response_model=list[QuestionOut])
async def list_questions(db: DbSession, company: StaffCompany) -> list[QuestionOut]:
    return await _serialize(db, await questions_service.list_company_questions(db, company))


@router.get("/bank", response_model=BankQuestionPage)
async def browse_bank(
    db: DbSession,
    company: StaffCompany,
    tag: str | None = None,
    difficulty: int | None = Query(default=None, ge=1, le=5),
    q: str | None = Query(default=None, max_length=200),
    blocked: bool | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> BankQuestionPage:
    """Browse the open question bank the way quizzes will draw from it.

    `blocked=true` lists only this company's blocked questions, `false` only
    the ones still served; omitted, both."""
    blocked_ids = list(company.blocked_question_ids or [])
    items, total = await questions_service.list_bank_questions(
        db,
        tag=tag,
        difficulty=difficulty,
        search=q,
        blocked=blocked,
        blocked_ids=blocked_ids,
        limit=limit,
        offset=offset,
    )
    blocked_set = set(blocked_ids)
    coverage = await questions_service.bank_tag_coverage(db, blocked_ids=blocked_ids)
    return BankQuestionPage(
        items=[
            BankQuestionOut(
                id=question.id,
                domain=question.domain,
                prompt_md=question.prompt_md,
                options=question.options,
                correct_key=question.correct_key,
                explanation_md=question.explanation_md,
                tags=question.tags,
                difficulty=question.difficulty,
                time_limit_seconds=question.time_limit_seconds,
                blocked=question.id in blocked_set,
            )
            for question in items
        ],
        total=total,
        tags=[row.tag for row in coverage],
        coverage=[
            TagCoverageOut(
                tag=row.tag,
                total=row.total,
                by_difficulty=row.by_difficulty,
                blocked=row.blocked,
            )
            for row in coverage
        ],
    )


@router.get("/match", response_model=QuizMatchOut)
async def quiz_match(
    db: DbSession,
    company: StaffCompany,
    tags: str = Query(default="", max_length=600, description="Comma-separated tags"),
    difficulties: str = Query(default="", max_length=20, description="Comma-separated levels 1-5"),
) -> QuizMatchOut:
    """How many questions a tag-auto quiz with these tags and levels can draw
    from, for the job form. Counts this company's private questions too and
    skips its blocklist, like a real attempt. Unknown levels are ignored."""
    cleaned_tags = [tag.strip().lower() for tag in tags.split(",") if tag.strip()][:10]
    levels = [int(level) for level in difficulties.split(",") if level.strip().isdigit()]
    levels = [level for level in levels if 1 <= level <= 5]
    summary = await quiz_service.summarize_pool(db, company, tags=cleaned_tags, difficulties=levels)
    return QuizMatchOut(
        total=summary.total,
        by_difficulty=summary.by_difficulty,
        time_limit_seconds_total=summary.time_limit_seconds_total,
    )


@router.get("/usage", response_model=dict[str, int])
async def question_usage(
    db: DbSession,
    company: StaffCompany,
    ids: str = Query(
        default="",
        max_length=8000,
        description="Comma-separated question ids to look up questionnaire usage for",
    ),
) -> dict[str, int]:
    """For each requested id, how many of this workspace's questionnaires
    reference it. Ids with zero usage are omitted from the response."""
    id_list = [qid.strip() for qid in ids.split(",") if qid.strip()]
    return await questions_service.questionnaire_usage_counts(db, company, id_list)


@router.get("/stats", response_model=dict[str, QuestionStatsOut])
async def question_stats(
    db: DbSession,
    company: StaffCompany,
    ids: str = Query(
        default="",
        max_length=8000,
        description="Comma-separated question ids to report answer stats for",
    ),
) -> dict[str, QuestionStatsOut]:
    """Answer stats per question, from this workspace's completed quizzes
    only, for checking whether a question's difficulty matches how people
    answer it. Ids never served in this workspace are left out."""
    id_list = [qid.strip() for qid in ids.split(",") if qid.strip()]
    stats = await questions_service.answer_stats(db, company, id_list)
    return {
        qid: QuestionStatsOut(
            served=entry.served,
            correct_rate=entry.correct_rate,
            timeout_rate=entry.timeout_rate,
            avg_response_ms=entry.avg_response_ms,
            hint=entry.hint,
        )
        for qid, entry in stats.items()
    }


@router.get("/resolve", response_model=list[ResolvedQuestion])
async def resolve_questions(
    db: DbSession,
    company: StaffCompany,
    ids: str = Query(
        default="",
        max_length=8000,
        description="Comma-separated question ids (bank slugs and/or company UUIDs)",
    ),
) -> list[ResolvedQuestion]:
    """Resolve question refs to metadata for the questionnaire builder.

    Order matches the request; missing/unauthorized/retired refs are omitted
    so the caller can diff against its own list to detect gaps.
    """
    id_list = [qid.strip() for qid in ids.split(",") if qid.strip()]
    rows = await questions_service.resolve_questions(db, company, id_list)
    blocked = set(company.blocked_question_ids or [])
    return [
        ResolvedQuestion(
            id=question.id,
            prompt_md=question.prompt_md,
            tags=question.tags,
            difficulty=question.difficulty,
            time_limit_seconds=question.time_limit_seconds,
            source=question.source,
            status=question.status,
            blocked=question.id in blocked,
            options={str(key): str(text) for key, text in (question.options or {}).items()},
        )
        for question in rows
    ]


@router.put("/bank/{question_id}/block", status_code=status.HTTP_204_NO_CONTENT)
async def block_bank_question(
    question_id: str, db: DbSession, company: StaffCompany, _admin: AdminUser
) -> None:
    """Company-wide: never serve this bank question in any of our quizzes."""
    if not await questions_service.set_bank_block(db, company, question_id, blocked=True):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")


@router.delete("/bank/{question_id}/block", status_code=status.HTTP_204_NO_CONTENT)
async def unblock_bank_question(
    question_id: str, db: DbSession, company: StaffCompany, _admin: AdminUser
) -> None:
    if not await questions_service.set_bank_block(db, company, question_id, blocked=False):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Question not found")


@router.post("", response_model=QuestionOut, status_code=status.HTTP_201_CREATED)
async def create_question(
    payload: QuestionCreate, db: DbSession, company: StaffCompany, _admin: AdminUser
) -> QuestionOut:
    question = await questions_service.create_company_question(db, company, payload)
    return await _serialize_one(db, question)


@router.patch("/{question_id}", response_model=QuestionOut)
async def update_question(
    question_id: str,
    payload: QuestionUpdate,
    db: DbSession,
    company: StaffCompany,
    _admin: AdminUser,
) -> QuestionOut:
    """Edit in place until the first candidate has seen the question; 409 after
    (owner decision 2026-12-08), when `POST /{id}/duplicate` is the way."""
    question = await _get_or_404(db, company, question_id)
    try:
        updated = await questions_service.update_company_question(db, question, payload)
    except questions_service.QuestionAnsweredError:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=ANSWERED_DETAIL) from None
    return await _serialize_one(db, updated)


@router.post(
    "/{question_id}/duplicate", response_model=QuestionOut, status_code=status.HTTP_201_CREATED
)
async def duplicate_question(
    question_id: str,
    payload: QuestionCreate,
    db: DbSession,
    company: StaffCompany,
    _admin: AdminUser,
) -> QuestionOut:
    """Duplicate and edit: a new question with this content, the old one
    retired (its results kept), questionnaires swapped to the new id in place."""
    question = await _get_or_404(db, company, question_id)
    replacement = await questions_service.duplicate_company_question(db, company, question, payload)
    return await _serialize_one(db, replacement)


@router.delete("/{question_id}", response_model=QuestionOut)
async def retire_question(
    question_id: str, db: DbSession, company: StaffCompany, _admin: AdminUser
) -> QuestionOut:
    """Retire (never hard-delete): attempts may reference the question."""
    question = await _get_or_404(db, company, question_id)
    return await _serialize_one(db, await questions_service.retire_company_question(db, question))


@router.post("/{question_id}/unretire", response_model=QuestionOut)
async def unretire_question(
    question_id: str, db: DbSession, company: StaffCompany, _admin: AdminUser
) -> QuestionOut:
    """Undo a retire: the question is served again; nothing else changes."""
    question = await _get_or_404(db, company, question_id)
    return await _serialize_one(db, await questions_service.unretire_company_question(db, question))
