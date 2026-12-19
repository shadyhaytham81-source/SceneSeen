"""Operator helpers: the two built-in organisations and small shared pieces.

Operators act on content and catalogues of ANY organisation through /api/v1/ops (their role is the permission; no membership needed).
Content they create without naming an organisation goes to the built-in production organisation "SceneSeen Studio"; brands created without
an owner go to the built-in brand organisation "SceneSeen Catalogue". Both are ordinary approved organisations, so the normal Studio
and Brand workspaces, publishing rules and rights grants apply to them unchanged. `python -m backend dev-accounts` makes operators
owners of the Studio organisation, so the existing Studio screens work for them too."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db.models import Membership, Organization

STUDIO = ("production", "SceneSeen Studio", "sceneseen-studio")
CATALOGUE = ("brand", "SceneSeen Catalogue", "sceneseen-catalogue")


def _builtin(db: Session, kind: str, name: str, slug: str) -> Organization:
    o = db.scalar(select(Organization).where(Organization.slug == slug))
    if o is None:
        try:
            with db.begin_nested():
                o = Organization(kind=kind, name=name, slug=slug, status="approved")
                db.add(o)
        except IntegrityError:
            o = db.scalar(select(Organization).where(Organization.slug == slug))
    return o


def studio_org(db: Session) -> Organization:
    return _builtin(db, *STUDIO)


def catalogue_org(db: Session) -> Organization:
    return _builtin(db, *CATALOGUE)


def join_studio(db: Session, user) -> None:
    o = studio_org(db)
    db.flush()
    if not db.scalar(select(Membership.id).where(Membership.user_id == user.id, Membership.org_id == o.id)):
        db.add(Membership(user_id=user.id, org_id=o.id, role="owner"))
