"""The one event schema. Clients send batches to POST /api/v1/events; the server records its own (recommendation_generated, store_click, scan_completed).

Fields: event_id (client-made UUID: a retry inserts nothing), type, optional client time, pseudonymous session_id (random per install or tab, never an
account id), and the ids that apply: product_id, scan_id, scene_id, object_id, episode_id (the source content), recommendation_id + rec_type
(exact | similar) + rank. The brand is ALWAYS derived from the product on the server, never taken from the client.

Impression rule: an `impression` counts only when at least 50 % of the item was visible for at least 1 second (visible_ratio >= 0.5 and
visible_ms >= 1000, measured by the client). A recommendation that was only generated is `recommendation_generated`, recorded by the server.
Nothing here identifies a viewer to a brand: events carry no user id, no IP, no photo; retention is limited (EVENT_RETENTION_DAYS)."""
from __future__ import annotations

import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal

from pydantic import Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from ..db.models import AnalyticsEvent as E
from ..db.models import Brand, Organization, Product, utcnow
from .similar import sellable

CLIENT_TYPES = ("impression", "product_view", "save", "unsave", "scan_started", "scan_completed", "scene_recognised", "object_selected", "qr_scan", "episode_view")
SERVER_ONLY = ("recommendation_generated", "store_click")
MIN_RATIO, MIN_MS = 0.5, 1000
SESSION = re.compile(r"^[A-Za-z0-9_\-]{8,64}$")
NEEDS_PRODUCT = ("impression", "product_view", "save", "unsave")


def retention_days() -> int:
    return max(30, int(os.environ.get("EVENT_RETENTION_DAYS", "400")))


def _uuid(v) -> str | None:
    try:
        return str(uuid.UUID(str(v)))
    except (ValueError, TypeError):
        return None


def ingest(db: Session, items: list[dict]) -> dict:
    """items: validated dicts (see routes). Returns {accepted, duplicates, rejected: [{event_id, reason}]}."""
    now = utcnow()
    pids = {i["product_id"] for i in items if i.get("product_id")}
    prods = {p.id: p.brand_id for p in db.scalars(select(Product).join(Brand).join(Organization).where(Product.id.in_(pids), *sellable()))} if pids else {}
    accepted = dup = 0
    rejected = []
    for i in items:
        eid, t = i["event_id"], i["type"]
        if t in SERVER_ONLY:
            rejected.append({"event_id": eid, "reason": f"{t} is recorded by the server"})
            continue
        if t in NEEDS_PRODUCT and i.get("product_id") not in prods:
            rejected.append({"event_id": eid, "reason": "unknown or unavailable product"})
            continue
        if t == "impression" and not ((i.get("visible_ratio") or 0) >= MIN_RATIO and (i.get("visible_ms") or 0) >= MIN_MS):
            rejected.append({"event_id": eid, "reason": "not visible enough: at least 50% of the item for 1 second"})
            continue
        at = i.get("at")
        if at is not None and abs((at.astimezone(timezone.utc) - now).total_seconds()) > 86400:
            at = None                                                       # clocks are wrong: use ours
        pid = i.get("product_id") if i.get("product_id") in prods else None
        vals = dict(event_id=eid, kind=t, product_id=pid, brand_id=prods.get(pid), episode_id=i.get("episode_id"), scene_id=i.get("scene_id"),
                    scan_id=i.get("scan_id"), object_id=i.get("object_id"), recommendation_id=i.get("recommendation_id"), label=i.get("rec_type"),
                    rank=i.get("rank"), session_id=i.get("session_id"), surface=i.get("surface") or "web", client_at=at, created_at=now)
        r = db.execute(pg_insert(E).values(**vals).on_conflict_do_nothing(index_elements=["event_id"]).returning(E.id)).first()
        accepted, dup = accepted + (r is not None), dup + (r is None)
    return {"accepted": accepted, "duplicates": dup, "rejected": rejected}


def purge(db: Session, days: int | None = None) -> int:
    """Delete events older than the retention period."""
    return db.execute(delete(E).where(E.created_at < utcnow() - timedelta(days=days or retention_days()))).rowcount
