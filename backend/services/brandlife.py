"""Brand identity rules: duplicate prevention (normalised name, website host), imported vs owned brands."""
from __future__ import annotations

import re
from urllib.parse import urlsplit

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..db.models import Brand, Organization
from ..errors import ApiError
from . import ops


def norm_name(name: str) -> str:
    return re.sub(r"\W+", "", (name or "").lower())[:200]


def domain_of(url: str | None) -> str | None:
    if not url:
        return None
    try:
        host = (urlsplit(url if "//" in url else "//" + url).hostname or "").lower()
    except ValueError:
        return None
    host = re.sub(r"^www\.", "", host)
    return host[:200] or None


def keys(name: str, website: str | None) -> tuple[str, str | None]:
    return norm_name(name), domain_of(website)


def set_keys(b: Brand) -> None:
    b.name_key, b.domain = keys(b.name, b.website)


def find_duplicate(db: Session, name: str, website: str | None, exclude: str | None = None) -> Brand | None:
    nk, dom = keys(name, website)
    conds = [Brand.name_key == nk] if nk else []
    if dom:
        conds.append(Brand.domain == dom)
    if not conds:
        return None
    st = select(Brand).where(or_(*conds)).order_by(Brand.created_at).limit(1)
    if exclude:
        st = st.where(Brand.id != exclude)
    return db.scalar(st)


def refuse_changed_duplicate(db: Session, b: Brand, name: str, website: str | None, admin: bool = False) -> None:
    """On edit, check only the name or website that actually changes: saving a description must not trip over a website another brand already shares."""
    nk, dom = keys(name, website)
    if (nk, dom) != (b.name_key, b.domain):
        refuse_duplicate(db, name if nk != b.name_key else "", website if dom != b.domain else None, exclude=b.id, admin=admin)


def is_imported(db: Session, b: Brand) -> bool:
    """No account owns it: it lives in the built-in catalogue organisation. Never shown as a partner; claimable."""
    o = db.get(Organization, b.org_id)
    return o is not None and o.slug == ops.CATALOGUE[2]


def refuse_duplicate(db: Session, name: str, website: str | None, exclude: str | None = None, admin: bool = False) -> None:
    d = find_duplicate(db, name, website, exclude)
    if d is None:
        return
    claimable = is_imported(db, d)
    msg = ("A brand with this name or website is already on SceneSeen. Its catalogue was imported: claim it with proof of ownership instead of creating a second one."
           if claimable else "A brand with this name or website already exists on SceneSeen.")
    extra = {"existing_brand": {"id": d.id, "name": d.name, "slug": d.slug, "claimable": claimable}} if (claimable or admin) else {}
    raise ApiError(409, msg, "duplicate_brand", **extra)
