"""Operator product catalogue: every brand's products in one place. Search, filter, sort, edit, archive, bulk actions, export,
data-quality checks and re-classification. Archived products are never shown to viewers and never matched (moderation = 'archived')."""
from __future__ import annotations

import csv
import io
import json
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import Field
from sqlalchemy import and_, desc, exists, func, or_, select, update
from sqlalchemy.orm import Session, aliased, selectinload

from .. import serializers as S
from ..auth import require_admin
from ..db.models import Brand, Placement, Product, ProductImage, User, utcnow
from ..db.session import get_db
from ..errors import ApiError
from ..services import publication as publication_module
from ..services import catalogue, jobs, reclassify
from ..services.common import audit, page
from ..services.safe_fetch import safe_link
from .auth import Strict
from .studio import csv_safe

router = APIRouter(prefix="/ops", tags=["ops: catalogue"])
OP = Depends(require_admin)
ISSUES = ("no_image", "unknown_type", "no_price", "broken_link", "duplicate")
EXPORT_MAX = 50_000


# ---------------------------------------------------------------- filters

def _norm(col):
    return func.regexp_replace(func.lower(col), r"\W+", "", "g")


def has_image():
    return exists().where(ProductImage.product_id == Product.id, ProductImage.storage_key.is_not(None))


def _embedded():
    return exists().where(ProductImage.product_id == Product.id, ProductImage.embedding.is_not(None))


def _any_image():
    return exists().where(ProductImage.product_id == Product.id)


def _failed():
    return exists().where(ProductImage.product_id == Product.id, ProductImage.error.is_not(None))


def dup_title():
    other = aliased(Product)
    return exists().where(other.brand_id == Product.brand_id, other.id != Product.id, other.moderation != "archived", func.length(_norm(Product.title)) > 0,
                          _norm(other.title) == _norm(Product.title))


def dup_image():
    a, b, other = aliased(ProductImage), aliased(ProductImage), aliased(Product)
    return exists().where(a.product_id == Product.id, a.sha256.is_not(None), b.sha256 == a.sha256, b.product_id != Product.id, other.id == b.product_id,
                          other.moderation != "archived")


def issue_cond(issue: str):
    return {"no_image": ~has_image(), "unknown_type": Product.product_type.is_(None), "no_price": or_(Product.price.is_(None), Product.price == 0),
            "broken_link": Product.sync_issue.is_not(None), "duplicate": or_(dup_title(), dup_image())}[issue]


class Filters:
    """The shared query string of the list and the export."""

    def __init__(self, q: str = Query("", max_length=80), brand_id: str | None = None, umbrella: str | None = Query(None, max_length=60),
                 type: str | None = Query(None, max_length=60, description="a product type, or 'unknown'"), colour: str | None = Query(None, max_length=30),
                 price_min: float | None = Query(None, ge=0), price_max: float | None = Query(None, ge=0), available: bool | None = None, visible: bool | None = None,
                 embedding: Literal["ready", "waiting", "failed", "none"] | None = None, has_images: bool | None = None,
                 archived: Literal["exclude", "only", "include"] = "exclude", issue: Literal["no_image", "unknown_type", "no_price", "broken_link", "duplicate"] | None = None,
                 source_id: str | None = None, publication: Literal["published", "pending_review", "unpublished", "removed", "rejected"] | None = None,
                 validation: Literal["valid", "attention", "invalid"] | None = None):
        self.q, self.brand_id, self.umbrella, self.type, self.colour, self.price_min, self.price_max = q, brand_id, umbrella, type, colour, price_min, price_max
        self.available, self.visible, self.embedding, self.has_images, self.archived, self.issue, self.source_id = available, visible, embedding, has_images, archived, issue, source_id
        self.publication, self.validation = publication, validation

    def where(self) -> list:
        c = []
        if self.q:
            c.append(or_(Product.title.icontains(self.q, autoescape=True), Product.sku.icontains(self.q, autoescape=True)))
        if self.brand_id:
            c.append(Product.brand_id == self.brand_id)
        if self.source_id:
            c.append(Product.source_ref_id == self.source_id)
        if self.umbrella:
            c.append(Product.umbrella == self.umbrella)
        if self.type:
            c.append(Product.product_type.is_(None) if self.type == "unknown" else Product.product_type == self.type)
        if self.colour:
            c.append(Product.colors.any(self.colour.lower()))
        if self.price_min is not None:
            c.append(Product.price >= self.price_min)
        if self.price_max is not None:
            c.append(Product.price <= self.price_max)
        for col, v in ((Product.available, self.available), (Product.visible, self.visible)):
            if v is not None:
                c.append(col.is_(v))
        if self.has_images is not None:
            c.append(has_image() if self.has_images else ~has_image())
        if self.embedding:
            c.append({"ready": _embedded(), "failed": and_(~_embedded(), _failed()), "waiting": and_(~_embedded(), ~_failed(), _any_image()),
                      "none": ~_any_image()}[self.embedding])
        if self.archived == "exclude":
            c.append(Product.moderation != "archived")
        elif self.archived == "only":
            c.append(Product.moderation == "archived")
        if self.issue:
            c.append(issue_cond(self.issue))
        if self.publication:
            c.append(Product.moderation == {v: k for k, v in publication_map().items()}[self.publication])
        if self.validation:
            c.append(Product.validation_status == self.validation)
        return c


