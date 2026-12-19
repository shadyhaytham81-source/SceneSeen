"""Engine and sessions. Without DATABASE_URL an embedded PostgreSQL (pgserver, bundled pgvector) is started under
data/platform/pg, so `git clone && pip install` is enough to develop: no Docker, no system database."""
from __future__ import annotations

import threading
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from ..settings import ROOT, get_settings


def normalise(url: str) -> str:
    for p in ("postgresql://", "postgres://"):
        if url.startswith(p):
            return "postgresql+psycopg://" + url[len(p):]
    return url


_lock = threading.RLock()        # lru_cache alone may run a function twice when two threads call it first


def once(f):
    cached = lru_cache(f)

    def g():
        with _lock:
            return cached()
    g.cache_clear = cached.cache_clear
    return g


@once
def database_url() -> str:
    s = get_settings()
    if s.database_url:
        return normalise(s.database_url)
    import pgserver

    d = Path(s.var_dir) / "pg"
    d.mkdir(parents=True, exist_ok=True)
    return normalise(pgserver.get_server(str(d), cleanup_mode="stop").get_uri())


@once
def engine():
    return create_engine(database_url(), pool_pre_ping=True, pool_size=10, max_overflow=20)


@once
def factory():
    return sessionmaker(engine(), expire_on_commit=False)


@contextmanager
def session_scope():
    s: Session = factory()()
    try:
        yield s
        s.commit()
    except BaseException:
        s.rollback()
        raise
    finally:
        s.close()


def get_db():
    """FastAPI dependency: one transaction per request, committed by the route helper `commit` or rolled back on error."""
    s: Session = factory()()
    try:
        yield s
    except BaseException:
        s.rollback()
        raise
    finally:
        s.close()


def alembic_config():
    from alembic.config import Config

    cfg = Config()
    cfg.set_main_option("script_location", str(ROOT / "backend" / "db" / "migrations"))
    cfg.set_main_option("sqlalchemy.url", database_url().replace("%", "%%"))
    return cfg


def migrate() -> None:
    from alembic import command

    command.upgrade(alembic_config(), "head")
