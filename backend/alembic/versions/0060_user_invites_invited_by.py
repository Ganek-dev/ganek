"""user_invites.invited_by_user_id (board card "Invite page: who invited
you, what the role can do, until when")

The admin who last sent the invite (create or resend). The accept page
names them so a teammate's invite reads differently from a phishing link.
NULL for invites sent before this migration; deleting the user sets it
back to NULL and the page falls back to its old subtitle.

Revision ID: 0060
Revises: 0059
Create Date: 2026-12-09
"""

import sqlalchemy as sa

from alembic import op

revision = "0060"
down_revision = "0059"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "user_invites",
        sa.Column("invited_by_user_id", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        op.f("fk_user_invites_invited_by_user_id_users"),
        "user_invites",
        "users",
        ["invited_by_user_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("fk_user_invites_invited_by_user_id_users"), "user_invites", type_="foreignkey"
    )
    op.drop_column("user_invites", "invited_by_user_id")
