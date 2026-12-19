"""Authentication and authorization.

* Identity comes ONLY from a verified token (our own HS256 tokens, or Supabase Auth). Headers never carry a role.
* The platform role and organisation memberships are read from the database on every request, so removing
  someone's access works immediately, whatever their token says.
"""
from __future__ import annotations

import hashlib
import secrets
import time
import uuid
from datetime import timedelta
from functools import lru_cache

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, Request
from sqlalchemy import select, update
from sqlalchemy.orm import Session, selectinload

from .db.models import Brand, Episode, Membership, Organization, RefreshToken, Season, Show, User, utcnow
from .db.session import get_db
from .errors import ApiError
from .settings import Settings, get_settings

_ph = PasswordHasher()
_DUMMY = _ph.hash("not-a-real-password")       # so unknown e-mails take as long as wrong passwords
ISSUER = "sceneseen"


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def hash_password(p: str) -> str:
    return _ph.hash(p)


def check_password(stored: str | None, p: str) -> bool:
    try:
        return _ph.verify(stored or _DUMMY, p) and stored is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


# ---------------------------------------------------------------- tokens

def access_token(user: User, s: Settings) -> str:
    now = int(time.time())
    return jwt.encode({"iss": ISSUER, "sub": user.id, "iat": now, "exp": now + s.access_minutes * 60, "typ": "access"},
                      s.jwt_secret, algorithm="HS256")


def new_refresh(db: Session, user: User, s: Settings, family: str | None = None) -> str:
    raw = secrets.token_urlsafe(40)
    db.add(RefreshToken(user_id=user.id, family=family or str(uuid.uuid4()), token_hash=sha(raw),
                        expires_at=utcnow() + timedelta(days=s.refresh_days)))
    return raw


def rotate_refresh(db: Session, raw: str, s: Settings) -> tuple[User, str]:
    t = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == sha(raw)).with_for_update())
    if t is None or t.revoked_at is not None or t.expires_at < utcnow():
        raise ApiError(401, "Please sign in again.")
    if t.used_at is not None:                   # a rotated token came back: assume theft, end the whole family
        revoke_family(db, t.family)
        db.commit()
        raise ApiError(401, "Please sign in again.")
    user = db.get(User, t.user_id)
    if not user or not user.active:
        raise ApiError(401, "This account is not active.")
    t.used_at = utcnow()
    return user, new_refresh(db, user, s, t.family)


def revoke_family(db: Session, family: str) -> None:
    db.execute(update(RefreshToken).where(RefreshToken.family == family, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=utcnow()))


def revoke_all(db: Session, user_id: str) -> None:
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
               .values(revoked_at=utcnow()))


@lru_cache
def _jwks(url: str):
    return jwt.PyJWKClient(f"{url}/auth/v1/.well-known/jwks.json", cache_keys=True)


def _supabase_user(db: Session, token: str, s: Settings) -> User:
    """Verify a Supabase access token and map it to a local account (created on first use as a viewer)."""
    try:
        opts = {"audience": s.supabase_audience, "issuer": f"{s.supabase_url}/auth/v1", "options": {"require": ["exp", "sub"]}}
        if s.supabase_jwt_secret:
            c = jwt.decode(token, s.supabase_jwt_secret, algorithms=["HS256"], **opts)
        else:
            key = _jwks(s.supabase_url).get_signing_key_from_jwt(token).key
            c = jwt.decode(token, key, algorithms=["RS256", "ES256"], **opts)
    except jwt.PyJWTError as e:
        raise ApiError(401, "Your session has expired. Please sign in again.") from e
    user = db.scalar(select(User).where(User.external_id == c["sub"]))
    if user is None:
        email = (c.get("email") or f"{c['sub']}@users.invalid").lower()
        if db.scalar(select(User).where(User.email == email)):
            raise ApiError(409, "An account with this e-mail already exists.")   # never auto-link: e-mail alone proves nothing
        user = User(external_id=c["sub"], email=email, name=(c.get("user_metadata") or {}).get("name", ""), role="viewer")
        db.add(user)
        db.commit()
    return user


def _bearer(request: Request) -> str | None:
    h = request.headers.get("authorization", "")
    return h[7:].strip() if h.lower().startswith("bearer ") else None


