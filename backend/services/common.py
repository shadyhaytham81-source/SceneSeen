from __future__ import annotations

import hmac
import re
import secrets
import threading
import time
import unicodedata
from collections import defaultdict, deque

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db.models import AuditLog
from ..errors import ApiError
from ..settings import get_settings


def slugify(text: str) -> str:
    t = unicodedata.normalize("NFKC", text).lower()
    return (re.sub(r"[^\w]+", "-", t, flags=re.UNICODE).strip("-_") or "item")[:120]


def unique_slug(db: Session, model, text: str) -> str:
    base = slugify(text)
    slug = base
    while db.scalar(select(model.id).where(model.slug == slug)):
        slug = f"{base}-{secrets.token_hex(2)}"
    return slug


def audit(db: Session, actor, action: str, entity: str, entity_id: str | None, org_id: str | None = None, **detail) -> None:
    """An administrator acting inside an organisation they do not belong to is recorded as such (detail.as_admin)."""
    if actor is not None and getattr(actor, "role", None) == "admin" and org_id and "as_admin" not in detail:
        from ..db.models import Membership
        if not db.scalar(select(Membership.id).where(Membership.user_id == actor.id, Membership.org_id == org_id).limit(1)):
            detail["as_admin"] = True
    db.add(AuditLog(actor_id=actor.id if actor else None, action=action, entity=entity, entity_id=entity_id, org_id=org_id,
                    detail=detail))


def page(db: Session, stmt, limit: int, offset: int, *, scalars: bool = True):
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    r = db.execute(stmt.limit(limit).offset(offset))
    return (r.scalars().unique().all() if scalars else r.all()), total


# ---------------------------------------------------------------- rate limiting (per process; see docs/SECURITY.md)

_hits: dict[str, deque] = defaultdict(deque)
_lock = threading.Lock()


def client_ip(request: Request) -> str:
    s = get_settings()
    said = request.headers.get("x-sceneseen-client-ip", "")
    if s.proxy_secret and said and hmac.compare_digest(request.headers.get("x-sceneseen-proxy", ""), s.proxy_secret):
        return said[:64]                        # our own web server, which authenticated itself
    n = s.trusted_proxies
    if n:
        chain = [x.strip() for x in request.headers.get("x-forwarded-for", "").split(",") if x.strip()]
        if len(chain) >= n:
            return chain[-n]
    return request.client.host if request.client else "?"


def hit(key: str, limit: int, seconds: int) -> None:
    if not get_settings().rate_limit:
        return
    now = time.monotonic()
    with _lock:
        q = _hits[key]
        while q and q[0] < now - seconds:
            q.popleft()
        if len(q) >= limit:
            raise ApiError(429, "Too many requests. Please wait a moment.", headers={"Retry-After": str(seconds)})
        q.append(now)
        if len(_hits) > 50_000:
            for k in [k for k, v in _hits.items() if not v or v[-1] < now - 3600]:
                _hits.pop(k, None)


def limiter(name: str, limit: int, seconds: int):
    def dep(request: Request) -> None:
        hit(f"{name}:{client_ip(request)}", limit, seconds)
    return dep
