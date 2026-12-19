"""Brand lifecycle: applications (pending -> approved | rejected | info requested), logo, claims of imported brands, verified ownership,
suspension. Pending, rejected and suspended organisations have no catalogue or analytics access: Access only counts approved ones."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, File, Query, UploadFile
from pydantic import Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from ..auth import Access, access, require_admin, require_user
from ..db.models import Brand, BrandClaim, Membership, Organization, User, utcnow
from ..db.session import get_db
from ..errors import ApiError
from ..services import brandlife, imaging, publication
from ..services.common import audit, page, unique_slug
from ..services.safe_fetch import safe_link
from .auth import Strict

router = APIRouter(tags=["brand lifecycle"])


def _owned(ac: Access, org_id: str) -> Organization:
    o = ac.db.get(Organization, org_id)
    m = next((x for x in ac.all_memberships if x.org_id == org_id), None)
    if o is None or m is None or m.role != "owner":
        raise ApiError(404, "No such organisation.")
    return o


def application_out(o: Organization) -> dict:
    a = dict(o.application or {})
    return {"id": o.id, "name": o.name, "kind": o.kind, "status": o.status, "application": {k: v for k, v in a.items() if k not in ("admin_note", "logo_key")},
            "logo_url": __import__("backend.services.storage", fromlist=["x"]).public_url(a.get("logo_key")), "admin_note": a.get("admin_note")}


class AppPatch(Strict):
    website: str | None = Field(None, max_length=500)
    description: str | None = Field(None, max_length=4000)
    categories: list[str] | None = Field(None, max_length=12)
    contact_name: str | None = Field(None, max_length=120)
    contact_phone: str | None = Field(None, max_length=40)
    ownership_evidence: str | None = Field(None, max_length=4000)
    requested_integration: Literal["csv_upload", "xlsx_upload", "shopify", "woocommerce", "feed", "api", "none"] | None = None


@router.get("/organizations/{org_id}/application")
def get_application(org_id: str, ac: Access = Depends(access)):
    return application_out(_owned(ac, org_id))


@router.patch("/organizations/{org_id}/application")
def edit_application(org_id: str, body: AppPatch, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """The applicant completes the application, e.g. after an administrator asked for information (it then goes back to pending)."""
    o = _owned(ac, org_id)
    if o.status not in ("pending", "info_requested"):
        raise ApiError(409, "This application can no longer be edited.")
    d = body.model_dump(exclude_unset=True)
    if d.get("website") and not safe_link(d["website"]):
        raise ApiError(422, "Give the website as a full http(s) address.")
    if o.kind == "brand" and "website" in d:
        brandlife.refuse_duplicate(db, o.name, d["website"])
    o.application = (o.application or {}) | d
    if o.status == "info_requested":
        o.status = "pending"
    audit(db, ac.user, "organization.application_edited", "organization", o.id, o.id, fields=list(d))
    db.commit()
    return application_out(o)


@router.put("/organizations/{org_id}/logo")
def application_logo(org_id: str, image: UploadFile = File(...), ac: Access = Depends(access), db: Session = Depends(get_db)):
    o = _owned(ac, org_id)
    if o.status not in ("pending", "info_requested", "approved"):
        raise ApiError(409, "This organisation cannot change its logo now.")
    key, _ = imaging.store_public(imaging.decode(image.file.read(9 * 1024 * 1024)), "logo", 512)
    o.application = (o.application or {}) | {"logo_key": key}
    if o.status == "approved":
        for b in db.scalars(select(Brand).where(Brand.org_id == o.id)):
            b.logo_key = key
    db.commit()
    return application_out(o)


# ---------------------------------------------------------------- administrator decisions

class Decision(Strict):
    action: Literal["approve", "reject", "request_info", "suspend", "reinstate"]
    note: str = Field("", max_length=2000)
    adopt_brand_id: str | None = None          # approve: the applicant owns this imported brand (verified): give it to them instead of creating a new one


@router.post("/admin/organizations/{org_id}/decision")
def decide(org_id: str, body: Decision, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    """approve | reject | request_info | suspend | reinstate. Reject, request_info and suspend need a note the applicant can read.
    Approving a brand application creates its brand from the application (or adopts an imported one) and records who approved it."""
    o = db.get(Organization, org_id)
    if o is None:
        raise ApiError(404, "No such organisation.")
    if body.action in ("reject", "request_info", "suspend") and len(body.note.strip()) < 3:
        raise ApiError(422, "Write a note: the applicant sees it.")
    before = o.status
    new = {"approve": "approved", "reject": "rejected", "request_info": "info_requested", "suspend": "suspended", "reinstate": "approved"}[body.action]
    allowed = {"approve": ("pending", "info_requested", "rejected"), "reject": ("pending", "info_requested"), "request_info": ("pending",),
               "suspend": ("approved",), "reinstate": ("suspended",)}[body.action]
    if o.status not in allowed:
        raise ApiError(409, f"An organisation that is {o.status} cannot be {new} this way.")
    brand = None
    if body.action == "approve" and o.kind == "brand":
        a = o.application or {}
        if body.adopt_brand_id:
            brand = db.get(Brand, body.adopt_brand_id)
            if brand is None or not brandlife.is_imported(db, brand):
                raise ApiError(409, "Only an imported brand without an owner can be adopted.")
            brand.org_id = o.id
        elif not db.scalar(select(Brand.id).where(Brand.org_id == o.id).limit(1)):
            brandlife.refuse_duplicate(db, o.name, a.get("website"), admin=True)
            brand = Brand(org_id=o.id, name=o.name, slug=unique_slug(db, Brand, o.name), description=a.get("description", ""), website=a.get("website") or None,
                          logo_key=a.get("logo_key"))
            brandlife.set_keys(brand)
            db.add(brand)
    o.status = new
    o.application = (o.application or {}) | {"admin_note": body.note.strip() or None}
    publication.bump(db)
    audit(db, me, f"organization.{body.action}", "organization", o.id, o.id, before=before, after=new, note=body.note, brand=brand.id if brand else None)
    db.commit()
    return application_out(o) | {"brand_id": brand.id if brand else None}


class OwnerIn(Strict):
    org_id: str
    note: str = Field(min_length=3, max_length=2000)       # what proof was checked


@router.post("/admin/brands/{brand_id}/owner")
def assign_owner(brand_id: str, body: OwnerIn, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Verified ownership: give a brand (typically an imported one) to an approved brand organisation. Products stay as they are.
    This does not make it a partner: that is a separate admin action (PUT /admin/brands/{id}/partner)."""
    b = db.get(Brand, brand_id)
    o = db.get(Organization, body.org_id)
    if b is None or o is None or o.kind != "brand" or o.status != "approved":
        raise ApiError(404, "No such brand or approved brand organisation.")
    old = b.org_id
    b.org_id = o.id
    audit(db, me, "brand.owner_assigned", "brand", b.id, o.id, from_org=old, note=body.note)
    db.commit()
    return {"id": b.id, "org_id": b.org_id}


