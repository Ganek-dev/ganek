import uuid

from fastapi import APIRouter, HTTPException, status

from app.api.deps import DbSession, StaffCompany
from app.models import Questionnaire
from app.schemas.questionnaires import (
    QuestionnaireCreate,
    QuestionnaireDetail,
    QuestionnaireListItem,
    QuestionnaireOut,
    QuestionnaireUpdate,
)
from app.services import questionnaires as questionnaires_service

router = APIRouter(prefix="/questionnaires", tags=["questionnaires"])


async def _get_or_404(
    db: DbSession, company: StaffCompany, questionnaire_id: uuid.UUID
) -> Questionnaire:
    questionnaire = await questionnaires_service.get_questionnaire(db, company, questionnaire_id)
    if questionnaire is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Questionnaire not found")
    return questionnaire


@router.get("", response_model=list[QuestionnaireListItem])
async def list_questionnaires(db: DbSession, company: StaffCompany) -> list[QuestionnaireListItem]:
    """Rows carry what each set serves today (active refs, difficulty split,
    total time) and which jobs use it, so the list and the job form picker
    can flag empty sets without resolving refs client-side."""
    return await questionnaires_service.list_questionnaires_with_stats(db, company)


@router.post("", response_model=QuestionnaireOut, status_code=status.HTTP_201_CREATED)
async def create_questionnaire(
    payload: QuestionnaireCreate, db: DbSession, company: StaffCompany
) -> Questionnaire:
    try:
        return await questionnaires_service.create_questionnaire(db, company, payload)
    except questionnaires_service.DuplicateNameError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None


@router.get("/{questionnaire_id}", response_model=QuestionnaireDetail)
async def get_questionnaire(
    questionnaire_id: uuid.UUID, db: DbSession, company: StaffCompany
) -> QuestionnaireDetail:
    """The set plus ``used_by``: the company's jobs whose quiz points at it."""
    detail = await questionnaires_service.get_questionnaire_detail(db, company, questionnaire_id)
    if detail is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Questionnaire not found")
    return detail


@router.patch("/{questionnaire_id}", response_model=QuestionnaireOut)
async def update_questionnaire(
    questionnaire_id: uuid.UUID,
    payload: QuestionnaireUpdate,
    db: DbSession,
    company: StaffCompany,
) -> Questionnaire:
    questionnaire = await _get_or_404(db, company, questionnaire_id)
    try:
        return await questionnaires_service.update_questionnaire(db, questionnaire, payload)
    except questionnaires_service.DuplicateNameError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from None


@router.delete("/{questionnaire_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_questionnaire(
    questionnaire_id: uuid.UUID, db: DbSession, company: StaffCompany
) -> None:
    """204 when gone. 409 while any job (draft, open or closed) uses the set:
    the detail carries ``jobs`` so the builder can name them."""
    questionnaire = await _get_or_404(db, company, questionnaire_id)
    try:
        await questionnaires_service.delete_questionnaire(db, company, questionnaire)
    except questionnaires_service.InUseError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "questionnaire_in_use",
                "message": str(exc),
                "jobs": [job.model_dump(mode="json") for job in exc.jobs],
            },
        ) from None
