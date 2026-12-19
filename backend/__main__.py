"""python -m backend <command>

  migrate                          create / upgrade the database
  create-admin EMAIL [NAME]        make an administrator (asks for a password, or reads SCENESEEN_ADMIN_PASSWORD)
  dev-accounts [--list]            create/update an operator account for a teammate (asks for e-mail and password, never echoed);
                                   --list shows operators and administrators; --role admin|operator (default operator)
  reclassify [--brand SLUG] [--apply]   re-run the product classifier on stored products (report only without --apply)
  purge-events [DAYS]              delete analytics events older than the retention (EVENT_RETENTION_DAYS, default 400)
  video-hashes [N]                 hash videos uploaded before duplicate detection existed
  serve [--worker]                 API on :8000 (--worker also processes jobs in the same process)
  worker [--once]                  AI worker
  demo                             load the reproducible demonstration (docs/DEMO.md)
  demo-cairo [ASSETS]              add the HD demonstration series (scripts/make_cairo_demo.py first)
  import-jsonl DIR BRAND_SLUG      import a scraper/ catalogue folder into an existing brand
  cleanup [--apply]                list (or remove) unused files and footage whose permission ended
  openapi [FILE]                   write the API description used by packages/api-client
  backup FILE / restore FILE       database dump (pg_dump custom format) / restore into an EMPTY database
"""
from __future__ import annotations

import getpass
import json
import logging
import os
import subprocess
import sys
from pathlib import Path


def _pg(tool: str) -> str:
    import shutil
    try:
        import pgserver
        p = Path(pgserver.__file__).parent / "pginstall" / "bin" / tool
        if p.exists():
            return str(p)
    except ImportError:
        pass
    return shutil.which(tool) or sys.exit(f"{tool} not found: install PostgreSQL client tools")


def _dev_accounts(args: list[str]) -> None:
    """Operator accounts for teammates. The password is typed twice, never echoed, never printed, stored only as an Argon2 hash."""
    from sqlalchemy import select

    from .auth import hash_password
    from .db.models import User
    from .db.session import session_scope
    from .services import ops
    if "--list" in args:
        with session_scope() as db:
            rows = db.scalars(select(User).where(User.role.in_(("operator", "admin"))).order_by(User.role, User.email)).all()
            print(f"{'e-mail':36} {'role':9} {'active':7} last login")
            for u in rows:
                print(f"{u.email:36} {u.role:9} {str(u.active):7} {u.last_login_at.strftime('%Y-%m-%d %H:%M') if u.last_login_at else 'never'}")
            print(f"{len(rows)} account(s)")
        return
    role = args[args.index("--role") + 1] if "--role" in args else "operator"
    if role not in ("operator", "admin"):
        sys.exit("--role must be operator or admin")
    email = (input("E-mail: ") if sys.stdin.isatty() or not os.environ.get("SCENESEEN_OPERATOR_EMAIL") else os.environ["SCENESEEN_OPERATOR_EMAIL"]).strip().lower()
    if "@" not in email or len(email) > 254 or " " in email:
        sys.exit("that does not look like an e-mail address")
    name = input("Name (optional): ").strip() if sys.stdin.isatty() else os.environ.get("SCENESEEN_OPERATOR_NAME", "")
    pw = os.environ.get("SCENESEEN_OPERATOR_PASSWORD")        # for scripts; interactive use types it instead
    if pw is None:
        pw = getpass.getpass("Password (10+ characters): ")
        if getpass.getpass("Repeat password: ") != pw:
            sys.exit("the passwords differ")
    if len(pw) < 10:
        sys.exit("the password needs at least 10 characters")
    with session_scope() as db:
        u = db.scalar(select(User).where(User.email == email))
        new = u is None
        u = u or User(email=email)
        if not new and u.role == "admin" and role == "operator":
            role = "admin"                                       # never demote an administrator by accident
        u.name, u.role, u.active, u.password_hash = name or u.name or email.split("@")[0], role, True, hash_password(pw)
        db.add(u)
        db.flush()
        ops.join_studio(db, u)
    print(("created" if new else "updated"), role, "account:", email)


