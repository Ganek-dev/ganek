"""applications.promised_on (board card "Decision window: applicants keep
the date they were promised")

The decision date an applicant was promised when they applied: applied +
the company's decision window at that moment. Changing the window on Hiring
settings then applies to new applicants only; people already waiting keep
their date (owner decision 2026-12-08). NULL = not stamped (rows written
outside services.applications); the status page then falls back to applied
+ the current window.

The backfill stamps every existing row with the date its status page shows
today, so no live promise moves. It mirrors services.decision_dates.
window_days: a stored integer from 1 to 90, otherwise the default of 14.

Revision ID: 0059
Revises: 0058
Create Date: 2026-12-08
"""

import sqlalchemy as sa

from alembic import op

revision = "0059"
down_revision = "0058"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("applications", sa.Column("promised_on", sa.Date(), nullable=True))
    op.execute(
        """
        UPDATE applications AS a
        SET promised_on = (a.created_at AT TIME ZONE 'UTC')::date + CASE
            WHEN jsonb_typeof(c.settings -> 'decision_window_days') = 'number'
                AND (c.settings ->> 'decision_window_days') ~ '^[0-9]{1,2}$'
                AND (c.settings ->> 'decision_window_days')::int BETWEEN 1 AND 90
            THEN (c.settings ->> 'decision_window_days')::int
            ELSE 14
        END
        FROM companies AS c
        WHERE c.id = a.company_id AND a.promised_on IS NULL
        """
    )


def downgrade() -> None:
    op.drop_column("applications", "promised_on")
