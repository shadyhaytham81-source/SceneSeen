"""Brand Data Hub (operators): brands, their data sources, and ingestion runs with live counts.

A source says WHERE a brand's products come from; a run is one durable `ingest_source` job that fetches, upserts incrementally,
downloads images and queues embedding. Network access follows services/ingest.py (SSRF-safe, >= 1 s per host, robots.txt, clear User-Agent)."""
from __future__ import annotations

import json
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from pydantic import Field
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from .. import serializers as S
from ..auth import require_admin
from ..db.models import Brand, BrandSource, IngestionRun, Job, Organization, Placement, Product, ProductImage, User
from ..db.session import get_db
from ..errors import ApiError
from ..services import analytics, brandlife, importer, imaging, ingest, jobs, ops, publication
from ..services.common import audit, limiter, page, unique_slug
from ..services.safe_fetch import safe_link
from ..settings import get_settings
from .auth import Strict
from .ops_queue import job_out

router = APIRouter(prefix="/ops", tags=["ops: brand data hub"])
OP = Depends(require_admin)


def _link(url: str | None) -> str | None:
    if url and not safe_link(url):
        raise ApiError(422, "Give a full http(s) address.")
    return url.strip() if url else None


# ---------------------------------------------------------------- brands

class BrandIn(Strict):
    org_id: str | None = None                              # default: the built-in "SceneSeen Catalogue" organisation
    name: str = Field(min_length=1, max_length=160)
    description: str = Field("", max_length=4000)
    website: str | None = Field(None, max_length=500)
    price_tier: Literal["budget", "mid", "premium"] | None = None
    visible: bool = True


class BrandPatch(Strict):
    name: str | None = Field(None, min_length=1, max_length=160)
    description: str | None = Field(None, max_length=4000)
    website: str | None = Field(None, max_length=500)
    price_tier: Literal["budget", "mid", "premium"] | None = None
    visible: bool | None = None
    publication_policy: Literal["manual", "auto"] | None = None


def brand_out(db: Session, b: Brand) -> dict:
    prods = db.scalar(select(func.count()).select_from(Product).where(Product.brand_id == b.id, Product.moderation != "archived"))
    src = db.execute(select(func.count(), func.max(BrandSource.last_sync_at)).where(BrandSource.brand_id == b.id)).one()
    return S.brand(b) | {"visible": b.visible, "org_id": b.org_id, "imported": brandlife.is_imported(db, b), "publication_policy": b.publication_policy, "products": prods, "sources": src[0], "last_sync_at": src[1], "created_at": b.created_at}


def get_brand(db: Session, brand_id: str) -> Brand:
    b = db.get(Brand, brand_id)
    if b is None:
        raise ApiError(404, "No such brand.")
    return b


@router.get("/brands")
def list_brands(q: str = Query("", max_length=80), visible: bool | None = None, limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0),
                _: User = OP, db: Session = Depends(get_db)):
    st = select(Brand).order_by(Brand.name, Brand.id)
    if q:
        st = st.where(Brand.name.icontains(q, autoescape=True))
    if visible is not None:
        st = st.where(Brand.visible.is_(visible))
    rows, total = page(db, st, limit, offset)
    return {"items": [brand_out(db, b) for b in rows], "total": total}


@router.post("/brands", status_code=201)
def create_brand(body: BrandIn, me: User = OP, db: Session = Depends(get_db)):
    o = db.get(Organization, body.org_id) if body.org_id else ops.catalogue_org(db)
    if o is None or o.kind != "brand":
        raise ApiError(404, "No such brand organisation.")
    d = body.model_dump(exclude={"org_id"}) | {"website": _link(body.website)}
    brandlife.refuse_duplicate(db, body.name, body.website, admin=True)
    b = Brand(**d, org_id=o.id, slug=unique_slug(db, Brand, body.name))
    brandlife.set_keys(b)
    db.add(b)
    db.flush()
    audit(db, me, "brand.created", "brand", b.id, o.id, by="operator")
    db.commit()
    return brand_out(db, b)


