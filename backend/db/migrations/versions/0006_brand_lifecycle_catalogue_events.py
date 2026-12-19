"""Brand applications and per-member permissions, claims, product schema (publication, validation, Arabic title, attributes), indexes for
large catalogues, one event schema (idempotent), catalogue version counter."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None
U = postgresql.UUID(as_uuid=False)


def _swap(table, name, expr):
    op.drop_constraint(name, table, type_="check")
    op.create_check_constraint(name, table, expr)


def upgrade():
    _swap("organizations", "org_status", "status IN ('pending','approved','rejected','info_requested','suspended')")
    op.add_column("organizations", sa.Column("application", postgresql.JSONB(), nullable=False, server_default="{}"))
    op.add_column("memberships", sa.Column("can_catalogue", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("memberships", sa.Column("can_analytics", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("brands", sa.Column("name_key", sa.String(200)))
    op.add_column("brands", sa.Column("domain", sa.String(200)))
    op.add_column("brands", sa.Column("publication_policy", sa.String(10), nullable=False, server_default="auto"))
    op.create_index("ix_brands_name_key", "brands", ["name_key"])
    op.create_index("ix_brands_domain", "brands", ["domain"])
    # existing brands get their duplicate-prevention keys
    op.execute(r"UPDATE brands SET name_key = left(regexp_replace(lower(name), '\W+', '', 'g'), 200), "
               r"domain = NULLIF(left(regexp_replace(regexp_replace(lower(coalesce(website, '')), '^https?://(www\.)?', ''), '[/:?#].*$', ''), 200), '')")

    op.add_column("products", sa.Column("title_ar", sa.String(300)))
    op.add_column("products", sa.Column("subcategory", sa.String(120)))
    op.add_column("products", sa.Column("attributes", postgresql.JSONB(), nullable=False, server_default="{}"))
    op.add_column("products", sa.Column("validation_status", sa.String(12), nullable=False, server_default="valid"))
    op.add_column("products", sa.Column("validation_issues", postgresql.JSONB(), nullable=False, server_default="[]"))
    _swap("products", "product_moderation", "moderation IN ('pending','approved','rejected','archived','unpublished','removed')")
    op.create_check_constraint("product_validation", "products", "validation_status IN ('valid','attention','invalid')")
    op.add_column("product_images", sa.Column("provenance", sa.String(20)))
    # (brand, sku) unique where present. Older rows with a repeated SKU keep the first; the others lose it (it is also on the source row).
    op.execute("UPDATE products p SET sku = NULL FROM (SELECT id, row_number() OVER (PARTITION BY brand_id, sku ORDER BY created_at, id) n FROM products "
               "WHERE sku IS NOT NULL AND sku <> '') d WHERE p.id = d.id AND d.n > 1")
    op.execute("UPDATE products SET sku = NULL WHERE sku = ''")
    op.create_index("ux_products_brand_sku", "products", ["brand_id", "sku"], unique=True, postgresql_where=sa.text("sku IS NOT NULL AND sku <> ''"))
    op.create_index("ix_products_brand_mod_updated", "products", ["brand_id", "moderation", "updated_at"])
    op.create_index("ix_products_mod_type", "products", ["moderation", "product_type"])
    op.create_index("ix_product_images_sha256", "product_images", ["sha256"])
    # trigram search for ILIKE '%x%' on large catalogues, where the server has the extension (Supabase and most Postgres do; the embedded one does not)
    op.execute("""DO $$ BEGIN
        CREATE EXTENSION IF NOT EXISTS pg_trgm;
        CREATE INDEX IF NOT EXISTS ix_products_title_trgm ON products USING gin (lower(title) gin_trgm_ops);
        CREATE INDEX IF NOT EXISTS ix_products_sku_trgm ON products USING gin (lower(sku) gin_trgm_ops);
    EXCEPTION WHEN OTHERS THEN NULL; END $$""")

    op.add_column("analytics_events", sa.Column("event_id", U))
    for c, t in (("session_id", sa.String(64)), ("scan_id", U), ("object_id", U), ("recommendation_id", sa.String(64)), ("rank", sa.Integer()),
                 ("client_at", sa.DateTime(timezone=True)), ("detail", postgresql.JSONB())):
        op.add_column("analytics_events", sa.Column(c, t))
    op.create_unique_constraint("uq_analytics_events_event_id", "analytics_events", ["event_id"])
    _swap("analytics_events", "event_kind", "kind IN ('impression','product_view','store_click','save','unsave','scan','qr_scan','episode_view','scan_started',"
          "'scan_completed','scene_recognised','object_selected','recommendation_generated')")
    op.create_index("ix_events_created", "analytics_events", ["created_at"])

    op.create_table("brand_claims", sa.Column("id", U, primary_key=True), sa.Column("brand_id", U, sa.ForeignKey("brands.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("org_id", U, sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("user_id", U, sa.ForeignKey("users.id", ondelete="SET NULL")), sa.Column("evidence", sa.Text(), nullable=False),
                    sa.Column("status", sa.String(10), nullable=False, server_default="pending"), sa.Column("note", sa.Text()),
                    sa.Column("decided_by", U, sa.ForeignKey("users.id", ondelete="SET NULL")), sa.Column("decided_at", sa.DateTime(timezone=True)),
                    sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
                    sa.CheckConstraint("status IN ('pending','approved','rejected')", name="claim_status"))
    for c in ("brand_id", "org_id", "user_id", "decided_by"):
        op.create_index(f"ix_brand_claims_{c}", "brand_claims", [c])
    op.create_table("catalogue_state", sa.Column("id", sa.Integer(), primary_key=True), sa.Column("version", sa.BigInteger(), nullable=False))
    op.execute("INSERT INTO catalogue_state (id, version) VALUES (1, 1)")
    for t in ("brand_claims", "catalogue_state"):
        op.execute(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY')


def downgrade():
    op.drop_table("catalogue_state")
    op.drop_table("brand_claims")
    op.drop_index("ix_events_created", "analytics_events")
    op.execute("DELETE FROM analytics_events WHERE kind IN ('unsave','scan_started','scan_completed','scene_recognised','object_selected','recommendation_generated')")
    _swap("analytics_events", "event_kind", "kind IN ('impression','product_view','store_click','save','scan','qr_scan','episode_view')")
    op.drop_constraint("uq_analytics_events_event_id", "analytics_events", type_="unique")
    for c in ("detail", "client_at", "rank", "recommendation_id", "object_id", "scan_id", "session_id", "event_id"):
        op.drop_column("analytics_events", c)
    op.execute("DROP INDEX IF EXISTS ix_products_title_trgm")
    op.execute("DROP INDEX IF EXISTS ix_products_sku_trgm")
    op.drop_index("ix_product_images_sha256", "product_images")
    op.drop_index("ix_products_mod_type", "products")
    op.drop_index("ix_products_brand_mod_updated", "products")
    op.drop_index("ux_products_brand_sku", "products")
    op.drop_column("product_images", "provenance")
    op.drop_constraint("product_validation", "products", type_="check")
    op.execute("UPDATE products SET moderation = 'rejected' WHERE moderation IN ('unpublished','removed')")
    _swap("products", "product_moderation", "moderation IN ('pending','approved','rejected','archived')")
    for c in ("validation_issues", "validation_status", "attributes", "subcategory", "title_ar"):
        op.drop_column("products", c)
    op.drop_index("ix_brands_domain", "brands")
    op.drop_index("ix_brands_name_key", "brands")
    for c in ("publication_policy", "domain", "name_key"):
        op.drop_column("brands", c)
    op.drop_column("memberships", "can_analytics")
    op.drop_column("memberships", "can_catalogue")
    op.drop_column("organizations", "application")
    op.execute("UPDATE organizations SET status = 'pending' WHERE status IN ('rejected','info_requested')")
    _swap("organizations", "org_status", "status IN ('pending','approved','suspended')")