def current_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    """None for guests. A present but invalid token is an error, not a guest."""
    token = _bearer(request)
    if not token:
        return None
    s = get_settings()
    if s.auth_provider == "supabase":
        user = _supabase_user(db, token, s)
    else:
        try:
            c = jwt.decode(token, s.jwt_secret, algorithms=["HS256"], issuer=ISSUER, options={"require": ["exp", "sub", "iss"]})
        except jwt.PyJWTError as e:
            raise ApiError(401, "Your session has expired. Please sign in again.") from e
        if c.get("typ") != "access":
            raise ApiError(401, "Your session has expired. Please sign in again.")
        user = db.get(User, c["sub"])
        if user and user.sessions_valid_from and c.get("iat", 0) < int(user.sessions_valid_from.timestamp()):
            raise ApiError(401, "Your session has expired. Please sign in again.")
    if not user or not user.active:
        raise ApiError(401, "This account is not active.")
    return user


def require_user(user: User | None = Depends(current_user)) -> User:
    if user is None:
        raise ApiError(401, "Please sign in.")
    return user


def require_admin(user: User = Depends(require_user)) -> User:
    if user.role != "admin":
        raise ApiError(403, "Only administrators can do this.")
    return user


def require_operator(user: User = Depends(require_user)) -> User:
    """Operators run the platform's content, catalogue and processing queue; administrators can do everything operators can."""
    if user.role not in ("operator", "admin"):
        raise ApiError(403, "Only operators can do this.")
    return user


# ---------------------------------------------------------------- organisations

class Access:
    """What one signed-in person may touch. Built from the database, never from the request."""

    def __init__(self, db: Session, user: User):
        self.db, self.user = db, user
        rows = db.scalars(select(Membership).where(Membership.user_id == user.id).options(selectinload(Membership.org))).all()
        self.memberships = {m.org_id: m for m in rows if m.org.status == "approved"}
        self.all_memberships = rows

    @property
    def admin(self) -> bool:
        return self.user.role == "admin"

    @property
    def verifier(self) -> bool:
        return self.user.role in ("admin", "verifier")

    def org_ids(self, kind: str) -> list[str]:
        return [i for i, m in self.memberships.items() if m.org.kind == kind]

    def member(self, org_id: str, *roles: str) -> bool:
        m = self.memberships.get(org_id)
        return self.admin or bool(m and (not roles or m.role in roles))

    def brand(self, brand_id: str, perm: str | None = None) -> Brand:
        """perm: "catalogue" or "analytics". Owners and administrators have both; other members need the permission an owner gave them."""
        b = self.db.get(Brand, brand_id)
        if b is None or not self.member(b.org_id, "owner", "member"):
            raise ApiError(404, "No such brand.")          # 404, not 403: do not reveal other organisations' data
        if perm and not self.admin:
            m = self.memberships[b.org_id]
            if m.role != "owner" and not getattr(m, f"can_{perm}"):
                raise ApiError(403, f"You do not have the {perm} permission for this brand. Ask an owner.", "permission_missing")
        return b

    def show(self, show_id: str, *roles: str) -> Show:
        sh = self.db.get(Show, show_id)
        if sh is None or not (self.member(sh.org_id, *roles) or (self.verifier and not roles)):
            raise ApiError(404, "No such show.")
        return sh

    def episode(self, episode_id: str, *roles: str) -> Episode:
        """Members of the production (any role) and platform verifiers may read; pass roles to restrict editing."""
        ep = self.db.get(Episode, episode_id)
        if ep is None:
            raise ApiError(404, "No such episode.")
        sh = self.db.scalar(select(Show).join(Season).where(Season.id == ep.season_id))
        if not (self.member(sh.org_id, *roles) or (self.verifier and not roles)):
            raise ApiError(403 if (self.verifier or self.member(sh.org_id)) else 404,
                           "Your role does not allow this." if (self.verifier or self.member(sh.org_id)) else "No such episode.")
        return ep


def access(user: User = Depends(require_user), db: Session = Depends(get_db)) -> Access:
    return Access(db, user)


EDIT = ("owner", "member")        # production roles that may change structure, upload and publish
VERIFY = ("owner", "member", "stylist")
