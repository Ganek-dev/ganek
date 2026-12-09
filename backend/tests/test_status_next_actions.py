"""Status page next actions (board card "Status page: one current step, next
actions on the page, honest stage copy"): the payload carries the candidate's
own assessment link only while it can be taken, the reissue entry once it
expired, and nothing once the application is closed."""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import read_quiz_token, read_status_token
from app.models import QuizAttempt
from tests.db import database_reachable, s3_reachable
from tests.test_quiz_api import QUIZ_CONFIG, _apply_with_quiz

pytestmark = pytest.mark.skipif(
    not (database_reachable() and s3_reachable()),
    reason="database and object storage required (start postgres+minio or use CI)",
)


@pytest.fixture
def multi_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "mode", "multi")


@pytest.mark.usefixtures("migrated_db", "seeded_bank", "bucket", "multi_mode")
async def test_quiz_link_only_while_actionable(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    quiz_token = await _apply_with_quiz(client, quiz_config=QUIZ_CONFIG)
    assert quiz_token is not None
    status_token = (await client.get(f"/api/v1/public/quiz/{quiz_token}")).json()["status_token"]
    url = f"/api/v1/public/applications/{status_token}"

    quiz = (await client.get(url)).json()["quiz"]
    assert quiz["status"] == "pending"
    assert quiz["url"] is not None and "/quiz/" in quiz["url"]
    assert quiz["reissue_url"] is None
    # a fresh token, but for this application's own attempt
    assert read_quiz_token(quiz["url"].rsplit("/", 1)[-1]) == read_quiz_token(quiz_token)

    # the link expired (not swept yet): no start button, the reissue entry instead
    application_id = read_status_token(status_token)
    await db_session.execute(
        update(QuizAttempt)
        .where(QuizAttempt.application_id == application_id)
        .values(expires_at=datetime.now(UTC) - timedelta(hours=1))
    )
    await db_session.commit()
    quiz = (await client.get(url)).json()["quiz"]
    assert quiz["status"] == "expired"
    assert quiz["url"] is None
    assert quiz["reissue_url"] is not None
    assert read_quiz_token(quiz["reissue_url"].rsplit("/", 1)[-1]) == read_quiz_token(quiz_token)

    # a closed application offers no actions at all
    assert (await client.post(f"{url}/withdraw")).status_code == 200
    quiz = (await client.get(url)).json()["quiz"]
    assert quiz["url"] is None
    assert quiz["reissue_url"] is None
