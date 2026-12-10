"""interviews.candidate_timezone (board card "Interview times read right for
a candidate abroad")

The IANA zone of the candidate's browser, sent with book and reschedule.
Candidate mails format the time in it and add the interviewer's time as a
second note. NULL for interviews booked before this migration (or a client
that sent no zone): mails keep the interviewer's zone, as before.

Revision ID: 0061
Revises: 0060
Create Date: 2026-12-10
"""

import sqlalchemy as sa

from alembic import op

revision = "0061"
down_revision = "0060"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("interviews", sa.Column("candidate_timezone", sa.String(60), nullable=True))


def downgrade() -> None:
    op.drop_column("interviews", "candidate_timezone")
