"""Who is calling. Scanning works without an account, so `current_user` may be None.

With Supabase connected: the app sends the Supabase login as `Authorization: Bearer <token>`, and the role comes from
the users table. Without it (tests, local work) two headers are simply believed:

    X-User-Id: <uuid>        X-User-Role: viewer | brand_partner | stylist | admin
    X-Brand-Id: <uuid>       (brand partners only)
"""
from __future__ import annotations

from fastapi import Depends, Header, HTTPException

from .deps import get_store
from .schemas import Role, User
from .settings import settings
from .store import Store


def _supabase_user(store: Store, authorization: str | None) -> User | None:
    if not authorization:
        return None
    if not store.db:
        raise HTTPException(503, "accounts are unavailable right now")
    user = store.db.user(authorization.removeprefix("Bearer "))
    if user is None:
        raise HTTPException(401, "please sign in again")
    return user


def current_user(x_user_id: str | None = Header(None), x_user_role: str | None = Header(None),
                 x_brand_id: str | None = Header(None), authorization: str | None = Header(None),
                 store: Store = Depends(get_store)) -> User | None:
    if settings.supabase_url:                          # never believe the headers on a real deployment, even if it is offline
        return _supabase_user(store, authorization)
    if not x_user_id:
        return None
    try:
        role = Role(x_user_role or "viewer")
    except ValueError:
        raise HTTPException(400, "unknown role")
    return User(id=x_user_id, role=role, brand_id=x_brand_id)


def require_login(user: User | None = Depends(current_user)) -> User:
    if user is None:
        raise HTTPException(401, "login required")
    return user


def require_role(*roles: Role):
    def check(user: User = Depends(require_login)) -> User:
        if user.role not in roles:
            raise HTTPException(403, "not allowed for this role")
        return user
    return check
