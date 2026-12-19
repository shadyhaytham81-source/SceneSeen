"""Row-level security: deny by default for Supabase's anon/authenticated roles.

The API connects as the table owner (which bypasses RLS) and enforces permissions itself. On Supabase the same
tables would otherwise be reachable through the public REST endpoint; with RLS on and no policy they are not."""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def _tables():
    rows = op.get_bind().execute(sa.text("select tablename from pg_tables where schemaname = current_schema()"))
    return [r[0] for r in rows]


def upgrade():
    for t in _tables():
        op.execute(f'ALTER TABLE "{t}" ENABLE ROW LEVEL SECURITY')


def downgrade():
    for t in _tables():
        op.execute(f'ALTER TABLE "{t}" DISABLE ROW LEVEL SECURITY')