@router.get("/brands/{brand_id}")
def brand_detail(brand_id: str, _: User = OP, db: Session = Depends(get_db)):
    b = get_brand(db, brand_id)
    imgs = db.execute(select(func.count(), func.count(ProductImage.embedding), func.count(ProductImage.error)).join(Product).where(Product.brand_id == b.id)).one()
    return brand_out(db, b) | {"images": {"total": imgs[0], "embedded": imgs[1], "failed": imgs[2]},
                               "sources_list": [source_out(s) for s in db.scalars(select(BrandSource).where(BrandSource.brand_id == b.id).order_by(BrandSource.created_at))]}


@router.patch("/brands/{brand_id}")
def edit_brand(brand_id: str, body: BrandPatch, me: User = OP, db: Session = Depends(get_db)):
    b = get_brand(db, brand_id)
    d = body.model_dump(exclude_unset=True)
    if "website" in d:
        d["website"] = _link(d["website"])
    if "name" in d or "website" in d:
        brandlife.refuse_changed_duplicate(db, b, d.get("name") or b.name, d["website"] if "website" in d else b.website, admin=True)
    for k, v in d.items():
        if v is not None or k in ("website", "price_tier"):
            setattr(b, k, v)
    brandlife.set_keys(b)
    if "visible" in d:
        publication.bump(db)
    audit(db, me, "brand.edited", "brand", b.id, b.org_id, by="admin", fields=list(d))
    db.commit()
    return brand_out(db, b)


@router.put("/brands/{brand_id}/logo")
def logo(brand_id: str, image: UploadFile = File(...), me: User = OP, db: Session = Depends(get_db)):
    b = get_brand(db, brand_id)
    b.logo_key, _ = imaging.store_public(imaging.decode(image.file.read(9 * 1024 * 1024)), "logo", 512)
    audit(db, me, "brand.logo", "brand", b.id, b.org_id, by="operator")
    db.commit()
    return brand_out(db, b)


# Control uses the very same importer and image matcher as Business (services/importer.py), for any brand.

@router.post("/brands/{brand_id}/imports/preview")
def import_preview(brand_id: str, file: UploadFile = File(...), mapping: str = Form("", max_length=4000), me: User = OP, db: Session = Depends(get_db)):
    from .brands import read_file
    b = get_brand(db, brand_id)
    try:
        m = json.loads(mapping) if mapping else None
    except ValueError as e:
        raise ApiError(422, "mapping must be JSON") from e
    out = importer.preview(db, b.id, me, read_file(file), file.filename or "", m)
    db.commit()
    return out


class ConfirmIn(Strict):
    preview_id: str = Field(max_length=64)
    mapping: dict[str, str] | None = Field(None, max_length=30)


@router.post("/brands/{brand_id}/imports/confirm", status_code=201)
def import_confirm(brand_id: str, body: ConfirmIn, me: User = OP, db: Session = Depends(get_db)):
    from .brands import import_dict
    b = get_brand(db, brand_id)
    imp, j = importer.confirm(db, b.id, me, body.preview_id, body.mapping)
    audit(db, me, "catalogue.imported", "brand", b.id, b.org_id, created=imp.created_count, updated=imp.updated_count, errors=len(imp.errors), via="mapped", by="admin")
    db.commit()
    return import_dict(imp) | {"job": job_out(j)}


@router.post("/brands/{brand_id}/images/bulk")
def images_bulk(brand_id: str, files: list[UploadFile] = File(...), me: User = OP, db: Session = Depends(get_db)):
    b = get_brand(db, brand_id)
    r = importer.bulk_images(db, b.id, [(f.filename or "", f.file.read(60 * 1024 * 1024)) for f in files[:300]])
    if r["added"]:
        jobs.enqueue(db, "embed_brand", brand_id=b.id, user=me)
    audit(db, me, "catalogue.images_bulk", "brand", b.id, b.org_id, added=r["added"], by="admin")
    db.commit()
    return r


