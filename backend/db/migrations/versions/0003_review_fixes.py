"""Fixes from the independent review: invitations, session cut-off, QR codes that survive scene edits, one queued job per target"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("sessions_valid_from", sa.DateTime(timezone=True)))
    op.drop_constraint("qr_codes_scene_id_fkey", "qr_codes", type_="foreignkey")
    op.create_foreign_key("qr_codes_scene_id_fkey", "qr_codes", "scenes", ["scene_id"], ["id"], ondelete="SET NULL")
    op.create_index("ux_one_queued_job", "jobs", ["kind", sa.text("coalesce(episode_id::text, '')"), sa.text("coalesce(brand_id::text, '')")], unique=True,
                    postgresql_where=sa.text("status = 'queued'"))
    u = postgresql.UUID(as_uuid=False)
    op.create_table("invitations", sa.Column("id", u, primary_key=True), sa.Column("org_id", u, sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("email", sa.String(254), nullable=False), sa.Column("role", sa.String(20), nullable=False), sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
                    sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False), sa.Column("accepted_at", sa.DateTime(timezone=True)),
                    sa.Column("created_by", u, sa.ForeignKey("users.id", ondelete="SET NULL")), sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
                    sa.CheckConstraint("role IN ('owner', 'member', 'stylist')", name="invitation_role"))
    op.create_index("ix_invitations_org_id", "invitations", ["org_id"])
    op.create_index("ix_invitations_created_by", "invitations", ["created_by"])
    op.execute("ALTER TABLE invitations ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_table("invitations")
    op.drop_index("ux_one_queued_job", "jobs")
    op.drop_constraint("qr_codes_scene_id_fkey", "qr_codes", type_="foreignkey")
    op.create_foreign_key("qr_codes_scene_id_fkey", "qr_codes", "scenes", ["scene_id"], ["id"], ondelete="CASCADE")
    op.drop_column("users", "sessions_valid_from")
