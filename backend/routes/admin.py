"""Administration. Verifiers see only the verification queue; everything else needs the admin role. All changes are audited."""
from __future__ import annotations

import hashlib
import secrets
import shutil
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import Field
from sqlalchemy import delete, desc, func, or_, select, text
from sqlalchemy.orm import Session, selectinload

from .. import auth as A
from .. import serializers as S
from ..auth import Access, access, require_admin
from ..db.models import (ApiClient, AuditLog, Brand, ContactMessage, Episode, Invitation, Job, Membership, ObjectInstance, ObjectOccurrence, Organization, Placement, Product,
                         Season, Show, User, utcnow)
from ..db.session import get_db
from ..errors import ApiError
from ..services import analytics, jobs
from ..services.common import audit, page
from ..settings import get_settings
from .auth import EMAIL, Strict
from .studio import job_dict

router = APIRouter(prefix="/admin", tags=["admin"])


def user_dict(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "role": u.role, "active": u.active, "created_at": u.created_at, "last_login_at": u.last_login_at,
            "organizations": [{"id": m.org_id, "name": m.org.name, "role": m.role, "kind": m.org.kind} for m in u.memberships]}


@router.get("/users")
def users(q: str = Query("", max_length=80), role: str | None = None, limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0),
          _: User = Depends(require_admin), db: Session = Depends(get_db)):
    st = select(User).options(selectinload(User.memberships).selectinload(Membership.org)).order_by(desc(User.created_at))
    if q:
        st = st.where(or_(User.email.icontains(q, autoescape=True), User.name.icontains(q, autoescape=True)))
    if role:
        st = st.where(User.role == role)
    rows, total = page(db, st, limit, offset)
    return {"items": [user_dict(u) for u in rows], "total": total}


class UserPatch(Strict):
    role: Literal["viewer", "verifier", "operator", "admin"] | None = None
    active: bool | None = None


@router.patch("/users/{user_id}")
def edit_user(user_id: str, body: UserPatch, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise ApiError(404, "No such user.")
    d = body.model_dump(exclude_none=True)
    losing = u.role == "admin" and (d.get("role", "admin") != "admin" or d.get("active") is False)
    if losing and not db.scalar(select(User.id).where(User.role == "admin", User.active.is_(True), User.id != u.id).limit(1)):
        raise ApiError(409, "At least one administrator must stay.")
    before = {k: getattr(u, k) for k in d}
    for k, v in d.items():
        setattr(u, k, v)
    if d.get("active") is False:
        A.revoke_all(db, u.id)
    audit(db, me, "user.edited", "user", u.id, before=before, after=d)
    db.commit()
    return user_dict(u)


@router.get("/organizations")
def orgs(status: str | None = None, kind: str | None = None, limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), _: User = Depends(require_admin),
         db: Session = Depends(get_db)):
    st = select(Organization).options(selectinload(Organization.memberships).selectinload(Membership.user)).order_by(Organization.status.desc(), desc(Organization.created_at))
    if status:
        st = st.where(Organization.status == status)
    if kind:
        st = st.where(Organization.kind == kind)
    rows, total = page(db, st, limit, offset)
    return {"items": [org_dict(o) for o in rows], "total": total}


def org_dict(o: Organization) -> dict:
    return {"id": o.id, "kind": o.kind, "name": o.name, "slug": o.slug, "status": o.status, "contact_email": o.contact_email, "created_at": o.created_at, "application": o.application or {},
            "members": [{"user_id": m.user_id, "email": m.user.email, "name": m.user.name, "role": m.role, "can_catalogue": m.can_catalogue, "can_analytics": m.can_analytics}
                        for m in o.memberships]}


class OrgPatch(Strict):
    status: Literal["pending", "approved", "rejected", "info_requested", "suspended"]


