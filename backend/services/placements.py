"""The life of an identification: submitted with evidence -> approved by a verifier -> possibly disputed or revoked.

* Nobody approves their own submission, except an administrator acting alone (recorded as such).
* One approved identification per object; approving a new one supersedes the old one.
* Every step is appended to placement_events with the state before and after."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import Access
from ..db.models import Brand, ObjectInstance, Placement, PlacementEvent, Product, ProductVariant, utcnow
from ..errors import ApiError
from . import publishing
from .common import audit


def snap(p: Placement) -> dict:
    return {"status": p.status, "brand_id": p.brand_id, "product_id": p.product_id, "variant_id": p.variant_id, "brand_text": p.brand_text,
            "evidence_kind": p.evidence_kind, "evidence": p.evidence}


def log(db: Session, p: Placement, action: str, actor, before=None, note: str = "") -> None:
    db.add(PlacementEvent(placement_id=p.id, action=action, before=before, after=snap(p), note=note, actor_id=actor.id if actor else None))


def reopen(db: Session, p: Placement, actor, why: str) -> None:
    """What was approved is no longer what is there: off the public site until a verifier looks again."""
    if p.status != "approved":
        return
    before = snap(p)
    p.status = "disputed"
    db.flush()
    log(db, p, "reopened", actor, before, why)
    audit(db, actor, "placement.reopened", "placement", p.id, None, note=why)


def instance_changed(db: Session, instance_id: str, actor, why: str) -> None:
    for p in db.scalars(select(Placement).where(Placement.instance_id == instance_id, Placement.status == "approved").with_for_update()):
        reopen(db, p, actor, why)


def product_changed(db: Session, product: Product, actor, fields: list[str]) -> None:
    """A brand edited what the product IS after it was verified (price, stock and photos do not count)."""
    for p in db.scalars(select(Placement).where(Placement.product_id == product.id, Placement.status == "approved").with_for_update()):
        reopen(db, p, actor, "The brand changed the product's " + ", ".join(fields) + ".")


def submit(db: Session, inst: ObjectInstance, actor, org_id: str, *, product_id, variant_id, brand_id, brand_text, evidence_kind, evidence, notes) -> Placement:
    if inst.review in ("removed", "not_commercial"):
        raise ApiError(409, "This object is not part of the episode's commercial objects.")
    if db.scalar(select(Placement.id).where(Placement.instance_id == inst.id, Placement.status == "pending")):
        raise ApiError(409, "An identification of this object is already waiting for approval. Withdraw it first.")
    if product_id:
        pr = db.get(Product, product_id)
        if pr is None:
            raise ApiError(404, "No such product.")
        if brand_id and brand_id != pr.brand_id:
            raise ApiError(422, "That product belongs to a different brand.")
        brand_id, brand_text = pr.brand_id, None
        if variant_id:
            v = db.get(ProductVariant, variant_id)
            if v is None or v.product_id != pr.id:
                raise ApiError(422, "That variant belongs to a different product.")
    elif variant_id:
        raise ApiError(422, "A variant needs a product.")
    elif brand_id:
        if db.get(Brand, brand_id) is None:
            raise ApiError(404, "No such brand.")
        brand_text = None
    elif not (brand_text or "").strip():
        raise ApiError(422, "Choose a product or at least a brand.")
    p = Placement(instance_id=inst.id, product_id=product_id, variant_id=variant_id, brand_id=brand_id, brand_text=(brand_text or "").strip() or None,
                  evidence_kind=evidence_kind, evidence=evidence, notes=notes, submitted_by=actor.id)
    db.add(p)
    if inst.review == "suggested":
        inst.review = "confirmed"
    db.flush()
    log(db, p, "submitted", actor)
    audit(db, actor, "placement.submitted", "placement", p.id, org_id)
    return p


def decide(db: Session, p: Placement, action: str, note: str, ac: Access, org_id: str) -> None:
    own = p.submitted_by == ac.user.id
    member = ac.member(org_id, "owner", "member", "stylist")
    brand_side = bool(p.brand_id and db.get(Brand, p.brand_id).org_id in ac.memberships)
    live = brand_side and action == "dispute" and publishing.published_placement(db, p)
    if not (own or member or ac.verifier or live):
        raise ApiError(404, "No such identification.")
    before = snap(p)
    if action == "withdraw":
        if not (own or ac.admin):
            raise ApiError(403, "Only the person who submitted this can withdraw it.")
        _need(p, "pending")
        p.status = "rejected"
    elif action in ("approve", "reject"):
        if not ac.verifier:
            raise ApiError(403, "Only verifiers can do this.")
        _need(p, "pending", "disputed")
        if action == "approve":
            if own and not ac.admin:
                raise ApiError(403, "Somebody else has to approve your own submission.")
            for old in db.scalars(select(Placement).where(Placement.instance_id == p.instance_id, Placement.status == "approved", Placement.id != p.id).with_for_update()):
                b = snap(old)
                old.status = "superseded"
                log(db, old, "superseded", ac.user, b, f"replaced by {p.id}")
            db.flush()
            p.status, p.reviewed_by, p.reviewed_at = "approved", ac.user.id, utcnow()
        else:
            p.status, p.reviewed_by, p.reviewed_at = "rejected", ac.user.id, utcnow()
    elif action == "revoke":
        if not (ac.verifier or (member and not ac.admin and own)):
            raise ApiError(403, "Only verifiers can do this.")
        _need(p, "approved", "disputed")
        if not note.strip():
            raise ApiError(422, "Say why it is being revoked.")
        p.status = "revoked"
    elif action == "dispute":
        _need(p, "approved")
        if not note.strip():
            raise ApiError(422, "Say what is wrong.")
        p.status = "disputed"                   # leaves the public site at once, until somebody decides
    db.flush()
    log(db, p, {"approve": "approved", "reject": "rejected", "revoke": "revoked", "dispute": "disputed", "withdraw": "withdrawn"}[action], ac.user, before, note)
    audit(db, ac.user, f"placement.{action}", "placement", p.id, org_id, note=note[:300], self_approved=bool(own and action == "approve"))


def _need(p: Placement, *states: str) -> None:
    if p.status not in states:
        raise ApiError(409, f"This identification is {p.status}; that is not possible now.")
