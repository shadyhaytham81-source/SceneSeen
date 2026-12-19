"""Engagement events and the numbers built from them. Counts of what happened on SceneSeen, never audience estimates."""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import Date, case, cast, func, select
from sqlalchemy.orm import Session

from ..db.models import AnalyticsEvent as E
from ..db.models import Episode, ObjectInstance, ObjectOccurrence, Placement, Product, Publication, Season, Show, utcnow
from ..settings import get_settings

KINDS = ("impression", "product_view", "store_click", "save", "scan", "qr_scan")
DEFINITIONS = {
    "impression": "Times a product was shown in results or on an episode page on SceneSeen.",
    "product_view": "Times a product page was opened.",
    "store_click": "Times a viewer left SceneSeen for the shop. This is not a sale.",
    "save": "Times a signed-in viewer saved the product.",
    "scan": "Screen photos recognised as an episode where your product is a verified placement.",
    "qr_scan": "QR codes opened for an episode, or one of its scenes, where your product is a verified placement.",
    "click_through_rate": "Store clicks divided by impressions, only when there were impressions.",
    "screen_time": "Observed: total length of the shots where the verified product was detected or marked. An upper bound: the object may not be visible for the whole shot.",
    "audience_reach": "Unavailable: SceneSeen has no broadcast or streaming audience data.",
    "sales": "Unavailable: SceneSeen does not receive order data from shops.",
}


def record(db: Session, kind: str, *, product: Product | None = None, product_id=None, brand_id=None, episode_id=None, scene_id=None,
           qr_id=None, label=None, surface="web", **extra) -> None:
    """Server-side event. extra: session_id, scan_id, object_id, recommendation_id, rank, detail."""
    db.add(E(kind=kind, product_id=product.id if product else product_id, brand_id=product.brand_id if product else brand_id,
             episode_id=episode_id, scene_id=scene_id, qr_id=qr_id, label=label, surface=surface, **extra))


def _counts(rows) -> dict:
    d = {k: 0 for k in KINDS} | {k: n for k, n in rows}
    d["click_through_rate"] = round(d["store_click"] / d["impression"], 4) if d["impression"] else None
    return d


def screen_time(db: Session, brand_id: str, *, by_episode: bool = False) -> list[dict]:
    """Per product and episode: union of the shots of approved placements in published episodes."""
    from .publishing import live_filter, published_placement_ids

    q = (select(Placement.id, Placement.product_id, Product.title, Episode.id, Show.title, Season.number, Episode.number, ObjectOccurrence.start,
                ObjectOccurrence.end).select_from(Placement).join(ObjectInstance, ObjectInstance.id == Placement.instance_id)
         .join(ObjectOccurrence, ObjectOccurrence.instance_id == ObjectInstance.id).join(Episode, Episode.id == ObjectInstance.episode_id)
         .join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
         .outerjoin(Product, Product.id == Placement.product_id)
         .where(Placement.status == "approved", Placement.brand_id == brand_id, live_filter(),
                ObjectInstance.review.in_(("suggested", "confirmed"))))
    g: dict[tuple, list] = {}
    rows = db.execute(q).all()
    shown = published_placement_ids(db, {r[3] for r in rows}) if rows else set()
    for plid, pid, pt, eid, st, sn, en, a, b in rows:
        if plid not in shown:
            continue
        if by_episode:
            pid = pt = None
        g.setdefault((pid, pt, eid, st, sn, en), []).append((a, b))
    out = []
    for (pid, pt, eid, st, sn, en), iv in g.items():
        total, end = 0.0, -1.0
        for a, b in sorted(iv):
            total += max(0.0, b - max(a, end))
            end = max(end, b)
        out.append(dict(product_id=pid, product=pt, episode_id=eid, show=st, season=sn, episode=en, seconds=round(total, 1),
                        appearances=len(iv)))
    return sorted(out, key=lambda x: -x["seconds"])