def publication_map() -> dict:
    return publication_module.PUBLIC


SORTS = {"updated": Product.updated_at, "created": Product.created_at, "title": func.lower(Product.title), "price": Product.price, "brand": Brand.name}


def ordered(st, sort: str, order: str):
    col = SORTS[sort]
    return st.order_by((col.desc() if order == "desc" else col.asc()).nulls_last(), Product.id)


# ---------------------------------------------------------------- serializing

def embedding_state(p: Product) -> str:
    if not p.images:
        return "none"
    if any(i.embedding is not None for i in p.images):
        return "ready"
    return "failed" if any(i.error for i in p.images) else "waiting"


def product_out(p: Product, dups: set[str] | None = None) -> dict:
    issues = []
    if not any(i.storage_key for i in p.images):
        issues.append("no_image")
    if p.product_type is None:
        issues.append("unknown_type")
    if not p.price:
        issues.append("no_price")
    if p.sync_issue:
        issues.append("broken_link")
    if dups and p.id in dups:
        issues.append("duplicate")
    return {"id": p.id, "brand": {"id": p.brand.id, "name": p.brand.name, "slug": p.brand.slug, "visible": p.brand.visible}, "title": p.title, "category": p.category,
            "description": p.description, "product_type": p.product_type, "umbrella": p.umbrella, "colors": list(p.colors or []), "sku": p.sku, "price": p.price,
            "compare_at_price": p.compare_at_price, "currency": p.currency, "url": p.url, "available": p.available, "visible": p.visible,
            "archived": p.moderation == "archived", "moderation": p.moderation, "publication_status": publication_module.PUBLIC.get(p.moderation, p.moderation),
            "validation_status": p.validation_status, "validation_issues": p.validation_issues, "title_ar": p.title_ar, "subcategory": p.subcategory,
            "attributes": p.attributes, "ai_supported_type": p.product_type is not None, "archived_at": p.archived_at, "source_id": p.source_id, "source_ref_id": p.source_ref_id,
            "sync_issue": p.sync_issue, "last_seen_at": p.last_seen_at, "created_at": p.created_at, "updated_at": p.updated_at,
            "embedding_status": embedding_state(p), "image_count": len(p.images), "issues": issues,
            "images": [{"id": i.id, "url": S.public_url(i.storage_key), "source_url": i.source_url, "sha256": i.sha256, "error": i.error,
                        "status": "failed" if i.error else "ready" if i.embedding is not None else "waiting"} for i in p.images],
            "variants": [{"id": v.id, "name": v.name, "sku": v.sku, "color": v.color, "size": v.size, "price": v.price} for v in p.variants]}


def dup_set(db: Session, rows: list[Product]) -> set[str]:
    ids = [p.id for p in rows]
    if not ids:
        return set()
    return set(db.scalars(select(Product.id).where(Product.id.in_(ids), or_(dup_title(), dup_image()))))


LOAD = (selectinload(Product.images), selectinload(Product.variants), selectinload(Product.brand))


def one(db: Session, product_id: str) -> Product:
    p = db.scalar(select(Product).where(Product.id == product_id).options(*LOAD))
    if p is None:
        raise ApiError(404, "No such product.")
    return p