@router.get("/brands/{brand_id}/report")
def brand_report(brand_id: str, start: date | None = None, end: date | None = None, episode_id: str | None = None, product_id: str | None = None,
                 me: User = OP, db: Session = Depends(get_db)):
    """Read-only engagement report of ANY brand (also imported brands nobody owns). Same body as GET /brand/{id}/report; every read is audited."""
    from .brands import _range
    b = get_brand(db, brand_id)
    audit(db, me, "report.viewed", "brand", b.id, b.org_id, what="ops report", by="admin")
    out = analytics.brand_report(db, b.id, *_range(start, end), episode_id, product_id)
    db.commit()
    return out


@router.delete("/brands/{brand_id}", status_code=204)
def delete_brand(brand_id: str, me: User = OP, db: Session = Depends(get_db)):
    """Removes the brand with its products and sources. Refused while any product is used in an identification: hide it instead."""
    b = get_brand(db, brand_id)
    if db.scalar(select(Placement.id).where((Placement.brand_id == b.id) | Placement.product_id.in_(select(Product.id).where(Product.brand_id == b.id))).limit(1)):
        raise ApiError(409, "This brand is used in an identification. Hide it instead (visible=false).")
    name = b.name
    db.delete(b)
    audit(db, me, "brand.deleted", "brand", brand_id, b.org_id, name=name, by="operator")
    db.commit()


# ---------------------------------------------------------------- sources

class SourceSettings(Strict):
    delay_seconds: float | None = Field(None, ge=1, le=120)        # seconds between requests to one host (never below INGEST_MIN_DELAY)
    interval_hours: float | None = Field(None, ge=1, le=720)       # authorised periodic sync: the worker starts a run when this many hours passed (needs enabled=true)
    max_pages: int | None = Field(None, ge=1, le=500)
    max_products: int | None = Field(None, ge=1, le=20000)
    max_images: int | None = Field(None, ge=1, le=10)
    download_images: bool | None = None
    images_if_robots_unreadable: bool | None = None                # explicit operator choice; a Disallow is always honoured
    format: Literal["template", "shopify", "woocommerce"] | None = None     # csv uploads
    currency: str | None = Field(None, pattern="^[A-Za-z]{3}$")
    mapping: dict[str, str] | None = Field(None, max_length=20)    # feed: {our field: key in the feed}


class SourceIn(Strict):
    kind: str = Field(max_length=60)
    url: str | None = Field(None, max_length=1000)
    settings: SourceSettings = Field(default_factory=SourceSettings)
    enabled: bool = True


class SourcePatch(Strict):
    url: str | None = Field(None, max_length=1000)
    settings: SourceSettings | None = None
    enabled: bool | None = None


def check_kind(kind: str) -> str:
    from scraper.adapters import named
    if kind in ingest.KINDS:
        return kind
    if kind.startswith("scraper:") and kind.split(":", 1)[1] in named():
        return kind
    raise ApiError(422, "Unknown source kind. See GET /ops/adapters.")


def source_out(s: BrandSource, run: IngestionRun | None = None) -> dict:
    return {"id": s.id, "brand_id": s.brand_id, "kind": s.kind, "url": s.url, "settings": s.settings or {}, "enabled": s.enabled, "last_sync_at": s.last_sync_at,
            "last_status": s.last_status, "created_at": s.created_at, "last_run": run_out(run) if run else None}


def get_source(db: Session, source_id: str) -> BrandSource:
    s = db.get(BrandSource, source_id)
    if s is None:
        raise ApiError(404, "No such source.")
    return s


@router.get("/adapters")
def list_adapters(_: User = OP):
    """The source kinds you can create, with the settings each understands."""
    return {"items": ingest.adapters(), "defaults": ingest.DEFAULTS, "min_delay_seconds": ingest.MIN_DELAY, "user_agent": ingest.user_agent()}


