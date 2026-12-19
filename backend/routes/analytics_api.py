"""Brand analytics, kept in two separate families, plus the platform view for administrators.

A. Verified screen exposure (Business): where the brand's verified products appear on screen: appearances, shows and episodes, observed screen time,
   scene distribution. Comes from approved placements only (human evidence). Never mixed with B.
B. Discovery performance (Business): what viewers did with SceneSeen's recommendations of the brand's products: recommendations generated, impressions,
   views, saves, clicks, click-through rate, Exact vs Similar, top products, category demand, source content, trend. Comes from events only.
Metrics that cannot be known are returned as `null` and listed under `unavailable`, never as 0."""
from __future__ import annotations

import csv
import io
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import Date, case, cast, distinct, func, select
from sqlalchemy.orm import Session

from ..auth import Access, access, require_admin
from ..db.models import AnalyticsEvent as E
from ..db.models import (Brand, CatalogueImport, Episode, IngestionRun, ObjectInstance, ObjectOccurrence, Organization, Placement, Product, ProductImage, Scene, Season,
                         Shot, Show, User, utcnow)
from ..db.session import get_db
from ..services import analytics, publication
from ..services.common import audit
from .brands import _range
from .studio import csv_safe

router = APIRouter(tags=["analytics"])

DEFINITIONS = {
    "recommendations_generated": "Times SceneSeen offered one of your products as a result (server-side). Not seen by anyone yet.",
    "impressions": "Times a result for your product was visible: at least 50% of it for at least 1 second (client-measured).",
    "product_views": "Times a product page was opened.", "saves": "Times a signed-in viewer saved the product (net of unsaves is `saves_net`).",
    "store_clicks": "Times a viewer pressed Shop and was sent to your site. A click is not a purchase.",
    "click_through_rate": "store_clicks divided by impressions; null when there were no impressions.",
    "attributed_scans": "Distinct scans in which one of your products was recommended.",
    "exact_vs_similar": "Exact: your verified product in a scene. Similar: a visually similar product of yours offered for another object. Always counted apart.",
    "observed_screen_time": "Total length of the shots where a verified product was observed. An upper bound: the object may not be visible for the whole shot.",
}
UNAVAILABLE = ["purchases", "conversion_rate", "revenue", "audience_reach", "viewer_identities"]


def _filters(brand_id, start, end, product_id, category, episode_id, rec_type):
    f = [E.brand_id == brand_id, E.created_at >= start, E.created_at < end]
    if product_id:
        f.append(E.product_id == product_id)
    if episode_id:
        f.append(E.episode_id == episode_id)
    if rec_type:
        f.append(E.label == rec_type)
    if category:
        f.append(E.product_id.in_(select(Product.id).where(Product.brand_id == brand_id, (Product.product_type == category) | (Product.umbrella == category))))
    return f


