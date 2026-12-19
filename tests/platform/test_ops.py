"""Migrations, persistence across a restart, backup and restore: against a real, separate database."""
import os
import subprocess
import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parents[2]


def run(args, var, **env):
    r = subprocess.run([sys.executable, "-m", "backend", *args], cwd=ROOT, capture_output=True, text=True, timeout=120,
                       env=os.environ | {"SCENESEEN_VAR": str(var), "DATABASE_URL": ""} | env)
    assert r.returncode == 0, r.stderr[-1500:]
    return r.stdout


def sql(url, q):
    e = create_engine(url)
    with e.begin() as c:
        out = c.execute(text(q))
        return out.fetchall() if out.returns_rows else None


@pytest.mark.slow
def test_migrate_restart_backup_restore(tmp_path_factory):
    import pgserver
    from backend.db.session import normalise
    a, b = tmp_path_factory.mktemp("a"), tmp_path_factory.mktemp("b")
    run(["migrate"], a)
    run(["migrate"], a)                                                # idempotent
    run(["create-admin", "boss@x.co"], a, SCENESEEN_ADMIN_PASSWORD="a long password")
    dump = a / "d.dump"
    run(["backup", str(dump)], a)                                      # every command is a new process: the data survived a restart
    s = pgserver.get_server(str(b / "pg"), cleanup_mode="stop")
    url = normalise(s.get_uri())
    run(["restore", str(dump)], b, DATABASE_URL=s.get_uri())
    assert sql(url, "select email, role from users") == [("boss@x.co", "admin")]
    assert sql(url, "select version_num from alembic_version") == [("0006",)]
    off = sql(url, "select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' and not relrowsecurity and relname<>'alembic_version'")
    assert off == []                                                   # every table denies Supabase's anonymous role
    from alembic import command
    from alembic.config import Config
    cfg = Config()
    cfg.set_main_option("script_location", str(ROOT / "backend/db/migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.check(cfg)                                                 # models and migrations agree
    command.downgrade(cfg, "base")
    s.cleanup()


def test_an_anonymous_database_role_sees_nothing(world):
    from backend.db.session import engine
    world.user("a@x.co")
    with engine().begin() as c:
        c.execute(text("do $$ begin if not exists (select 1 from pg_roles where rolname='anon_t') then create role anon_t; end if; end $$"))
        c.execute(text("grant usage on schema public to anon_t; grant select on all tables in schema public to anon_t"))
        c.execute(text("set local role anon_t"))
        assert c.execute(text("select count(*) from users")).scalar() == 0