@router.get("/sources")
def list_sources(brand_id: str | None = None, kind: str | None = None, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0), _: User = OP,
                 db: Session = Depends(get_db)):
    st = select(BrandSource).order_by(BrandSource.created_at, BrandSource.id)
    if brand_id:
        st = st.where(BrandSource.brand_id == brand_id)
    if kind:
        st = st.where(BrandSource.kind == kind)
    rows, total = page(db, st, limit, offset)
    last = {r.source_id: r for r in db.scalars(select(IngestionRun).where(IngestionRun.source_id.in_([s.id for s in rows])).order_by(IngestionRun.created_at))}
    return {"items": [source_out(s, last.get(s.id)) for s in rows], "total": total}


@router.post("/brands/{brand_id}/sources", status_code=201)
def create_source(brand_id: str, body: SourceIn, me: User = OP, db: Session = Depends(get_db)):
    b = get_brand(db, brand_id)
    kind = check_kind(body.kind)
    url = _link(body.url)
    if kind in ("shopify", "woocommerce", "feed") and not url:
        raise ApiError(422, "This source kind needs a url.")
    s = BrandSource(brand_id=b.id, kind=kind, url=url, settings=body.settings.model_dump(exclude_none=True), enabled=body.enabled, created_by=me.id)
    db.add(s)
    db.flush()
    audit(db, me, "source.created", "brand", b.id, b.org_id, kind=kind, by="operator")
    db.commit()
    return source_out(s)


@router.get("/sources/{source_id}")
def source_detail(source_id: str, _: User = OP, db: Session = Depends(get_db)):
    s = get_source(db, source_id)
    return source_out(s, db.scalar(select(IngestionRun).where(IngestionRun.source_id == s.id).order_by(desc(IngestionRun.created_at)).limit(1)))


@router.patch("/sources/{source_id}")
def edit_source(source_id: str, body: SourcePatch, me: User = OP, db: Session = Depends(get_db)):
    s = get_source(db, source_id)
    d = body.model_dump(exclude_unset=True)
    if "url" in d:
        s.url = _link(d["url"])
        if s.kind in ("shopify", "woocommerce", "feed") and not s.url:
            raise ApiError(422, "This source kind needs a url.")
    if body.settings is not None:
        s.settings = (s.settings or {}) | body.settings.model_dump(exclude_none=True)
    if body.enabled is not None:
        s.enabled = body.enabled
    audit(db, me, "source.edited", "brand", s.brand_id, kind=s.kind, by="operator")
    db.commit()
    return source_out(s)


@router.delete("/sources/{source_id}", status_code=204)
def delete_source(source_id: str, me: User = OP, db: Session = Depends(get_db)):
    """Products already imported stay; they just lose their source link. Refused while a run is active."""
    s = get_source(db, source_id)
    if db.scalar(select(IngestionRun.id).where(IngestionRun.source_id == s.id, IngestionRun.status.in_(("queued", "running"))).limit(1)):
        raise ApiError(409, "A run is active. Cancel it first.")
    db.delete(s)
    audit(db, me, "source.deleted", "brand", s.brand_id, by="operator")
    db.commit()


@router.post("/sources/{source_id}/sync", status_code=202, dependencies=[Depends(limiter("sync", 60, 600))])
def sync(source_id: str, me: User = OP, db: Session = Depends(get_db)):
    """Queue a run (shopify, woocommerce, feed, scraper:*). Poll GET /ops/runs/{id} for live counts. Asking again while one waits returns the waiting run."""
    s = get_source(db, source_id)
    run, job = ingest.start_run(db, s, me, "manual")
    audit(db, me, "source.sync", "brand", s.brand_id, kind=s.kind, run=run.id, by="operator")
    db.commit()
    return run_out(run) | {"job": job_out(job)}


