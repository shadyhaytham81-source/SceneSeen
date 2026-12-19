"""Brand workspace. Every route goes through Access.brand(): members of that brand's organisation, or administrators."""
from __future__ import annotations

import csv
import io
import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from fastapi.responses import PlainTextResponse, Response
from pydantic import Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import serializers as S
from ..auth import Access, access
from ..db.models import (Brand, CatalogueImport, Episode, Job, ObjectInstance, Organization, Placement, Product, ProductImage,
                         ObjectOccurrence, Season, Shot, Show, utcnow)
from ..db.session import get_db
from ..errors import ApiError
from ..services import analytics, brandlife, catalogue, importer, imaging, instances, jobs, publication, publishing
from ..services.common import audit, limiter, page, unique_slug
from ..services.safe_fetch import safe_link
from ..settings import get_settings
from .auth import Strict
from .studio import csv_safe, job_dict

router = APIRouter(prefix="/brand", tags=["brand"])


class BrandIn(Strict):
    org_id: str
    name: str = Field(min_length=1, max_length=160)
    description: str = Field("", max_length=4000)
    website: str | None = Field(None, max_length=500)
    price_tier: Literal["budget", "mid", "premium"] | None = None


class BrandPatch(Strict):
    name: str | None = Field(None, min_length=1, max_length=160)
    description: str | None = Field(None, max_length=4000)
    website: str | None = Field(None, max_length=500)
    price_tier: Literal["budget", "mid", "premium"] | None = None
    visible: bool | None = None


def _link(url: str | None) -> str | None:
    if url and not safe_link(url):
        raise ApiError(422, "Give a full http(s) address.")
    return url or None


@router.get("")
def mine(ac: Access = Depends(access), db: Session = Depends(get_db)):
    st = select(Brand).order_by(Brand.name)
    if not ac.admin:
        st = st.where(Brand.org_id.in_(ac.org_ids("brand")))
    return {"items": [S.brand(b) | {"visible": b.visible, "org_id": b.org_id} for b in db.scalars(st)]}