# ---------------------------------------------------------------- list, detail, quality, export (fixed paths before /{id})

@router.get("/products")
def list_products(f: Filters = Depends(), sort: Literal["updated", "created", "title", "price", "brand"] = "updated", order: Literal["asc", "desc"] = "desc",
                  limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), _: User = OP, db: Session = Depends(get_db)):
    """Cross-brand search. `issues` on each row lists its data-quality problems; filter with `issue=`."""
    st = ordered(select(Product).join(Brand).where(*f.where()).options(*LOAD), sort, order)
    rows, total = page(db, st, limit, offset)
    d = dup_set(db, rows)
    return {"items": [product_out(p, d) for p in rows], "total": total}


@router.get("/products/quality")
def quality(brand_id: str | None = None, _: User = OP, db: Session = Depends(get_db)):
    """Counts of problems among non-archived products (optionally one brand)."""
    base = [Product.moderation != "archived"] + ([Product.brand_id == brand_id] if brand_id else [])
    n = lambda *c: db.scalar(select(func.count()).select_from(Product).where(*base, *c))
    return {"total": n(), "archived": db.scalar(select(func.count()).select_from(Product).where(Product.moderation == "archived", *([Product.brand_id == brand_id] if brand_id else []))),
            "no_image": n(issue_cond("no_image")), "unknown_type": n(issue_cond("unknown_type")), "no_price": n(issue_cond("no_price")),
            "broken_link": n(issue_cond("broken_link")), "duplicate_title": n(dup_title()), "duplicate_image": n(dup_image()), "duplicate": n(issue_cond("duplicate")),
            "not_embedded": n(~_embedded()), "hidden": n(Product.visible.is_(False))}


