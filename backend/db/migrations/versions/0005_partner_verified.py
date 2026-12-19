"""Brands: partner_verified (default false), set only by an admin action that records a note."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("brands", sa.Column("partner_verified", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("brands", sa.Column("partner_note", sa.Text()))
    op.add_column("brands", sa.Column("partner_verified_at", sa.DateTime(timezone=True)))
    op.add_column("brands", sa.Column("partner_verified_by", postgresql.UUID(as_uuid=False), sa.ForeignKey("users.id", ondelete="SET NULL")))
    op.create_index("ix_brands_partner_verified_by", "brands", ["partner_verified_by"])


def downgrade():
    op.drop_index("ix_brands_partner_verified_by", "brands")
    for c in ("partner_verified_by", "partner_verified_at", "partner_note", "partner_verified"):
        op.drop_column("brands", c)
