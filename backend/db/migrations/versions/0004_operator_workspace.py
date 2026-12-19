"""Operator workspace: operator role, standalone content, episode details and video hash, archived products, job log + heartbeats,
resumable uploads, Brand Data Hub (sources, ingestion runs)."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None
U = postgresql.UUID(as_uuid=False)
NEW_TABLES = ["job_logs", "worker_heartbeats", "upload_sessions", "brand_sources", "ingestion_runs"]


def _now():
    return sa.text("now()")


def _swap_check(table, name, old, new):
    op.drop_constraint(name, table, type_="check")
    op.create_check_constraint(name, table, new)


def upgrade():
    _swap_check("users", "user_role", "", "role IN ('viewer','verifier','operator','admin')")
    _swap_check("shows", "show_kind", "", "kind IN ('series','movie','standalone')")
    _swap_check("products", "product_moderation", "", "moderation IN ('pending','approved','rejected','archived')")
    op.add_column("shows", sa.Column("release_date", sa.Date()))
    op.add_column("episodes", sa.Column("title_ar", sa.String(200)))
    op.add_column("episodes", sa.Column("description", sa.Text(), nullable=False, server_default=""))
    op.add_column("episodes", sa.Column("video_sha256", sa.String(64)))
    op.add_column("episodes", sa.Column("video_bytes", sa.BigInteger()))
    op.create_index("ix_episodes_video_sha256", "episodes", ["video_sha256"])

    op.add_column("jobs", sa.Column("target", sa.String(100)))
    op.add_column("jobs", sa.Column("versions", postgresql.JSONB(), nullable=False, server_default="{}"))
    op.add_column("jobs", sa.Column("started_at", sa.DateTime(timezone=True)))
    op.drop_index("ux_one_queued_job", "jobs")
    op.create_index("ux_one_queued_job", "jobs", ["kind", sa.text("coalesce(episode_id::text, '')"), sa.text("coalesce(brand_id::text, '')"),
                                                   sa.text("coalesce(target, '')")], unique=True, postgresql_where=sa.text("status = 'queued'"))

    op.create_table("job_logs", sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
                    sa.Column("job_id", U, sa.ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("at", sa.DateTime(timezone=True), server_default=_now(), nullable=False),
                    sa.Column("level", sa.String(8), nullable=False, server_default="info"), sa.Column("message", sa.Text(), nullable=False),
                    sa.CheckConstraint("level IN ('info','warning','error')", name="joblog_level"))
    op.create_index("ix_job_logs_job_id", "job_logs", ["job_id"])
    op.create_table("worker_heartbeats", sa.Column("worker", sa.String(60), primary_key=True), sa.Column("host", sa.String(120), nullable=False, server_default=""),
                    sa.Column("pid", sa.Integer()), sa.Column("started_at", sa.DateTime(timezone=True), server_default=_now(), nullable=False),
                    sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False), sa.Column("current_job_id", U))
    op.create_table("upload_sessions", sa.Column("id", U, primary_key=True), sa.Column("episode_id", U, sa.ForeignKey("episodes.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("filename", sa.String(255), nullable=False), sa.Column("ext", sa.String(8), nullable=False), sa.Column("size", sa.BigInteger(), nullable=False),
                    sa.Column("received", sa.BigInteger(), nullable=False, server_default="0"), sa.Column("declared_sha256", sa.String(64)),
                    sa.Column("status", sa.String(12), nullable=False, server_default="open"),
                    sa.Column("created_by", U, sa.ForeignKey("users.id", ondelete="SET NULL")), sa.Column("created_at", sa.DateTime(timezone=True), server_default=_now(), nullable=False),
                    sa.Column("updated_at", sa.DateTime(timezone=True), server_default=_now(), nullable=False),
                    sa.CheckConstraint("status IN ('open','completed','cancelled','expired')", name="upload_status"))
    op.create_index("ix_upload_sessions_episode_id", "upload_sessions", ["episode_id"])
    op.create_index("ix_upload_sessions_created_by", "upload_sessions", ["created_by"])

    op.create_table("brand_sources", sa.Column("id", U, primary_key=True), sa.Column("brand_id", U, sa.ForeignKey("brands.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("kind", sa.String(60), nullable=False), sa.Column("url", sa.Text()),
                    sa.Column("settings", postgresql.JSONB(), nullable=False, server_default="{}"), sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
                    sa.Column("last_sync_at", sa.DateTime(timezone=True)), sa.Column("last_status", sa.String(20)),
                    sa.Column("created_by", U, sa.ForeignKey("users.id", ondelete="SET NULL")), sa.Column("created_at", sa.DateTime(timezone=True), server_default=_now(), nullable=False),
                    sa.CheckConstraint("kind IN ('shopify','woocommerce','csv','json','feed','manual') OR kind LIKE 'scraper:%'", name="source_kind"))
    op.create_index("ix_brand_sources_brand_id", "brand_sources", ["brand_id"])
    op.create_index("ix_brand_sources_created_by", "brand_sources", ["created_by"])
    op.create_table("ingestion_runs", sa.Column("id", U, primary_key=True), sa.Column("source_id", U, sa.ForeignKey("brand_sources.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("brand_id", U, sa.ForeignKey("brands.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("job_id", U, sa.ForeignKey("jobs.id", ondelete="SET NULL")), sa.Column("status", sa.String(12), nullable=False, server_default="queued"),
                    sa.Column("trigger", sa.String(12), nullable=False, server_default="manual"), sa.Column("input_key", sa.Text()),
                    *[sa.Column(c, sa.Integer(), nullable=False, server_default="0") for c in (
                        "discovered", "created_count", "updated_count", "unchanged_count", "duplicates", "failed", "images_downloaded", "images_failed")],
                    sa.Column("errors", postgresql.JSONB(), nullable=False, server_default="[]"), sa.Column("log", postgresql.JSONB(), nullable=False, server_default="[]"),
                    sa.Column("robots", postgresql.JSONB(), nullable=False, server_default="{}"), sa.Column("embed_job_id", U),
                    sa.Column("created_by", U, sa.ForeignKey("users.id", ondelete="SET NULL")), sa.Column("created_at", sa.DateTime(timezone=True), server_default=_now(), nullable=False),
                    sa.Column("started_at", sa.DateTime(timezone=True)), sa.Column("finished_at", sa.DateTime(timezone=True)),
                    sa.CheckConstraint("status IN ('queued','running','done','failed','cancelled')", name="run_status"))
    for c in ("source_id", "brand_id", "job_id", "created_by"):
        op.create_index(f"ix_ingestion_runs_{c}", "ingestion_runs", [c])

    op.add_column("products", sa.Column("moderation_before", sa.String(20)))
    op.add_column("products", sa.Column("archived_at", sa.DateTime(timezone=True)))
    op.add_column("products", sa.Column("source_ref_id", U, sa.ForeignKey("brand_sources.id", ondelete="SET NULL")))
    op.add_column("products", sa.Column("content_hash", sa.String(64)))
    op.add_column("products", sa.Column("sync_issue", sa.String(40)))
    op.add_column("products", sa.Column("last_seen_at", sa.DateTime(timezone=True)))
    op.add_column("products", sa.Column("ingest_run_id", U, sa.ForeignKey("ingestion_runs.id", ondelete="SET NULL")))
    op.create_index("ix_products_source_ref_id", "products", ["source_ref_id"])
    op.create_index("ix_products_ingest_run_id", "products", ["ingest_run_id"])
    for t in NEW_TABLES:
        op.execute(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY')


def downgrade():
    # data written in the new shapes cannot live in the old ones
    op.execute("UPDATE users SET role = 'verifier' WHERE role = 'operator'")
    op.execute("UPDATE shows SET kind = 'movie' WHERE kind = 'standalone'")
    op.execute("UPDATE products SET moderation = 'rejected' WHERE moderation = 'archived'")
    for c in ("ingest_run_id", "last_seen_at", "sync_issue", "content_hash", "source_ref_id", "archived_at", "moderation_before"):
        op.drop_column("products", c)
    for t in ("ingestion_runs", "brand_sources", "upload_sessions", "worker_heartbeats", "job_logs"):
        op.drop_table(t)
    op.execute("DELETE FROM jobs WHERE kind = 'ingest_source'")
    op.drop_index("ux_one_queued_job", "jobs")
    op.create_index("ux_one_queued_job", "jobs", ["kind", sa.text("coalesce(episode_id::text, '')"), sa.text("coalesce(brand_id::text, '')")], unique=True,
                    postgresql_where=sa.text("status = 'queued'"))
    for c in ("started_at", "versions", "target"):
        op.drop_column("jobs", c)
    op.drop_index("ix_episodes_video_sha256", "episodes")
    for c in ("video_bytes", "video_sha256", "description", "title_ar"):
        op.drop_column("episodes", c)
    op.drop_column("shows", "release_date")
    _swap_check("products", "product_moderation", "", "moderation IN ('pending','approved','rejected')")
    _swap_check("shows", "show_kind", "", "kind IN ('series','movie')")
    _swap_check("users", "user_role", "", "role IN ('viewer','verifier','admin')")