@router.get("/products/export")
def export(f: Filters = Depends(), format: Literal["csv", "json"] = "csv", sort: Literal["updated", "created", "title", "price", "brand"] = "title",
           order: Literal["asc", "desc"] = "asc", _: User = OP, db: Session = Depends(get_db)):
    """Same filters as the list; up to 50,000 rows. CSV cells are protected against spreadsheet formulas."""
    rows = db.scalars(ordered(select(Product).join(Brand).where(*f.where()).options(*LOAD), sort, order).limit(EXPORT_MAX)).unique().all()
    d = dup_set(db, rows)
    items = [product_out(p, d) for p in rows]
    if format == "json":
        return Response(json.dumps({"items": items, "total": len(items)}, default=str, ensure_ascii=False), media_type="application/json",
                        headers={"Content-Disposition": 'attachment; filename="sceneseen-products.json"'})
    cols = ["id", "brand", "title", "category", "product_type", "umbrella", "colors", "sku", "price", "compare_at_price", "currency", "url", "available", "visible", "archived",
            "embedding_status", "image_count", "issues", "source_id", "updated_at"]
    b = io.StringIO()
    w = csv.writer(b)
    w.writerow(cols)
    for i in items:
        w.writerow([csv_safe(i["brand"]["name"] if c == "brand" else ",".join(i[c]) if c in ("colors", "issues") else i[c]) for c in cols])
    return Response("﻿" + b.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="sceneseen-products.csv"'})


class ReclassifyIn(Strict):
    brand_id: str | None = None
    apply: bool = False                                    # false: report only
    include_archived: bool = False


@router.post("/products/reclassify")
def reclassify_products(body: ReclassifyIn, me: User = OP, db: Session = Depends(get_db)):
    """Re-run catalogue.describe on all products. Dry run by default; with apply=true changes types/colours, re-embeds changed products
    (queues embed_brand per brand) and reopens approved placements whose product type changed."""
    r = reclassify.plan(db, body.brand_id, body.include_archived, body.apply, me)
    if body.apply:
        audit(db, me, "catalogue.reclassified", "catalogue", body.brand_id, scanned=r["scanned"], changed=r["changed"], type_changes=r["type_changes"], by="operator")
        db.commit()
    return r


@router.get("/products/{product_id}")
def get_product(product_id: str, _: User = OP, db: Session = Depends(get_db)):
    p = one(db, product_id)
    return product_out(p, dup_set(db, [p]))


# ---------------------------------------------------------------- edit, archive, bulk

class ProductPatch(Strict):
    title: str | None = Field(None, min_length=1, max_length=300)
    category: str | None = Field(None, max_length=120)
    description: str | None = Field(None, max_length=4000)
    url: str | None = Field(None, max_length=2000)
    price: float | None = Field(None, ge=0, lt=1e9)
    compare_at_price: float | None = Field(None, ge=0, lt=1e9)
    currency: str | None = Field(None, pattern="^[A-Z]{3}$")
    sku: str | None = Field(None, max_length=120)
    colors: list[str] | None = Field(None, max_length=8)
    available: bool | None = None
    visible: bool | None = None
    product_type: str | None = Field(None, max_length=60, description="override the classifier; null leaves it to the classifier")


def _types() -> dict:
    from sceneseen.commercial.product_taxonomy import load_taxonomy
    return load_taxonomy().types


def set_type(p: Product, t: str) -> bool:
    types = _types()
    if t not in types:
        raise ApiError(422, "Unknown product type.")
    changed = p.product_type != t
    p.product_type, p.umbrella = t, types[t]["umbrella"]
    if changed:
        for i in p.images:
            i.embedding = None
    return changed


@router.patch("/products/{product_id}")
def edit_product(product_id: str, body: ProductPatch, me: User = OP, db: Session = Depends(get_db)):
    p = one(db, product_id)
    d = body.model_dump(exclude_unset=True)
    before = catalogue.identity(p)
    if "url" in d and (d["url"] is None or not safe_link(d["url"])):
        raise ApiError(422, "The shop link must be a full http(s) address.")
    if d.get("title", "x") is None or d.get("currency", "x") is None:
        raise ApiError(422, "title and currency cannot be null.")
    explicit = d.pop("product_type", None)
    colors = d.pop("colors", None)
    for k, v in d.items():
        if v is None and k in ("available", "visible"):
            continue
        setattr(p, k, v if v is not None or k in ("price", "compare_at_price", "sku") else "")
    retype = any(k in d for k in ("title", "category")) or colors is not None
    if colors is not None:
        p.colors = [c.lower() for c in colors]
    type_changed = False
    if explicit is not None:
        type_changed = set_type(p, explicit)
    elif retype:
        info = catalogue.describe(p.title, p.category or "", list(colors if colors is not None else p.colors or []))
        if info.product_type != p.product_type:
            type_changed = True
            for i in p.images:
                i.embedding = None
        p.product_type, p.umbrella, p.colors = info.product_type, info.umbrella, list(info.colors)
    if before != catalogue.identity(p):
        catalogue.recheck(db, p, before, me)
    if type_changed:
        jobs.enqueue(db, "embed_brand", brand_id=p.brand_id, user=me)
    publication_module.bump(db)
    audit(db, me, "product.edited", "product", p.id, by="admin", fields=list(body.model_dump(exclude_unset=True)))
    db.commit()
    return product_out(one(db, p.id))


def archive_it(p: Product) -> bool:
    if p.moderation == "archived":
        return False
    p.moderation_before, p.moderation, p.archived_at = p.moderation, "archived", utcnow()
    return True


def unarchive_it(p: Product) -> bool:
    if p.moderation != "archived":
        return False
    p.moderation, p.moderation_before, p.archived_at = (p.moderation_before if p.moderation_before in ("pending", "approved", "rejected") else "approved"), None, None
    return True


@router.post("/products/{product_id}/archive")
def archive(product_id: str, me: User = OP, db: Session = Depends(get_db)):
    """Hides the product from every viewer surface and from matching. Reversible. Placements keep their history."""
    p = one(db, product_id)
    archive_it(p)
    publication_module.bump(db)
    audit(db, me, "product.archived", "product", p.id, by="operator")
    db.commit()
    return product_out(p)


@router.post("/products/{product_id}/unarchive")
def unarchive(product_id: str, me: User = OP, db: Session = Depends(get_db)):
    p = one(db, product_id)
    unarchive_it(p)
    publication_module.bump(db)
    audit(db, me, "product.unarchived", "product", p.id, by="operator")
    db.commit()
    return product_out(p)


class PublicationIn(Strict):
    action: Literal["publish", "unpublish", "remove", "restore", "reject"]
    note: str = Field("", max_length=2000)


def apply_publication(p: Product, action: str) -> tuple[bool, str]:
    """(changed, reason). publish needs a valid http(s) link, a title and at least one stored image; removed products come back only through restore."""
    st = p.moderation
    if action == "publish":
        if st == "approved":
            return False, "already published"
        if st in ("removed", "archived"):
            return False, f"{st}: restore or unarchive it first"
        p.validation_status, p.validation_issues = publication_module.validate(title=p.title, url=p.url, product_type=p.product_type, price=p.price,
                                                                              images=publication_module.stored_images(p), sku_conflict="duplicate_sku" in (p.validation_issues or []))
        bad = publication_module.blocking(p.validation_issues)
        if bad:
            return False, "blocked: " + ", ".join(bad)
        p.moderation = "approved"
    elif action == "unpublish":
        if st != "approved":
            return False, "not published"
        p.moderation = "unpublished"
    elif action == "remove":
        if st == "removed":
            return False, "already removed"
        p.moderation_before, p.moderation = st, "removed"
    elif action == "restore":
        if st != "removed":
            return False, "not removed"
        p.moderation, p.moderation_before = "unpublished", None
    elif action == "reject":
        if st != "pending":
            return False, "not waiting for review"
        p.moderation = "rejected"
    return True, ""


@router.post("/products/{product_id}/publication")
def set_publication(product_id: str, body: PublicationIn, me: User = OP, db: Session = Depends(get_db)):
    """publish | unpublish | remove (emergency: gone from every public surface at once) | restore | reject. Notes are required except for publish and restore."""
    if body.action in ("unpublish", "remove", "reject") and len(body.note.strip()) < 3:
        raise ApiError(422, "Write a note: it is kept in the audit log.")
    p = one(db, product_id)
    before = p.moderation
    ok, why = apply_publication(p, body.action)
    if not ok:
        raise ApiError(409, f"Cannot {body.action} this product ({why}).", "not_publishable", issues=publication_module.blocking(p.validation_issues))
    publication_module.bump(db)
    audit(db, me, f"product.{body.action}", "product", p.id, before=before, after=p.moderation, note=body.note, by="admin")
    db.commit()
    return product_out(p)


class BulkIn(Strict):
    ids: list[str] = Field(min_length=1, max_length=500)
    action: Literal["hide", "unhide", "archive", "unarchive", "reembed", "set_type", "publish", "unpublish"]
    product_type: str | None = Field(None, max_length=60)


@router.post("/products/bulk")
def bulk(body: BulkIn, me: User = OP, db: Session = Depends(get_db)):
    """Apply one action to up to 500 products by id. Returns how many changed and which embedding jobs were queued."""
    try:
        ids = [str(uuid.UUID(i)) for i in dict.fromkeys(body.ids)]
    except ValueError as e:
        raise ApiError(422, "ids must be product ids.") from e
    if body.action == "set_type" and (not body.product_type or body.product_type not in _types()):
        raise ApiError(422, "set_type needs a valid product_type.")
    rows = db.scalars(select(Product).where(Product.id.in_(ids)).options(*LOAD)).unique().all()
    changed, brands, skipped = 0, set(), []
    for p in rows:
        before = catalogue.identity(p)
        if body.action == "hide":
            ok, p.visible = p.visible, False
        elif body.action == "unhide":
            ok, p.visible = not p.visible, True
        elif body.action == "archive":
            ok = archive_it(p)
        elif body.action == "unarchive":
            ok = unarchive_it(p)
        elif body.action in ("publish", "unpublish"):
            ok, why = apply_publication(p, body.action)
            if not ok:
                skipped.append({"id": p.id, "reason": why})
        elif body.action == "reembed":
            ok = bool(p.images)
            for i in p.images:
                i.embedding = None
            brands.add(p.brand_id) if ok else None
        else:
            ok = set_type(p, body.product_type)
            if ok:
                brands.add(p.brand_id)
                catalogue.recheck(db, p, before, me)
        changed += bool(ok)
        if body.action == "reembed" and ok:
            brands.add(p.brand_id)
    queued = [jobs.enqueue(db, "embed_brand", brand_id=b, user=me).id for b in sorted(brands)]
    publication_module.bump(db)
    audit(db, me, "product.bulk", "product", None, operation=body.action, requested=len(ids), changed=changed, by="operator")
    db.commit()
    return {"requested": len(ids), "found": len(rows), "changed": changed, "not_found": len(ids) - len(rows), "skipped": skipped, "embed_jobs": queued}