@router.patch("/organizations/{org_id}")
def edit_org(org_id: str, body: OrgPatch, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    o = db.get(Organization, org_id)
    if o is None:
        raise ApiError(404, "No such organisation.")
    audit(db, me, "organization.status", "organization", o.id, o.id, before=o.status, after=body.status)
    o.status = body.status
    db.commit()
    return org_dict(o)


class MemberIn(Strict):
    email: str = Field(pattern=EMAIL)
    role: Literal["owner", "member", "stylist"] = "member"
    can_catalogue: bool | None = None          # brand members: manage products and imports (owners always can)
    can_analytics: bool | None = None          # brand members: read reports


def _can_manage(org_id: str, ac: Access) -> None:
    if not ac.member(org_id, "owner"):
        raise ApiError(404, "No such organisation.")


@router.get("/organizations/{org_id}/members")
def members(org_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """Owners manage their own organisation here too."""
    _can_manage(org_id, ac)
    o = db.get(Organization, org_id)
    if o is None:
        raise ApiError(404, "No such organisation.")
    return org_dict(o)


@router.put("/organizations/{org_id}/members")
def set_member(org_id: str, body: MemberIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    _can_manage(org_id, ac)
    o = db.get(Organization, org_id)
    if o is None:
        raise ApiError(404, "No such organisation.")
    if body.role == "stylist" and o.kind != "production":
        raise ApiError(422, "Only productions have stylists.")
    u = db.scalar(select(User).where(User.email == body.email.lower()))
    m = db.scalar(select(Membership).where(Membership.user_id == u.id, Membership.org_id == o.id)) if u else None
    if m is None:
        # addresses are not verified, so an address alone never gives access: the person needs this one-time link
        raw = secrets.token_urlsafe(32)
        db.execute(delete(Invitation).where(Invitation.org_id == o.id, Invitation.email == body.email.lower(), Invitation.accepted_at.is_(None)))
        db.add(Invitation(org_id=o.id, email=body.email.lower(), role=body.role, token_hash=A.sha(raw), expires_at=utcnow() + timedelta(days=7), created_by=ac.user.id))
        audit(db, ac.user, "invitation.created", "organization", o.id, o.id, email=body.email.lower(), role=body.role)
        db.commit()
        return org_dict(o) | {"invitation": {"email": body.email.lower(), "role": body.role, "url": f"{get_settings().web_url}/invite#{raw}", "valid_days": 7}}
    if m.role == "owner" and body.role != "owner":
        _keep_owner(db, o.id, u.id)
    m.role = body.role
    for k in ("can_catalogue", "can_analytics"):
        if getattr(body, k) is not None:
            setattr(m, k, getattr(body, k))
    audit(db, ac.user, "member.set", "organization", o.id, o.id, user=u.id, role=body.role, can_catalogue=m.can_catalogue, can_analytics=m.can_analytics)
    db.commit()
    db.expire_all()
    return org_dict(db.get(Organization, org_id)) | {"invitation": None}


def _keep_owner(db: Session, org_id: str, leaving: str) -> None:
    if not db.scalar(select(Membership.id).where(Membership.org_id == org_id, Membership.role == "owner", Membership.user_id != leaving).limit(1)):
        raise ApiError(409, "At least one owner must stay.")


@router.delete("/organizations/{org_id}/members/{user_id}", status_code=204)
def remove_member(org_id: str, user_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    _can_manage(org_id, ac)
    m = db.scalar(select(Membership).where(Membership.user_id == user_id, Membership.org_id == org_id))
    if m:
        if m.role == "owner":
            _keep_owner(db, org_id, user_id)
        db.delete(m)
        audit(db, ac.user, "member.removed", "organization", org_id, org_id, user=user_id)
        db.commit()


# ---------------------------------------------------------------- verification and moderation

@router.get("/verification")
def verification(status: Literal["pending", "disputed", "approved", "rejected", "revoked"] = "pending", limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0),
                 ac: Access = Depends(access), db: Session = Depends(get_db)):
    if not ac.verifier:
        raise ApiError(403, "Only verifiers can do this.")
    st = (select(Placement, ObjectInstance, Episode, Season, Show, User).join(ObjectInstance, ObjectInstance.id == Placement.instance_id)
          .join(Episode, Episode.id == ObjectInstance.episode_id).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
          .outerjoin(User, User.id == Placement.submitted_by).where(Placement.status == status).options(
              selectinload(Placement.brand), selectinload(Placement.variant), selectinload(Placement.product).selectinload(Product.images),
              selectinload(Placement.product).selectinload(Product.brand)).order_by(Placement.created_at))
    total = db.scalar(select(func.count()).where(Placement.status == status))
    out = []
    for p, i, e, se, sh, u in db.execute(st.limit(limit).offset(offset)):
        best = db.scalar(select(ObjectOccurrence).where(ObjectOccurrence.instance_id == i.id, ObjectOccurrence.crop_key.is_not(None)).order_by(desc(ObjectOccurrence.detection_score)).limit(1))
        out.append(S.placement(p) | {"object": i.label, "crop_url": S.private(best.crop_key) if best else None, "product_detail": S.product(p.product) if p.product else None,
                                     "show": S.show(sh), "episode": S.episode_line(e, se.number), "submitted_by_name": (u.name or u.email) if u else None,
                                     "own_submission": p.submitted_by == ac.user.id})
    return {"items": out, "total": total}


class Moderate(Strict):
    moderation: Literal["pending", "approved", "rejected"]


@router.get("/products")
def mod_products(q: str = Query("", max_length=80), moderation: str | None = None, limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0),
                 _: User = Depends(require_admin), db: Session = Depends(get_db)):
    st = select(Product).join(Brand).options(selectinload(Product.images), selectinload(Product.brand)).order_by(desc(Product.updated_at))
    if q:
        st = st.where(or_(Product.title.icontains(q, autoescape=True), Brand.name.icontains(q, autoescape=True)))
    if moderation:
        st = st.where(Product.moderation == moderation)
    rows, total = page(db, st, limit, offset)
    return {"items": [S.product(p) | {"moderation": p.moderation, "visible": p.visible, "url": p.url} for p in rows], "total": total}


@router.patch("/products/{product_id}")
def moderate(product_id: str, body: Moderate, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    p = db.get(Product, product_id)
    if p is None:
        raise ApiError(404, "No such product.")
    audit(db, me, "product.moderated", "product", p.id, before=p.moderation, after=body.moderation)
    p.moderation = body.moderation
    db.commit()
    return {"id": p.id, "moderation": p.moderation}


class Feature(Strict):
    featured: bool


@router.patch("/shows/{show_id}")
def feature(show_id: str, body: Feature, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    sh = db.get(Show, show_id)
    if sh is None:
        raise ApiError(404, "No such show.")
    sh.featured = body.featured
    audit(db, me, "show.featured", "show", sh.id, value=body.featured)
    db.commit()
    return S.show(sh) | {"featured": sh.featured}


@router.get("/episodes")
def episodes(status: str | None = None, limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    st = select(Episode, Season, Show, Organization).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id).join(Organization, Organization.id == Show.org_id).order_by(desc(Episode.created_at))
    if status:
        st = st.where(Episode.status == status)
    rows, total = page(db, st, limit, offset, scalars=False)
    return {"items": [S.episode_line(e, se.number) | {"status": e.status, "show": S.show(sh) | {"featured": sh.featured}, "production": o.name} for e, se, sh, o in rows], "total": total}


# ---------------------------------------------------------------- operations

@router.get("/jobs")
def all_jobs(status: str | None = None, limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    st = select(Job).order_by(desc(Job.created_at))
    if status:
        st = st.where(Job.status == status)
    rows, total = page(db, st, limit, offset)
    return {"items": [job_dict(j) for j in rows], "total": total}


@router.get("/audit")
def audit_log(action: str = Query("", max_length=60), limit: int = Query(60, ge=1, le=200), offset: int = Query(0, ge=0), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    st = select(AuditLog, User.email).outerjoin(User, User.id == AuditLog.actor_id).order_by(desc(AuditLog.id))
    if action:
        st = st.where(AuditLog.action.startswith(action, autoescape=True))
    rows, total = page(db, st, limit, offset, scalars=False)
    return {"items": [{"id": a.id, "at": a.created_at, "actor": m, "action": a.action, "entity": a.entity, "entity_id": a.entity_id, "detail": a.detail} for a, m in rows], "total": total}


@router.get("/overview")
def overview(days: int = Query(30, ge=1, le=365), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    n = lambda m, *c: db.scalar(select(func.count()).select_from(m).where(*c))
    return analytics.platform_overview(db, days) | {"counts": {
        "users": n(User), "brands": n(Brand), "products": n(Product), "shows": n(Show), "published_episodes": n(Episode, Episode.status == "published"),
        "approved_placements": n(Placement, Placement.status == "approved"), "pending_placements": n(Placement, Placement.status == "pending"),
        "disputed_placements": n(Placement, Placement.status == "disputed"), "pending_organizations": n(Organization, Organization.status == "pending"),
        "failed_jobs": n(Job, Job.status == "failed"), "open_messages": n(ContactMessage, ContactMessage.handled.is_(False))}}


@router.get("/health")
def health(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = get_settings()
    s.var_dir.mkdir(parents=True, exist_ok=True)
    d = shutil.disk_usage(s.var_dir)
    running = db.scalars(select(Job).where(Job.status == "running")).all()
    return {"database": db.scalar(text("select version()")).split(",")[0], "migration": db.scalar(text("select version_num from alembic_version")),
            "ai": s.ai, "auth_provider": s.auth_provider, "storage": s.storage, "environment": s.env, "disk_free_gb": round(d.free / 1e9, 1),
            "disk_warning": d.free < 5e9, "queue": dict(db.execute(select(Job.status, func.count()).group_by(Job.status)).all()),
            "workers": sorted({j.worker for j in running if j.lease_until and j.lease_until > utcnow()}),
            "stuck_jobs": [j.id for j in running if not j.lease_until or j.lease_until < utcnow()]}


@router.get("/messages")
def messages(handled: bool = False, limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), _: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows, total = page(db, select(ContactMessage).where(ContactMessage.handled.is_(handled)).order_by(desc(ContactMessage.created_at)), limit, offset)
    return {"items": [{"id": m.id, "topic": m.topic, "name": m.name, "email": m.email, "message": m.message, "created_at": m.created_at, "handled": m.handled} for m in rows], "total": total}


@router.post("/messages/{message_id}/handled", status_code=204)
def handle_message(message_id: str, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    m = db.get(ContactMessage, message_id)
    if m:
        m.handled = True
        db.commit()


# ---------------------------------------------------------------- integration keys

class ClientIn(Strict):
    org_id: str
    name: str = Field(min_length=2, max_length=120)


@router.post("/api-clients", status_code=201)
def create_client(body: ClientIn, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    if db.get(Organization, body.org_id) is None:
        raise ApiError(404, "No such organisation.")
    raw = "ssk_" + secrets.token_urlsafe(32)
    c = ApiClient(org_id=body.org_id, name=body.name, key_hash=hashlib.sha256(raw.encode()).hexdigest())
    db.add(c)
    db.flush()
    audit(db, me, "api_client.created", "api_client", c.id, body.org_id)
    db.commit()
    return {"id": c.id, "name": c.name, "key": raw, "note": "Shown once. Keep it on your server."}


@router.get("/api-clients")
def clients(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    return {"items": [{"id": c.id, "name": c.name, "org_id": c.org_id, "active": c.active, "created_at": c.created_at} for c in db.scalars(select(ApiClient).order_by(desc(ApiClient.created_at)))]}


@router.delete("/api-clients/{client_id}", status_code=204)
def revoke_client(client_id: str, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    c = db.get(ApiClient, client_id)
    if c:
        c.active = False
        audit(db, me, "api_client.revoked", "api_client", c.id, c.org_id)
        db.commit()


class PartnerIn(Strict):
    verified: bool
    note: str = Field(min_length=3, max_length=1000)


@router.put("/brands/{brand_id}/partner")
def set_partner(brand_id: str, body: PartnerIn, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Mark a brand as a verified SceneSeen partner (or take it back). Only here; the note says why (contract, e-mail, date). Imported
    brands stay unverified, and nothing public calls an unverified brand a partner."""
    b = db.get(Brand, brand_id)
    if b is None:
        raise ApiError(404, "No such brand.")
    before = b.partner_verified
    b.partner_verified, b.partner_note = body.verified, body.note
    b.partner_verified_at, b.partner_verified_by = (utcnow(), me.id) if body.verified else (None, None)
    audit(db, me, "brand.partner_verified" if body.verified else "brand.partner_removed", "brand", b.id, b.org_id, before=before, note=body.note)
    db.commit()
    return {"id": b.id, "name": b.name, "partner_verified": b.partner_verified, "partner_note": b.partner_note, "partner_verified_at": b.partner_verified_at}
