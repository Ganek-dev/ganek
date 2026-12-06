"""jobs.score_line (board card "Jobs: optional per-job score line shown as a
labelled marker")

The recruiter's own line for one job, 0-100 percent, NULL = no line (every
existing job). Drawn next to a quiz score as a labelled marker and nothing
else: no query filters or sorts on it and no stage moves on it (decision
2026-12-06, neutral score colours).

Revision ID: 0058
Revises: 0057
Create Date: 2026-12-06
"""

import sqlalchemy as sa

from alembic import op

revision = "0058"
down_revision = "0057"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("jobs", sa.Column("score_line", sa.SmallInteger(), nullable=True))
    op.create_check_constraint(
        op.f("ck_jobs_score_line_range"),
        "jobs",
        "score_line IS NULL OR (score_line >= 0 AND score_line <= 100)",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_jobs_score_line_range"), "jobs", type_="check")
    op.drop_column("jobs", "score_line")