def discovery(db: Session, brand_id: str, start, end, product_id=None, category=None, episode_id=None, rec_type=None) -> dict:
    f = _filters(brand_id, start, end, product_id, category, episode_id, rec_type)
    by = dict(db.execute(select(E.kind, func.count()).where(*f).group_by(E.kind)).all())
    n = lambda k: by.get(k, 0)
    saves, unsaves = n("save"), n("unsave")
    split = {k: {"recommendations": 0, "impressions": 0, "clicks": 0} for k in ("exact", "similar")}
    for kind, label, c in db.execute(select(E.kind, E.label, func.count()).where(*f, E.label.in_(("exact", "similar")),
                                                                              E.kind.in_(("recommendation_generated", "impression", "store_click"))).group_by(E.kind, E.label)):
        split[label][{"recommendation_generated": "recommendations", "impression": "impressions", "store_click": "clicks"}[kind]] = c
    for v in split.values():
        v["click_through_rate"] = round(v["clicks"] / v["impressions"], 4) if v["impressions"] else None
    imp, clk = n("impression"), n("store_click")
    top = [{"product_id": pid, "title": t, "recommendations": r, "impressions": i, "views": v, "saves": s, "clicks": c,
            "click_through_rate": round(c / i, 4) if i else None}
           for pid, t, r, i, v, s, c in db.execute(
               select(E.product_id, Product.title, func.count(case((E.kind == "recommendation_generated", 1))), func.count(case((E.kind == "impression", 1))),
                      func.count(case((E.kind == "product_view", 1))), func.count(case((E.kind == "save", 1))), func.count(case((E.kind == "store_click", 1))))
               .join(Product, Product.id == E.product_id).where(*f, E.product_id.is_not(None)).group_by(E.product_id, Product.title)
               .order_by(func.count(case((E.kind == "store_click", 1))).desc(), func.count(case((E.kind == "impression", 1))).desc(), Product.title).limit(10))]
    cats = [{"category": c or "unknown", "recommendations": r, "impressions": i, "clicks": k}
            for c, r, i, k in db.execute(select(Product.product_type, func.count(case((E.kind == "recommendation_generated", 1))), func.count(case((E.kind == "impression", 1))),
                                                func.count(case((E.kind == "store_click", 1)))).join(Product, Product.id == E.product_id).where(*f)
                                         .group_by(Product.product_type).order_by(func.count().desc()).limit(20))]
    sources = [{"episode_id": eid, "label": f"{st} S{sn} E{en}", "recommendations": r, "impressions": i, "clicks": k}
               for eid, st, sn, en, r, i, k in db.execute(
                   select(E.episode_id, Show.title, Season.number, Episode.number, func.count(case((E.kind == "recommendation_generated", 1))),
                          func.count(case((E.kind == "impression", 1))), func.count(case((E.kind == "store_click", 1))))
                   .join(Episode, Episode.id == E.episode_id).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
                   .where(*f).group_by(E.episode_id, Show.title, Season.number, Episode.number).order_by(func.count().desc()).limit(20))]
    trend = [{"day": d.isoformat(), "recommendations": r, "impressions": i, "views": v, "clicks": k}
             for d, r, i, v, k in db.execute(select(cast(E.created_at, Date), func.count(case((E.kind == "recommendation_generated", 1))), func.count(case((E.kind == "impression", 1))),
                                                    func.count(case((E.kind == "product_view", 1))), func.count(case((E.kind == "store_click", 1))))
                                             .where(*f).group_by(cast(E.created_at, Date)).order_by(cast(E.created_at, Date)))]
    scans = db.scalar(select(func.count(distinct(E.scan_id))).where(*f, E.scan_id.is_not(None), E.kind == "recommendation_generated"))
    return {"period": {"start": start, "end": end}, "filters": {"product_id": product_id, "category": category, "episode_id": episode_id, "rec_type": rec_type},
            "totals": {"recommendations_generated": n("recommendation_generated"), "attributed_scans": scans, "impressions": imp, "product_views": n("product_view"),
                       "saves": saves, "saves_net": saves - unsaves, "store_clicks": clk, "click_through_rate": round(clk / imp, 4) if imp else None},
            "exact_vs_similar": split, "top_products": top, "by_category": cats, "by_source_content": sources, "trend": trend,
            "definitions": DEFINITIONS, "unavailable": {k: None for k in UNAVAILABLE}}


def exposure(db: Session, brand_id: str, product_id=None, category=None, episode_id=None) -> dict:
    rows = analytics.screen_time(db, brand_id)
    if product_id:
        rows = [r for r in rows if r["product_id"] == product_id]
    if episode_id:
        rows = [r for r in rows if r["episode_id"] == episode_id]
    if category:
        ok = set(db.scalars(select(Product.id).where(Product.brand_id == brand_id, (Product.product_type == category) | (Product.umbrella == category))))
        rows = [r for r in rows if r["product_id"] in ok]
    eps = {r["episode_id"] for r in rows}
    dist = []
    if eps:
        from ..services.publishing import live_filter, published_placement_ids
        q = (select(Placement.id, Episode.id, Scene.number, ObjectOccurrence.start, ObjectOccurrence.end, Placement.product_id)
             .select_from(Placement).join(ObjectInstance, ObjectInstance.id == Placement.instance_id).join(ObjectOccurrence, ObjectOccurrence.instance_id == ObjectInstance.id)
             .join(Episode, Episode.id == ObjectInstance.episode_id).join(Shot, Shot.id == ObjectOccurrence.shot_id).join(Scene, Scene.id == Shot.scene_id)
             .where(Placement.status == "approved", Placement.brand_id == brand_id, Episode.id.in_(eps), live_filter(), ObjectInstance.review.in_(("suggested", "confirmed"))))
        got = db.execute(q).all()
        shown = published_placement_ids(db, {r[1] for r in got}) if got else set()
        acc: dict = {}
        for pid, eid, sn, a, b, prod in got:
            if pid in shown and (not product_id or prod == product_id):
                acc[(eid, sn)] = acc.get((eid, sn), 0.0) + max(0.0, b - a)
        dist = [{"episode_id": e, "scene": s, "seconds": round(v, 1)} for (e, s), v in sorted(acc.items())]
    return {"totals": {"appearances": sum(r["appearances"] for r in rows), "observed_screen_time_seconds": round(sum(r["seconds"] for r in rows), 1),
                       "episodes": len(eps), "shows": len({r["show"] for r in rows}), "products": len({r["product_id"] for r in rows})},
            "appearances": rows, "scene_distribution": dist, "definitions": {k: DEFINITIONS[k] for k in ("observed_screen_time", "exact_vs_similar")} | {
                "appearances": "Verified placements (a person approved the evidence) in published episodes."},
            "unavailable": {"audience_reach": None, "viewer_identities": None}, "note": "Verified exposure never includes Similar recommendations."}