def brand_report(db: Session, brand_id: str, start: datetime, end: datetime, episode_id: str | None = None, product_id: str | None = None) -> dict:
    from .publishing import live_filter, published_placement_ids

    rng = [E.brand_id == brand_id, E.created_at >= start, E.created_at < end]
    if episode_id:
        rng.append(E.episode_id == episode_id)
    if product_id:
        rng.append(E.product_id == product_id)
    totals = _counts(db.execute(select(E.kind, func.count()).where(*rng).group_by(E.kind)).all())
    # scans carry no brand: they belong to an episode. Count those of published episodes that feature this brand.
    featuring = select(ObjectInstance.episode_id).join(Placement, Placement.instance_id == ObjectInstance.id).join(Episode, Episode.id == ObjectInstance.episode_id).where(
        Placement.brand_id == brand_id, Placement.status == "approved", live_filter())
    candidates = list(db.scalars(featuring.distinct()))
    featuring = featuring.where(Placement.id.in_(published_placement_ids(db, candidates)))
    per_ep = {(e, k): n for e, k, n in db.execute(select(E.episode_id, E.kind, func.count()).where(
        E.kind.in_(("scan", "qr_scan")), E.episode_id.in_(featuring), *([E.episode_id == episode_id] if episode_id else []), E.created_at >= start, E.created_at < end).group_by(E.episode_id, E.kind))}
    for k in ("scan", "qr_scan"):
        totals[k] = sum(n for (_, kk), n in per_ep.items() if kk == k)
    cols = [func.count().filter(E.kind == k).label(k) for k in KINDS]
    similar_impressions = func.count().filter(E.kind == "impression", E.label == "similar")
    prod = [dict(product_id=p, title=t, similar_impressions=n, **_counts(list(zip(KINDS, c)))) for p, t, n, *c in db.execute(
        select(E.product_id, Product.title, similar_impressions, *cols).join(Product, Product.id == E.product_id).where(*rng).group_by(E.product_id, Product.title))]
    eps = [dict(episode_id=e, show=s, season=sn, episode=en, **_counts(list(zip(KINDS, c)))) for e, s, sn, en, *c in db.execute(
        select(E.episode_id, Show.title, Season.number, Episode.number, *cols).join(Episode, Episode.id == E.episode_id)
        .join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id).where(*rng)
        .group_by(E.episode_id, Show.title, Season.number, Episode.number))]
    for r in eps:
        r |= {k: per_ep.get((r["episode_id"], k), 0) for k in ("scan", "qr_scan")}
    day = cast(E.created_at, Date)
    daily = [dict(date=str(d), impressions=i, views=v, clicks=c) for d, i, v, c in db.execute(
        select(day, *[func.count().filter(E.kind == k) for k in ("impression", "product_view", "store_click")]).where(*rng)
        .group_by(day).order_by(day))]
    exact = _counts(db.execute(select(E.kind, func.count()).where(*rng, E.label == "exact").group_by(E.kind)).all())
    similar = _counts(db.execute(select(E.kind, func.count()).where(*rng, E.label == "similar").group_by(E.kind)).all())
    prod.sort(key=lambda r: (-r["store_click"], -r["impression"]))
    eps.sort(key=lambda r: (-r["store_click"], -r["impression"]))
    # when an episode featuring the brand went public: shown on the chart as fact, never as a cause
    markers = [{"date": str(d), "label": f"{t} S{sn} E{en}"} for d, t, sn, en in db.execute(
        select(func.min(cast(Publication.created_at, Date)), Show.title, Season.number, Episode.number).join(Episode, Episode.id == Publication.episode_id)
        .join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id).where(Episode.id.in_(featuring), Publication.created_at >= start, Publication.created_at < end)
        .group_by(Episode.id, Show.title, Season.number))]
    screen = [r for r in screen_time(db, brand_id) if (not episode_id or r["episode_id"] == episode_id) and (not product_id or r["product_id"] == product_id)]
    return {"demo": get_settings().demo, "markers": markers, "brand_id": brand_id, "start": start.isoformat(), "end": end.isoformat(),
            "engagement": totals, "engagement_exact": exact, "engagement_similar": similar, "products": prod, "episodes": eps,
            "daily": daily, "observed_screen_time": screen,
            "unavailable": ["audience_reach", "sales", "viewer_demographics"], "definitions": DEFINITIONS,
            "insights": insights(totals, prod, exact, similar)}


def insights(t: dict, prod: list[dict], exact: dict, similar: dict) -> list[str]:
    """Plain statements computed from counts. Nothing is inferred beyond the numbers, and small samples stay silent."""
    out = []
    seen = [p for p in prod if p["impression"] >= 30]
    dead = [p for p in seen if p["store_click"] == 0]
    if dead:
        out.append(f"{len(dead)} product(s) were shown at least 30 times without a store click. Check their photo, price and link: "
                   + ", ".join(p["title"] for p in dead[:3]) + ".")
    best = max((p for p in seen if p["store_click"]), key=lambda p: p["click_through_rate"], default=None)
    if best:
        out.append(f"“{best['title']}” has the highest click-through rate ({best['click_through_rate']:.1%} of {best['impression']} impressions).")
    if exact["impression"] >= 30 and similar["impression"] >= 30 and exact["click_through_rate"] is not None:
        out.append(f"Verified placements: {exact['click_through_rate']:.1%} click-through; similar suggestions: {similar['click_through_rate']:.1%}.")
    if not out:
        out.append("Not enough activity in this period for a reliable comparison (at least 30 impressions per product are needed).")
    return out


def platform_overview(db: Session, days: int = 30) -> dict:
    since = utcnow() - timedelta(days=days)
    day = cast(E.created_at, Date)
    return {"days": days, "engagement": _counts(db.execute(select(E.kind, func.count()).where(E.created_at >= since).group_by(E.kind)).all()),
            "daily": [dict(date=str(d), events=n) for d, n in db.execute(select(day, func.count()).where(E.created_at >= since)
                                                                        .group_by(day).order_by(day))]}