@router.post("/sources/{source_id}/upload", status_code=202, dependencies=[Depends(limiter("sync", 60, 600))])
def upload(source_id: str, file: UploadFile = File(...), me: User = OP, db: Session = Depends(get_db)):
    """CSV (kind csv) or JSON / JSON-lines (kind json) file; runs like a sync. Size limit: MAX_CSV_MB."""
    s = get_source(db, source_id)
    if s.kind not in ingest.UPLOAD_KINDS:
        raise ApiError(409, "Only csv and json sources take an upload.")
    mb = get_settings().max_csv_mb
    data = file.file.read(mb * 1024 * 1024 + 1)
    if len(data) > mb * 1024 * 1024:
        raise ApiError(413, f"The file is larger than {mb} MB.")
    if not data.strip():
        raise ApiError(422, "The file is empty.")
    import secrets
    from ..services.storage import storage
    key = storage().put(f"private/ingest/{secrets.token_hex(16)}.dat", data)
    run, job = ingest.start_run(db, s, me, "upload", key)
    audit(db, me, "source.upload", "brand", s.brand_id, kind=s.kind, run=run.id, bytes=len(data), by="operator")
    db.commit()
    return run_out(run) | {"job": job_out(job)}


# ---------------------------------------------------------------- runs

def run_out(r: IngestionRun, db: Session | None = None, full: bool = False) -> dict:
    d = {"id": r.id, "source_id": r.source_id, "brand_id": r.brand_id, "job_id": r.job_id, "status": r.status, "trigger": r.trigger, "created_at": r.created_at,
         "started_at": r.started_at, "finished_at": r.finished_at,
         "discovered": r.discovered, "created": r.created_count, "updated": r.updated_count, "unchanged": r.unchanged_count, "duplicates": r.duplicates,
         "failed": r.failed, "images_downloaded": r.images_downloaded, "images_failed": r.images_failed, "embed_job_id": r.embed_job_id,
         "error_count": len(r.errors or [])}
    if db is not None:
        d["embedded"] = db.scalar(select(func.count()).select_from(ProductImage).join(Product).where(Product.ingest_run_id == r.id, ProductImage.embedding.is_not(None)))
        d["embedding_pending"] = db.scalar(select(func.count()).select_from(ProductImage).join(Product).where(
            Product.ingest_run_id == r.id, ProductImage.embedding.is_(None), ProductImage.storage_key.is_not(None)))
        j = db.get(Job, r.job_id) if r.job_id else None
        d["stage"], d["progress"] = (j.stage, round(j.progress, 3)) if j else (None, None)
    if full:
        d |= {"errors": r.errors or [], "log": r.log or [], "robots": r.robots or {}}
    return d


@router.get("/runs")
def list_runs(brand_id: str | None = None, source_id: str | None = None, status: Literal["queued", "running", "done", "failed", "cancelled"] | None = None,
              limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0), _: User = OP, db: Session = Depends(get_db)):
    st = select(IngestionRun).order_by(desc(IngestionRun.created_at), IngestionRun.id)
    for col, v in ((IngestionRun.brand_id, brand_id), (IngestionRun.source_id, source_id), (IngestionRun.status, status)):
        if v:
            st = st.where(col == v)
    rows, total = page(db, st, limit, offset)
    return {"items": [run_out(r, db) for r in rows], "total": total}


@router.get("/runs/{run_id}")
def get_run(run_id: str, _: User = OP, db: Session = Depends(get_db)):
    """Live counts while it runs (`status`, `stage`, `progress`, counters), then the final report with errors, log and what robots.txt said."""
    r = db.get(IngestionRun, run_id)
    if r is None:
        raise ApiError(404, "No such run.")
    return run_out(r, db, full=True)


@router.post("/runs/{run_id}/cancel")
def cancel_run(run_id: str, me: User = OP, db: Session = Depends(get_db)):
    r = db.get(IngestionRun, run_id)
    if r is None:
        raise ApiError(404, "No such run.")
    if r.status not in ("queued", "running") or not r.job_id:
        raise ApiError(409, "This run has already finished.")
    jobs.cancel(db, db.get(Job, r.job_id))
    audit(db, me, "run.cancelled", "brand", r.brand_id, run=r.id, by="operator")
    db.commit()
    db.refresh(r)
    return run_out(r, db)
