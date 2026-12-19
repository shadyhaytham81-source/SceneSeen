from alembic import context
from sqlalchemy import create_engine, text

from backend.db.models import Base

url = context.config.get_main_option("sqlalchemy.url")
eng = create_engine(url)
with eng.connect() as c:
    c.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    c.commit()
    context.configure(connection=c, target_metadata=Base.metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()