@router.post("", status_code=201)
def create(body: BrandIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    o = db.get(Organization, body.org_id)
    if o is None or o.kind != "brand" or not ac.member(o.id, "owner", "member"):
        raise ApiError(404, "No such organisation.")
    brandlife.refuse_duplicate(db, body.name, body.website)
    b = Brand(**(body.model_dump() | {"website": _link(body.website)}), slug=unique_slug(db, Brand, body.name))
    brandlife.set_keys(b)
    db.add(b)
    db.flush()
    audit(db, ac.user, "brand.created", "brand", b.id, o.id)
    db.commit()
    return S.brand(b)


@router.get("/template.csv", response_class=PlainTextResponse)
def template():
    return ",".join(catalogue.TEMPLATE_COLUMNS) + "\nWhite linen shirt,shirt,1200,EGP,https://example.com/shirt,https://example.com/shirt.jpg,white,SH-1,Short description\n"


@router.get("/example.csv", response_class=PlainTextResponse)
def example_csv():
    """Filled-in example with every supported column."""
    return importer.template_csv()


@router.get("/template.xlsx")
def template_xlsx():
    return Response(importer.template_xlsx(), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="sceneseen-products.xlsx"'})


@router.get("/{brand_id}")
def get(brand_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id)
    total = db.scalar(select(func.count()).where(Product.brand_id == b.id))
    ready = db.scalar(select(func.count(func.distinct(Product.id))).join(ProductImage).where(Product.brand_id == b.id, ProductImage.embedding.is_not(None)))
    img = db.execute(select(func.count(), func.count(ProductImage.embedding), func.count(ProductImage.error)).join(Product).where(Product.brand_id == b.id)).one()
    job = db.scalar(select(Job).where(Job.brand_id == b.id).order_by(desc(Job.created_at)).limit(1))
    return S.brand(b) | {"visible": b.visible, "org_id": b.org_id, "catalogue": {"products": total, "searchable_products": ready, "images": img[0], "images_ready": img[1],
                                                                              "images_failed": img[2]}, "job": job_dict(job)}


@router.patch("/{brand_id}")
def edit(brand_id: str, body: BrandPatch, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    d = body.model_dump(exclude_unset=True)
    if "website" in d:
        d["website"] = _link(d["website"])
    if "name" in d or "website" in d:
        brandlife.refuse_changed_duplicate(db, b, d.get("name") or b.name, d["website"] if "website" in d else b.website)
    for k, v in d.items():
        if v is not None or k in ("website", "price_tier"):
            setattr(b, k, v)
    brandlife.set_keys(b)
    if "visible" in d:
        publication.bump(db)
    audit(db, ac.user, "brand.edited", "brand", b.id, b.org_id, fields=list(d))
    db.commit()
    return get(brand_id, ac, db)


@router.put("/{brand_id}/logo")
def logo(brand_id: str, image: UploadFile = File(...), ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    b.logo_key, _ = imaging.store_public(imaging.decode(image.file.read(9 * 1024 * 1024)), "logo", 512)
    db.commit()
    return S.brand(b)


# ---------------------------------------------------------------- products

class VariantIn(Strict):
    name: str = Field("", max_length=200)
    sku: str | None = Field(None, max_length=120)
    color: str | None = Field(None, max_length=60)
    size: str | None = Field(None, max_length=60)
    price: float | None = Field(None, ge=0, lt=1e9)


class ProductIn(Strict):
    title: str = Field(min_length=1, max_length=300)
    title_ar: str | None = Field(None, max_length=300)
    subcategory: str | None = Field(None, max_length=120)
    attributes: dict[str, str] = Field(default_factory=dict, max_length=30)
    category: str = Field("", max_length=120)
    description: str = Field("", max_length=4000)
    url: str = Field(max_length=2000)
    price: float | None = Field(None, ge=0, lt=1e9)
    compare_at_price: float | None = Field(None, ge=0, lt=1e9)
    currency: str = Field("EGP", pattern="^[A-Z]{3}$")
    sku: str | None = Field(None, max_length=120)
    colors: list[str] = Field(default_factory=list, max_length=8)
    available: bool = True
    visible: bool = True
    variants: list[VariantIn] = Field(default_factory=list, max_length=200)


def own_product(db: Session, b: Brand, product_id: str) -> Product:
    p = db.scalar(select(Product).where(Product.id == product_id, Product.brand_id == b.id).options(
        selectinload(Product.images), selectinload(Product.variants), selectinload(Product.brand)))
    if p is None:
        raise ApiError(404, "No such product.")
    return p


def out(p: Product) -> dict:
    return S.product(p, True) | {"url": p.url, "visible": p.visible, "moderation": p.moderation, "publication_status": publication.PUBLIC.get(p.moderation, p.moderation),
                                 "validation_status": p.validation_status, "validation_issues": p.validation_issues, "title_ar": p.title_ar, "subcategory": p.subcategory,
                                 "attributes": p.attributes, "ai_supported_type": p.product_type is not None, "source_id": p.source_id, "updated_at": p.updated_at,
                                 "image_status": [{"id": i.id, "url": S.public_url(i.storage_key), "source_url": i.source_url,
                                                   "status": "failed" if i.error else "ready" if i.embedding is not None else "waiting", "error": i.error} for i in p.images]}


def apply(p: Product, body: ProductIn) -> None:
    d = body.model_dump(exclude={"variants", "colors"})
    if not safe_link(d["url"]):
        raise ApiError(422, "The shop link must be a full http(s) address.")
    for k, v in d.items():
        setattr(p, k, v)
    info = catalogue.describe(body.title, body.category, body.colors)
    if p.product_type != info.product_type:
        for i in p.images:                  # the garment crop depends on the type: embed again
            i.embedding = None
    p.product_type, p.umbrella, p.colors = info.product_type, info.umbrella, list(info.colors)
    catalogue.set_variants(p, [v.model_dump() for v in body.variants])
    p.validation_status, p.validation_issues = publication.validate(title=p.title, url=p.url, product_type=p.product_type, price=p.price, images=publication.stored_images(p))


@router.get("/{brand_id}/products")
def products(brand_id: str, q: str = Query("", max_length=80), state: Literal["all", "visible", "hidden", "unknown_type", "no_image"] = "all",
             limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    st = select(Product).where(Product.brand_id == b.id)
    if q:
        st = st.where(or_(Product.title.icontains(q, autoescape=True), Product.sku.icontains(q, autoescape=True)))
    has = select(ProductImage.id).where(ProductImage.product_id == Product.id, ProductImage.embedding.is_not(None)).exists()
    cond = {"visible": Product.visible.is_(True), "hidden": Product.visible.is_(False), "unknown_type": Product.product_type.is_(None), "no_image": ~has}.get(state)
    if cond is not None:
        st = st.where(cond)
    rows, total = page(db, st.options(selectinload(Product.images), selectinload(Product.variants), selectinload(Product.brand)).order_by(desc(Product.updated_at), Product.id), limit, offset)
    return {"items": [out(p) for p in rows], "total": total}


@router.post("/{brand_id}/products", status_code=201)
def create_product(brand_id: str, body: ProductIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    p = Product(brand_id=b.id, source_id=f"manual-{uuid.uuid4().hex[:12]}")
    db.add(p)
    apply(p, body)
    p.moderation = publication.initial_status(b.publication_policy, p.validation_status)
    db.flush()
    publication.bump(db)
    audit(db, ac.user, "product.created", "product", p.id, b.org_id)
    db.commit()
    return out(own_product(db, b, p.id))


@router.get("/{brand_id}/products/{product_id}")
def get_product(brand_id: str, product_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    return out(own_product(db, ac.brand(brand_id, "catalogue"), product_id))


@router.put("/{brand_id}/products/{product_id}")
def edit_product(brand_id: str, product_id: str, body: ProductIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    p = own_product(db, b, product_id)
    before = catalogue.identity(p)
    apply(p, body)
    if before != catalogue.identity(p):
        catalogue.recheck(db, p, before, ac.user)
    if any(i.embedding is None for i in p.images):
        jobs.enqueue(db, "embed_brand", brand_id=b.id, user=ac.user)
    audit(db, ac.user, "product.edited", "product", p.id, b.org_id)
    publication.bump(db)
    db.commit()
    return out(own_product(db, b, p.id))


@router.delete("/{brand_id}/products/{product_id}", status_code=204)
def delete_product(brand_id: str, product_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """A product used in an identification cannot be deleted (history must stay readable): hide it instead."""
    b = ac.brand(brand_id, "catalogue")
    p = own_product(db, b, product_id)
    if db.scalar(select(Placement.id).where(Placement.product_id == p.id).limit(1)):
        raise ApiError(409, "This product is used in a placement. Hide it instead.")
    db.delete(p)
    publication.bump(db)
    audit(db, ac.user, "product.deleted", "product", product_id, b.org_id, title=p.title)
    db.commit()


@router.post("/{brand_id}/products/{product_id}/images", status_code=201)
def add_image(brand_id: str, product_id: str, image: UploadFile = File(...), ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    p = own_product(db, b, product_id)
    if len(p.images) >= 10:
        raise ApiError(409, "A product can have at most 10 images.")
    key, h = imaging.store_public(imaging.decode(image.file.read(9 * 1024 * 1024)), "product")
    p.images.append(ProductImage(storage_key=key, sha256=h, position=len(p.images)))
    publication.recheck_images(p)
    jobs.enqueue(db, "embed_brand", brand_id=b.id, user=ac.user)
    db.commit()
    db.expire_all()
    return out(own_product(db, b, product_id))


@router.delete("/{brand_id}/products/{product_id}/images/{image_id}")
def remove_image(brand_id: str, product_id: str, image_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    p = own_product(db, b, product_id)
    im = next((i for i in p.images if i.id == image_id), None)
    if im is None:
        raise ApiError(404, "No such image.")
    p.images.remove(im)
    publication.recheck_images(p)
    db.commit()
    return out(own_product(db, b, product_id))


# ---------------------------------------------------------------- imports

@router.post("/{brand_id}/imports", status_code=201, dependencies=[Depends(limiter("import", 20, 600))])
def import_csv(brand_id: str, file: UploadFile = File(...), format: Literal["shopify", "woocommerce", "template"] = Form(...), store_url: str = Form("", max_length=500),
               ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    mb = get_settings().max_csv_mb
    data = file.file.read(mb * 1024 * 1024 + 1)
    if len(data) > mb * 1024 * 1024:
        raise ApiError(413, f"The file is larger than {mb} MB.")
    imp = catalogue.run_import(db, b.id, format, data, file.filename or "", ac.user, store_url or b.website or "")
    j = jobs.enqueue(db, "embed_brand", brand_id=b.id, user=ac.user)
    audit(db, ac.user, "catalogue.imported", "brand", b.id, b.org_id, created=imp.created_count, updated=imp.updated_count, errors=len(imp.errors))
    db.commit()
    return import_dict(imp) | {"job": job_dict(j)}


class Mapping(Strict):
    preview_id: str = Field(max_length=64)
    mapping: dict[str, str] | None = Field(None, max_length=30)


def read_file(file: UploadFile) -> bytes:
    mb = get_settings().max_csv_mb
    data = file.file.read(mb * 1024 * 1024 + 1)
    if len(data) > mb * 1024 * 1024:
        raise ApiError(413, f"The file is larger than {mb} MB.")
    return data


@router.post("/{brand_id}/imports/preview", dependencies=[Depends(limiter("import", 30, 600))])
def import_preview(brand_id: str, file: UploadFile = File(...), mapping: str = Form("", max_length=4000), ac: Access = Depends(access), db: Session = Depends(get_db)):
    """CSV or XLSX. Writes nothing: returns the columns, the mapping used (send `mapping` as JSON {field: column} to change it), row errors and a sample."""
    b = ac.brand(brand_id, "catalogue")
    try:
        m = json.loads(mapping) if mapping else None
    except ValueError as e:
        raise ApiError(422, "mapping must be JSON like {\"title\": \"Name\"}") from e
    out = importer.preview(db, b.id, ac.user, read_file(file), file.filename or "", m)
    db.commit()
    return out


@router.post("/{brand_id}/imports/confirm", status_code=201, dependencies=[Depends(limiter("import", 20, 600))])
def import_confirm(brand_id: str, body: Mapping, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    imp, j = importer.confirm(db, b.id, ac.user, body.preview_id, body.mapping)
    audit(db, ac.user, "catalogue.imported", "brand", b.id, b.org_id, created=imp.created_count, updated=imp.updated_count, errors=len(imp.errors), via="mapped")
    db.commit()
    return import_dict(imp) | {"job": job_dict(j)}


@router.post("/{brand_id}/images/bulk", dependencies=[Depends(limiter("import", 30, 600))])
def images_bulk(brand_id: str, files: list[UploadFile] = File(...), ac: Access = Depends(access), db: Session = Depends(get_db)):
    """Several images, or a zip of images, named by SKU (SKU.jpg, SKU-2.jpg). Reports what matched and what did not."""
    b = ac.brand(brand_id, "catalogue")
    r = importer.bulk_images(db, b.id, [(f.filename or "", f.file.read(60 * 1024 * 1024)) for f in files[:300]])
    if r["added"]:
        jobs.enqueue(db, "embed_brand", brand_id=b.id, user=ac.user)
    audit(db, ac.user, "catalogue.images_bulk", "brand", b.id, b.org_id, added=r["added"], unmatched=len(r["unmatched"]))
    db.commit()
    return r


def import_dict(i: CatalogueImport) -> dict:
    return {"id": i.id, "format": i.format, "filename": i.filename, "status": i.status, "created": i.created_count, "updated": i.updated_count, "errors": i.errors,
            "created_at": i.created_at}


@router.get("/{brand_id}/imports")
def imports(brand_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    return {"items": [import_dict(i) for i in db.scalars(select(CatalogueImport).where(CatalogueImport.brand_id == b.id).order_by(desc(CatalogueImport.created_at)).limit(50))]}


@router.post("/{brand_id}/embed", status_code=202)
def embed(brand_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = ac.brand(brand_id, "catalogue")
    j = jobs.enqueue(db, "embed_brand", brand_id=b.id, user=ac.user)
    db.commit()
    return job_dict(j)


# ---------------------------------------------------------------- placements and reports

@router.get("/{brand_id}/placements")
def placements_(brand_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """Approved placements in published episodes only: unpublished work of a production stays private to it."""
    b = ac.brand(brand_id, "analytics")
    rows = db.execute(select(Placement, ObjectInstance, Episode, Season, Show).join(ObjectInstance, ObjectInstance.id == Placement.instance_id)
                      .join(Episode, Episode.id == ObjectInstance.episode_id).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
                      .where(Placement.brand_id == b.id, Placement.status.in_(("approved", "disputed")), publishing.live_filter())
                      .options(selectinload(Placement.product), selectinload(Placement.brand), selectinload(Placement.variant)).order_by(desc(Placement.reviewed_at))).all()
    shown = publishing.published_placement_ids(db, {e.id for _, _, e, _, _ in rows})
    rows = [r for r in rows if r[0].id in shown]
    return {"items": [{"id": p.id, "status": p.status, "object": i.label, "product": {"id": p.product.id, "title": p.product.title} if p.product else None,
                       "variant": p.variant.name if p.variant else None, "show": S.show(sh), "episode": S.episode_line(e, se.number),
                       "evidence_kind": p.evidence_kind, "verified_at": p.reviewed_at,
                       **_on_screen(db, i, e)} for p, i, e, se, sh in rows]}


def _on_screen(db: Session, i: ObjectInstance, e: Episode) -> dict:
    """Where in the episode the item is: merged time spans, the episode length, and the frame and crop of its longest appearance."""
    occ = sorted(db.scalars(select(ObjectOccurrence).where(ObjectOccurrence.instance_id == i.id)).all(), key=lambda o: o.start)
    spans = instances.screen_spans(occ)
    best = max(occ, key=lambda o: o.end - o.start, default=None)
    shot = db.get(Shot, best.shot_id) if best else None
    return {"observed_seconds": instances.screen_seconds(spans), "spans": spans, "duration": e.duration, "first_seen": spans[0][0] if spans else None,
            "frame_url": S.private(shot.thumb_key) if shot else None, "crop_url": S.private(best.crop_key) if best else None,
            "box": best.box if best else None}


def _range(start: date | None, end: date | None) -> tuple[datetime, datetime]:
    end = end or utcnow().date()
    start = start or end - timedelta(days=29)
    if start > end or (end - start).days > 730:
        raise ApiError(422, "Choose a period of at most two years.")
    z = timezone.utc
    return datetime.combine(start, time.min, z), datetime.combine(end + timedelta(days=1), time.min, z)


def audit_admin_read(db: Session, ac: Access, b: Brand, what: str) -> None:
    """An administrator reading a brand they do not belong to (e.g. an imported brand without owners) leaves a trace."""
    if ac.admin and b.org_id not in ac.memberships:
        audit(db, ac.user, "report.viewed", "brand", b.id, b.org_id, what=what, by="admin")
        db.commit()


@router.get("/{brand_id}/report")
def report(brand_id: str, start: date | None = None, end: date | None = None, episode_id: str | None = None, product_id: str | None = None, ac: Access = Depends(access), db: Session = Depends(get_db)):
    audit_admin_read(db, ac, ac.brand(brand_id, "analytics"), "report")
    return analytics.brand_report(db, ac.brand(brand_id, "analytics").id, *_range(start, end), episode_id, product_id)


@router.get("/{brand_id}/report.csv")
def report_csv(brand_id: str, start: date | None = None, end: date | None = None, episode_id: str | None = None, product_id: str | None = None, ac: Access = Depends(access), db: Session = Depends(get_db)):
    audit_admin_read(db, ac, ac.brand(brand_id, "analytics"), "report.csv")
    r = analytics.brand_report(db, ac.brand(brand_id, "analytics").id, *_range(start, end), episode_id, product_id)
    b = io.StringIO()
    w = csv.writer(b)
    w.writerow(["Period", r["start"][:10], "to (exclusive)", r["end"][:10]])
    w.writerow(["Product", *analytics.KINDS, "click_through_rate"])
    for p in r["products"]:
        w.writerow([csv_safe(p["title"]), *[p[k] for k in analytics.KINDS], "" if p["click_through_rate"] is None else p["click_through_rate"]])
    w.writerow([])
    w.writerow(["Observed screen time (upper bound)", "Show", "Season", "Episode", "Seconds", "Appearances"])
    for s in r["observed_screen_time"]:
        w.writerow([csv_safe(s["product"]), csv_safe(s["show"]), s["season"], s["episode"], s["seconds"], s["appearances"]])
    w.writerow([])
    w.writerow(["Unavailable metrics", *r["unavailable"]])
    return Response("﻿" + b.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="sceneseen-report.csv"'})
