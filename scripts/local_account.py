"""Personal all-access account on the LOCAL QA copy. Never run against the shared database.

Two callers:
- scripts/local-account.sh (Terminal): asks for e-mail, name and password.
- the local /preview page (no Terminal): sends {"email", "name", "password"} as JSON on stdin and reads one JSON line back.
  That path works once: after success it writes owner-account.json (e-mail and date only) next to the QA data and refuses
  further use until that file is removed. The password is only ever stored as a hash.
"""
import getpass, json, os, sys, re, fcntl
from datetime import datetime, timezone
from pathlib import Path
from sqlalchemy import select
from backend.auth import hash_password
from backend.db.models import Brand, Membership, Organization, User
from backend.db.session import session_scope
from backend.services.common import audit, unique_slug

var = os.environ.get("SCENESEEN_VAR", "")
web = not sys.stdin.isatty()
marker = Path(var) / "owner-account.json"


def stop(msg: str, code: str = "refused"):
    if web:
        print(json.dumps({"ok": False, "code": code, "message": msg}))
        sys.exit(1)
    sys.exit(msg)


# Only the isolated QA copy: its own embedded database and local sign-in, never a shared or remote one.
qa = Path.home() / "Projects" / "ss-pilot-qa"
if (Path(var) != qa or qa.resolve() != qa or (qa / "pg").resolve() != qa / "pg"
        or not (qa / "pg/PG_VERSION").is_file() or os.environ.get("DATABASE_URL")
        or os.environ.get("AUTH_PROVIDER") != "local" or os.environ.get("SUPABASE_URL")
        or os.environ.get("SCENESEEN_WEB_AUTH") or os.environ.get("SCENESEEN_ENV", "development") != "development"
        or (Path(__file__).resolve().parents[1] / ".env").exists()):
    stop("This only works on the local QA copy (~/Projects/ss-pilot-qa) with local accounts.")

# Keep the one-time check and creation serialized across concurrent web requests.
os.umask(0o077)
lock = (qa / ".owner-setup.lock").open("a")
fcntl.flock(lock, fcntl.LOCK_EX)
if web:
    if marker.exists():
        stop("Your account was already created here. Sign in, or change the password on the Account page.", "done")
    try:
        d = json.loads(sys.stdin.read(4096))
        email, name, pw = str(d["email"]).strip().lower(), str(d.get("name") or "").strip()[:120], str(d["password"])
    except (ValueError, KeyError, TypeError):
        stop("Fill in e-mail and password.", "invalid")
else:
    email = input("E-mail for your local account: ").strip().lower()
    name = input("Your name: ").strip()
    pw = getpass.getpass("Password (10+ characters, typed twice, never shown): ")
    if getpass.getpass("Repeat password: ") != pw:
        stop("the passwords are different")
name = name or email.split("@")[0]
if not re.fullmatch(r"[^@\s]{1,64}@[^@\s]{1,180}\.[^@\s.]{2,24}", email) or len(email) > 254:
    stop("That does not look like an e-mail address.", "invalid")
if not 10 <= len(pw) <= 200:
    stop("Use a password of 10 to 200 characters.", "invalid")

def org(db, user, kind, oname):
    o = db.scalar(select(Organization).join(Membership).where(Membership.user_id == user.id, Organization.kind == kind, Organization.name == oname))
    if o is None:
        o = Organization(kind=kind, name=oname, slug=unique_slug(db, Organization, oname), status="approved", contact_email=user.email)
        db.add(o); db.flush()
        db.add(Membership(user_id=user.id, org_id=o.id, role="owner"))
        audit(db, user, "organization.local_seed", "organization", o.id, o.id, kind=kind)
    return o

with session_scope() as db:
    u = db.scalar(select(User).where(User.email == email))
    if web and u is not None:
        stop("This email is already registered in QA. Use another address.", "exists")
    new = u is None
    u = u or User(email=email)
    u.name, u.role, u.active, u.password_hash = name, "admin", True, hash_password(pw)
    db.add(u); db.flush()
    b = org(db, u, "brand", f"{name}'s test brand")
    org(db, u, "production", f"{name}'s test productions")
    if not db.scalar(select(Brand.id).where(Brand.org_id == b.id)):
        db.add(Brand(org_id=b.id, name=f"{name} Test Brand", slug=unique_slug(db, Brand, f"{name} test brand"), description="Local test brand for trying the catalogue import."))
marker.write_text(json.dumps({"email": email, "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}))
if web:
    print(json.dumps({"ok": True, "email": email, "created": new}))
else:
    print(("created" if new else "updated"), "local admin account:", email)
    print("Sign in at http://127.0.0.1:3321/sign-in")