# ---------------------------------------------------------------- claims of imported brands

class ClaimIn(Strict):
    brand_id: str
    org_id: str
    evidence: str = Field(min_length=10, max_length=4000)


def claim_out(c: BrandClaim, brand: Brand | None = None, org: Organization | None = None) -> dict:
    return {"id": c.id, "brand_id": c.brand_id, "brand": brand.name if brand else None, "org_id": c.org_id, "org": org.name if org else None, "status": c.status,
            "evidence": c.evidence, "note": c.note, "created_at": c.created_at, "decided_at": c.decided_at}


@router.post("/claims", status_code=201)
def claim(body: ClaimIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """An approved brand claims an imported brand's catalogue and gives evidence of ownership. Nothing changes until an administrator decides."""
    o = _owned(ac, body.org_id)
    b = db.get(Brand, body.brand_id)
    if o.kind != "brand" or o.status != "approved" or b is None or not brandlife.is_imported(db, b):
        raise ApiError(404, "That brand cannot be claimed.")
    if db.scalar(select(BrandClaim.id).where(BrandClaim.brand_id == b.id, BrandClaim.org_id == o.id, BrandClaim.status == "pending")):
        raise ApiError(409, "You have already claimed this brand; an administrator will decide.")
    c = BrandClaim(brand_id=b.id, org_id=o.id, user_id=ac.user.id, evidence=body.evidence)
    db.add(c)
    db.flush()
    audit(db, ac.user, "brand.claimed", "brand", b.id, o.id, claim=c.id)
    db.commit()
    return claim_out(c, b, o)


@router.get("/claims")
def my_claims(ac: Access = Depends(access), db: Session = Depends(get_db)):
    orgs = [m.org_id for m in ac.all_memberships if m.role == "owner"]
    rows = db.scalars(select(BrandClaim).where(BrandClaim.org_id.in_(orgs)).order_by(desc(BrandClaim.created_at))).all() if orgs else []
    return {"items": [claim_out(c, db.get(Brand, c.brand_id), db.get(Organization, c.org_id)) for c in rows]}


@router.get("/admin/claims")
def all_claims(status: Literal["pending", "approved", "rejected"] | None = "pending", limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0),
               _: User = Depends(require_admin), db: Session = Depends(get_db)):
    st = select(BrandClaim).order_by(desc(BrandClaim.created_at))
    if status:
        st = st.where(BrandClaim.status == status)
    rows, total = page(db, st, limit, offset)
    return {"items": [claim_out(c, db.get(Brand, c.brand_id), db.get(Organization, c.org_id)) for c in rows], "total": total}


class ClaimDecision(Strict):
    approve: bool
    note: str = Field(min_length=3, max_length=2000)


@router.post("/admin/claims/{claim_id}/decision")
def decide_claim(claim_id: str, body: ClaimDecision, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    c = db.get(BrandClaim, claim_id)
    if c is None:
        raise ApiError(404, "No such claim.")
    if c.status != "pending":
        raise ApiError(409, "This claim was already decided.")
    b, o = db.get(Brand, c.brand_id), db.get(Organization, c.org_id)
    if body.approve:
        if not brandlife.is_imported(db, b) or o.status != "approved":
            raise ApiError(409, "The brand has an owner already, or the claimant is not approved.")
        b.org_id = o.id
    c.status, c.note, c.decided_by, c.decided_at = ("approved" if body.approve else "rejected"), body.note, me.id, utcnow()
    audit(db, me, "claim.approved" if body.approve else "claim.rejected", "brand", b.id, o.id, claim=c.id, note=body.note)
    db.commit()
    return claim_out(c, b, o)