def main(argv: list[str]) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    cmd, args = (argv[0], argv[1:]) if argv else ("", [])
    if cmd == "migrate":
        from .db.session import migrate
        migrate()
        print("database is up to date")
    elif cmd == "create-admin":
        from sqlalchemy import select

        from .auth import hash_password
        from .db.models import User
        from .db.session import session_scope
        email = args[0].lower()
        pw = os.environ.get("SCENESEEN_ADMIN_PASSWORD") or getpass.getpass("Password (10+ characters): ")
        if len(pw) < 10:
            sys.exit("the password needs at least 10 characters")
        with session_scope() as db:
            u = db.scalar(select(User).where(User.email == email)) or User(email=email)
            u.name, u.role, u.active, u.password_hash = (args[1] if len(args) > 1 else u.name or "Administrator"), "admin", True, hash_password(pw)
            db.add(u)
        print("administrator ready:", email)
    elif cmd == "dev-accounts":
        _dev_accounts(args)
    elif cmd == "reclassify":
        from sqlalchemy import select

        from .db.models import Brand
        from .db.session import session_scope
        from .services import reclassify
        with session_scope() as db:
            bid = None
            if "--brand" in args:
                slug = args[args.index("--brand") + 1]
                bid = (db.scalar(select(Brand.id).where(Brand.slug == slug)) or sys.exit("no such brand slug"))
            r = reclassify.plan(db, bid, apply="--apply" in args)
            print(json.dumps({k: v for k, v in r.items() if k != "sample"} | {"sample": r["sample"][:20]}, indent=1, ensure_ascii=False))
            if r["dry_run"]:
                print("\nDry run: nothing was changed. Add --apply to write these changes.")
    elif cmd == "purge-events":
        from .db.session import session_scope
        from .services import events
        with session_scope() as db:
            print(events.purge(db, int(args[0]) if args else None), "events deleted")
    elif cmd == "video-hashes":
        from .db.session import session_scope
        from .services import uploads
        with session_scope() as db:
            print(uploads.backfill_hashes(db, int(args[0]) if args else 50), "videos hashed")
    elif cmd == "serve":
        if "--worker" in args:
            os.environ["AI_INLINE_JOBS"] = "1"
        import uvicorn
        uvicorn.run("backend.main:app", host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8000")))
    elif cmd == "worker":
        from .worker import main as w
        w("--once" in args)
    elif cmd == "demo":
        from .demo import load
        load()
    elif cmd == "demo-cairo":
        from .demo_cairo import load as load_cairo
        load_cairo(*args[:1])
    elif cmd == "import-jsonl":
        from sqlalchemy import select

        from .db.models import Brand, CatalogueImport
        from .db.session import session_scope
        from .services import catalogue, jobs
        d = Path(args[0]).expanduser()
        with session_scope() as db:
            b = db.scalar(select(Brand).where(Brand.slug == args[1])) or sys.exit("no such brand slug")
            rows, errors = catalogue.parse_jsonl((d / "catalogue.jsonl").read_bytes())
            imp = CatalogueImport(brand_id=b.id, format="jsonl", filename=str(d.name), errors=errors)
            db.add(imp)
            db.flush()
            imp.created_count, imp.updated_count = catalogue.upsert(db, b.id, rows, imp, d)
            jobs.enqueue(db, "embed_brand", brand_id=b.id)
            print(f"{imp.created_count} new, {imp.updated_count} updated, {len(errors)} bad lines; embedding job queued")
    elif cmd == "cleanup":
        from .db.session import session_scope
        from .services.cleanup import run
        with session_scope() as db:
            print(json.dumps(run(db, "--apply" in args), indent=1))
    elif cmd == "openapi":
        os.environ.setdefault("SCENESEEN_AI", "off")
        from .main import app
        out = json.dumps(app.openapi(), indent=1, sort_keys=True)
        Path(args[0]).write_text(out) if args else print(out)
    elif cmd in ("backup", "restore"):
        from .db.session import database_url
        url = database_url().replace("postgresql+psycopg://", "postgresql://")
        c = [_pg("pg_dump"), "-Fc", "--no-owner", "-f", args[0], url] if cmd == "backup" else \
            [_pg("pg_restore"), "--no-owner", "--exit-on-error", "-d", url, args[0]]
        subprocess.run(c, check=True)
        print(cmd, "done. Files under data/platform/files (or the storage bucket) are backed up separately: docs/DEPLOYMENT.md")
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
