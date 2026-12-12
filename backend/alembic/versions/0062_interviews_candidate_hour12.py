"""interviews.candidate_hour12 (board card "Interview emails: one time format
and the candidate's zone in every mail")

The hour cycle the candidate's browser uses (true: 12-hour "9:00 AM", false:
24-hour "09:00"), sent with the zone on book and reschedule. Candidate mails
read the time on that clock. NULL for older bookings or a client that sent
none: mails keep the 24-hour clock, as before.

Revision ID: 0062
Revises: 0061
Create Date: 2026-12-12
"""

import sqlalchemy as sa

from alembic import op

revision = "0062"
down_revision = "0061"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("interviews", sa.Column("candidate_hour12", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("interviews", "candidate_hour12")