def _check(db: Session, ac: Access, brand_id: str, what: str) -> Brand:
    from .brands import audit_admin_read
    b = ac.brand(brand_id, "analytics")
    audit_admin_read(db, ac, b, what)
    return b


@router.get("/brand/{brand_id}/analytics/exposure", tags=["analytics: business"])
def brand_exposure(brand_id: str, product_id: str | None = None, category: str | None = Query(None, max_length=60), episode_id: str | None = None,
                   ac: Access = Depends(access), db: Session = Depends(get_db)):
    """A. Verified screen exposure."""
    b = _check(db, ac, brand_id, "exposure")
    return exposure(db, b.id, product_id, category, episode_id)


@router.get("/brand/{brand_id}/analytics/discovery", tags=["analytics: business"])
def brand_discovery(brand_id: str, start: date | None = None, end: date | None = None, product_id: str | None = None, category: str | None = Query(None, max_length=60),
                    episode_id: str | None = None, rec_type: Literal["exact", "similar"] | None = None, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """B. Discovery performance, from events. Filters: period, product, category (type or umbrella), source content, Exact/Similar."""
    b = _check(db, ac, brand_id, "discovery")
    return discovery(db, b.id, *_range(start, end), product_id, category, episode_id, rec_type)


@router.get("/brand/{brand_id}/analytics/discovery.csv", tags=["analytics: business"])
def brand_discovery_csv(brand_id: str, start: date | None = None, end: date | None = None, product_id: str | None = None, category: str | None = Query(None, max_length=60),
                        episode_id: str | None = None, rec_type: Literal["exact", "similar"] | None = None, ac: Access = Depends(access), db: Session = Depends(get_db)):
    b = _check(db, ac, brand_id, "discovery.csv")
    r = discovery(db, b.id, *_range(start, end), product_id, category, episode_id, rec_type)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Discovery performance", r["period"]["start"].date(), "to (exclusive)", r["period"]["end"].date()])
    w.writerow(["Metric", "Value", "Definition"])
    for k, v in r["totals"].items():
        w.writerow([k, "unavailable" if v is None else v, DEFINITIONS.get(k, "")])
    w.writerow([])
    w.writerow(["Product", "Recommendations", "Impressions", "Views", "Saves", "Clicks", "Click-through rate"])
    for p in r["top_products"]:
        w.writerow([csv_safe(p["title"]), p["recommendations"], p["impressions"], p["views"], p["saves"], p["clicks"], "unavailable" if p["click_through_rate"] is None else p["click_through_rate"]])
    w.writerow([])
    w.writerow(["Type", "Recommendations", "Impressions", "Clicks", "Click-through rate"])
    for k, v in r["exact_vs_similar"].items():
        w.writerow([k, v["recommendations"], v["impressions"], v["clicks"], "unavailable" if v["click_through_rate"] is None else v["click_through_rate"]])
    w.writerow([])
    w.writerow(["Unavailable", *r["unavailable"]])
    return Response("﻿" + out.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="sceneseen-discovery.csv"'})


@router.get("/ops/analytics/platform", tags=["analytics: control"])
def platform(start: date | None = None, end: date | None = None, me: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Administrators: the platform as a whole, including unmet demand (detected objects for which nothing relevant was found)."""
    s, e = _range(start, end)
    f = [E.created_at >= s, E.created_at < e]
    k = dict(db.execute(select(E.kind, func.count()).where(*f).group_by(E.kind)).all())
    scans, rec = k.get("scan_completed", 0), k.get("scene_recognised", 0)
    from sqlalchemy import literal_column
    empty = literal_column("analytics_events.detail ->> 'empty'") == "true"
    catcol = literal_column("analytics_events.detail ->> 'category'")
    objs_total = db.scalar(select(func.count(distinct(E.recommendation_id))).where(*f, E.kind == "recommendation_generated", E.recommendation_id.is_not(None)))
    objs_empty = db.scalar(select(func.count(distinct(E.recommendation_id))).where(*f, E.kind == "recommendation_generated", empty))
    unmet = [{"category": c or "unknown", "objects": n} for c, n in db.execute(
        select(catcol, func.count(distinct(E.recommendation_id))).where(*f, E.kind == "recommendation_generated", empty)
        .group_by(catcol).order_by(func.count(distinct(E.recommendation_id)).desc()).limit(20))]
    top_brands = [{"brand_id": b, "name": n, "clicks": c, "impressions": i} for b, n, c, i in db.execute(
        select(E.brand_id, Brand.name, func.count(case((E.kind == "store_click", 1))), func.count(case((E.kind == "impression", 1)))).join(Brand, Brand.id == E.brand_id)
        .where(*f).group_by(E.brand_id, Brand.name).order_by(func.count(case((E.kind == "store_click", 1))).desc()).limit(10))]
    top_cats = [{"category": c or "unknown", "recommendations": r, "clicks": n} for c, r, n in db.execute(
        select(Product.product_type, func.count(case((E.kind == "recommendation_generated", 1))), func.count(case((E.kind == "store_click", 1)))).join(Product, Product.id == E.product_id)
        .where(*f).group_by(Product.product_type).order_by(func.count().desc()).limit(10))]
    prods = dict(db.execute(select(Product.moderation, func.count()).group_by(Product.moderation)).all())
    imgs = db.execute(select(func.count(distinct(ProductImage.product_id)), func.count(distinct(case((ProductImage.embedding.is_not(None), ProductImage.product_id))))).select_from(ProductImage)).one()
    orgs = dict(db.execute(select(Organization.status, func.count()).where(Organization.kind == "brand").group_by(Organization.status)).all())
    return {"period": {"start": s, "end": e},
            "brands": {"applications_by_status": orgs, "total": db.scalar(select(func.count()).select_from(Brand)),
                       "partner_verified": db.scalar(select(func.count()).select_from(Brand).where(Brand.partner_verified.is_(True)))},
            "products": {"by_publication": {publication.PUBLIC.get(m, m): c for m, c in prods.items()}, "total": sum(prods.values()),
                         "with_images": imgs[0], "embedded": imgs[1], "embedding_coverage": round(imgs[1] / imgs[0], 3) if imgs[0] else None},
            "imports": {"failed_imports": db.scalar(select(func.count()).select_from(CatalogueImport).where(CatalogueImport.status == "failed", CatalogueImport.created_at >= s)),
                        "failed_runs": db.scalar(select(func.count()).select_from(IngestionRun).where(IngestionRun.status == "failed", IngestionRun.created_at >= s))},
            "viewers": {"scans": scans, "scenes_recognised": rec, "recognition_rate": round(rec / scans, 3) if scans else None, "recommendations_generated": k.get("recommendation_generated", 0),
                        "recommendation_coverage": round(1 - objs_empty / objs_total, 3) if objs_total else None, "impressions": k.get("impression", 0),
                        "product_views": k.get("product_view", 0), "store_clicks": k.get("store_click", 0), "saves": k.get("save", 0)},
            "top_brands": top_brands, "top_categories": top_cats,
            "unmet_demand": {"objects_without_relevant_match": objs_empty, "objects_total": objs_total, "by_category": unmet,
                             "meaning": "Objects detected in scans for which no catalogue product was similar enough. Add products in these categories."},
            "definitions": DEFINITIONS, "unavailable": {k: None for k in UNAVAILABLE}}
