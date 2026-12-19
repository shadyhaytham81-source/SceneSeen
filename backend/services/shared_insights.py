"""Read-only bridge to the team's hosted viewer catalogue, independent of the demo ORM.

Only the server holds the project key. There is intentionally no general table/query
proxy or fallback to the local demo store. Never start the viewer writer to read these data.
"""
from __future__ import annotations

import csv
import hashlib
import io
import math
import os
import re
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID

import httpx

from ..errors import ApiError

# Fixed field lists exclude embeddings, private feedback crops, contributor names and viewer identities.
# PK ordering keeps pagination deterministic even for events with identical timestamps.
_READS = {
    "brands": ("id,name", "id"),
    "products": ("id,brand_id,title,category,price,colour,image_url,product_url,product_photos(count)", "id"),
    "scans": ("id,created_at,processing_ms", "id"),
    "detected_items": ("id,scan_id,category", "id"),
    "match_results": ("detected_item_id,product_id", "id"),
    "clicks": ("product_id,clicked_at", "id"),
    "feedback_ratings": ("item_id,product_id,verdict,at", "item_id,product_id,contributor"),
    "saved_items": ("product_id", "product_id,user_id"),
    "verified_items": ("product_id,status", "id"),
}
_PAGE = 1000
_MAX_ROWS = 100_000
_FRESH = 60
_STALE = 300


@dataclass(frozen=True)
class Project:
    origin: str = field(repr=False)
    key: str = field(repr=False)

    def client(self):
        headers = {"apikey": self.key, "Prefer": "count=exact"}
        if self.key.startswith("eyJ"):  # legacy service_role JWT
            headers["Authorization"] = "Bearer " + self.key
        return httpx.Client(base_url=self.origin, headers=headers, follow_redirects=False, trust_env=False,
                            timeout=httpx.Timeout(7, connect=4), limits=httpx.Limits(max_connections=4))

    @property
    def cache_key(self):
        return hashlib.sha256((self.origin + self.key).encode()).digest()


def project() -> Project:
    # Never load the viewer's .env into the site process. Its other settings may enable writers.
    path = os.environ.get("SCENESEEN_SHARED_ENV")
    config = {}
    if path:
        try:
            for line in Path(path).expanduser().read_text(encoding="utf-8").splitlines():
                k, _, v = line.partition("=")
                if k.strip() in {"SUPABASE_URL", "SUPABASE_SECRET_KEY"}:
                    config[k.strip()] = v.strip().strip("'\"")
        except (OSError, UnicodeError):
            raise ApiError(503, "Shared catalogue configuration could not be read.") from None
    else:
        config = {"SUPABASE_URL": os.getenv("SCENESEEN_SHARED_URL", ""),
                  "SUPABASE_SECRET_KEY": os.getenv("SCENESEEN_SHARED_KEY", "")}
    url, key = config.get("SUPABASE_URL", "").rstrip("/"), config.get("SUPABASE_SECRET_KEY", "")
    if not re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co", url) or not key or not key.isascii() or not key.isprintable():
        raise ApiError(503, "Shared catalogue access is not configured on this server.")
    return Project(url, key)


def hosted_scope(client: httpx.Client, token: str) -> str | None:
    """Authenticate the real Supabase session and recheck its authoritative profile on every request."""
    try:
        response = client.get("/auth/v1/user", headers={"Authorization": "Bearer " + token})
        if response.status_code in (400, 401, 403):
            raise ApiError(401, "Please sign in again.")
        response.raise_for_status()
        uid = UUID(response.json()["id"])
        response = client.get("/rest/v1/users", params={"select": "role,brand_id", "id": f"eq.{uid}"})
        response.raise_for_status()
        rows = response.json()
        if len(rows) == 1:
            profile = rows[0]
            if profile["role"] == "admin":
                return None
            if profile["role"] == "brand_partner" and profile.get("brand_id"):
                return profile["brand_id"]
    except (httpx.HTTPError, KeyError, ValueError, TypeError):
        raise ApiError(503, "Could not confirm shared account permissions. Retry after reconnecting.") from None
    raise ApiError(403, "Shared reporting access is not available to this account.")


def _read(client: httpx.Client, table: str, deadline: float) -> list[dict]:
    columns, order = _READS[table]
    query = {"select": columns, "order": order, "limit": _PAGE}
    if table == "products":
        # Nested count per product. An image URL alone doesn't establish a search vector.
        query["product_photos.embedding"] = "not.is.null"
    rows = []
    expected = None
    while True:
        if time.monotonic() > deadline:
            raise TimeoutError
        response = client.get("/rest/v1/" + table, params={**query, "offset": len(rows)})
        response.raise_for_status()
        total = int(response.headers["content-range"].rsplit("/", 1)[1])
        if total > _MAX_ROWS or (expected is not None and expected != total):
            raise ValueError("Report source changed or exceeded the safe aggregation limit.")
        expected = total
        page = response.json()
        if not isinstance(page, list) or (not page and total > len(rows)) or len(rows) + len(page) > total:
            raise ValueError("Incomplete report page.")
        rows.extend(page)
        if len(rows) == total:
            return rows


def read_all(source: Project) -> dict[str, list[dict]]:
    deadline = time.monotonic() + 22
    with source.client() as client, ThreadPoolExecutor(max_workers=4) as pool:
        batches = {name: pool.submit(_read, client, name, deadline) for name in _READS}
        return {name: future.result() for name, future in batches.items()}


@dataclass(frozen=True)
class Snapshot:
    source: bytes
    rows: dict = field(repr=False)
    as_of: str
    created: float


class SnapshotCache:
    """One bounded process-local cache. Only complete snapshots replace known-good data."""
    def __init__(self):
        self.lock = threading.Lock()
        self.last: Snapshot | None = None
        self.backoff = 0.0

    def get(self, source: Project) -> tuple[Snapshot, bool]:
        with self.lock:
            now = time.monotonic()
            prior = self.last if self.last and self.last.source == source.cache_key else None
            if prior and now - prior.created < _FRESH:
                return prior, False
            if now >= self.backoff:
                try:
                    rows = read_all(source)
                    self.last = Snapshot(source.cache_key, rows, datetime.now(timezone.utc).isoformat(), time.monotonic())
                    return self.last, False
                except (httpx.HTTPError, TimeoutError, KeyError, TypeError, ValueError):
                    self.backoff = time.monotonic() + 12
            if prior and time.monotonic() - prior.created <= _STALE:
                return prior, True
            raise ApiError(503, "Shared data is unavailable. Check the connection and retry.", headers={"Retry-After": "12"})


cache = SnapshotCache()


@dataclass(frozen=True)
class Filters:
    brand_id: str | None = None
    category: str | None = None
    start: date | None = None
    end: date | None = None
    q: str = ""
    sort: str = "generated"
    missing: bool = False
    limit: int = 50
    offset: int = 0


def _day(value: str) -> str:
    return datetime.fromisoformat(value).astimezone(timezone.utc).date().isoformat()


def _url(value: str | None) -> str | None:
    # Links are for inspection only. Do not fetch arbitrary catalogue URLs from this service.
    try:
        parsed = urlsplit(value or "")
        if (parsed.scheme == "https" and parsed.hostname and "." in parsed.hostname and not parsed.username
                and not parsed.password and parsed.port in (None, 443) and not any(c in value for c in "\r\n\t\\")):
            return value
    except ValueError:
        pass
    return None


def _summary(rows: list[dict], scans: set[str]) -> dict:
    t = Counter()
    for row in rows:
        t["indexed" if row["photos"] else "missing"] += 1
        t["missing_colour"] += int(not (row["colour"] or "").strip())
        t["invalid_urls"] += int(not row["product_url"])
        for k in ("photos", "generated", "clicks", "saves", "approved", "yes", "mid", "no", "ratings"):
            t[k] += row[k]
    keys = ("indexed", "missing", "missing_colour", "invalid_urls", "photos", "generated", "clicks", "saves",
            "approved", "yes", "mid", "no", "ratings")
    return {k: t[k] for k in keys} | dict(products=len(rows), scans=len(scans), detections=None, unmatched=None,
                                         p95_ms=None, under_5s=None)


def _product(row: dict) -> dict:
    # Explicit projection even if the upstream REST shape changes.
    value = {k: row[k] for k in ("id", "brand_id", "title", "category", "price", "colour")}
    photos = row["product_photos"]
    return value | dict(image_url=_url(row["image_url"]), product_url=_url(row["product_url"]),
                        photos=photos[0]["count"] if photos else 0, generated=0, clicks=0, saves=0,
                        approved=0, yes=0, mid=0, no=0, ratings=0)


def report(data: dict, filters: Filters, scope: str | None, export: bool = False) -> dict:
    """Build scoped metrics from a whole snapshot. Never include scan IDs or contributor-level rows."""
    f = filters
    if scope is not None and f.brand_id not in (None, scope):
        raise ApiError(404, "No such brand.")
    brand = scope or f.brand_id
    names = {b["id"]: b["name"] for b in data["brands"] if scope is None or b["id"] == scope}
    if brand is not None and brand not in names:
        raise ApiError(404, "No such brand.")
    start = f.start.isoformat() if f.start else ""
    end = f.end.isoformat() if f.end else "9999-12-31"
    products = {p["id"]: _product(p) for p in data["products"] if p["brand_id"] in names}
    selected = {k: p for k, p in products.items() if (brand is None or p["brand_id"] == brand)
                and (not f.category or p["category"] == f.category)}
    by_brand, by_category = defaultdict(list), defaultdict(list)
    for p in products.values():
        by_brand[p["brand_id"]].append(p)
        if brand is None or p["brand_id"] == brand:
            by_category[p["category"]].append(p)

    # Scans and generations are dated by scan time. Other actions have their own timestamps.
    scans = {s["id"]: _day(s["created_at"]) for s in data["scans"]}
    scans = {key: d for key, d in scans.items() if start <= d <= end}
    detections = {x["id"]: x for x in data["detected_items"] if x["scan_id"] in scans}
    global_scope = brand is None and not f.category
    daily = defaultdict(Counter)
    day_scans, brand_scans, category_scans = defaultdict(set), defaultdict(set), defaultdict(set)
    if global_scope:
        for sid, day in scans.items():
            day_scans[day].add(sid)
    matched = set()
    for match in data["match_results"]:
        obj = detections.get(match["detected_item_id"])
        product = products.get(match["product_id"])
        if not obj or not product:
            continue
        matched.add(obj["id"])
        sid = obj["scan_id"]
        day = scans[sid]
        product["generated"] += 1
        brand_scans[product["brand_id"]].add(sid)
        if brand is None or product["brand_id"] == brand:
            category_scans[product["category"]].add(sid)
        if product["id"] in selected:
            daily[day]["generated"] += 1
            day_scans[day].add(sid)
    for rating in data["feedback_ratings"]:
        product = products.get(rating["product_id"])
        verdict = rating["verdict"]
        day = _day(rating["at"])
        if product and verdict in ("yes", "mid", "no") and start <= day <= end:
            product[verdict] += 1
            product["ratings"] += 1
            if product["id"] in selected:
                daily[day][verdict] += 1
    for click in data["clicks"]:
        product = products.get(click["product_id"])
        day = _day(click["clicked_at"])
        if product and start <= day <= end:
            product["clicks"] += 1
            if product["id"] in selected:
                daily[day]["clicks"] += 1
    for row in data["saved_items"]:
        if row["product_id"] in products:
            products[row["product_id"]]["saves"] += 1
    for row in data["verified_items"]:
        if row["product_id"] in products and row["status"] == "approved":
            products[row["product_id"]]["approved"] += 1

    totals = _summary(list(selected.values()), set().union(*day_scans.values()))
    unmatched = Counter()
    if global_scope:
        unmatched.update(d["category"] for key, d in detections.items() if key not in matched)
        ms = sorted(s["processing_ms"] for s in data["scans"] if s["id"] in scans and s["processing_ms"] is not None)
        totals.update(detections=len(detections), unmatched=sum(unmatched.values()),
                      p95_ms=ms[math.ceil(.95 * len(ms)) - 1] if ms else None,
                      under_5s=sum(value < 5000 for value in ms) if ms else None, timed_scans=len(ms))
    entries = [p for p in selected.values() if not (f.missing and p["photos"])
               and f.q.strip().casefold() in (p["title"] + " " + p["id"]).casefold()]
    entries.sort(key=lambda p: (p["title"].casefold(), p["id"]))
    if f.sort == "missing":
        entries.sort(key=lambda p: p["photos"] > 0)
    elif f.sort != "title":
        entries.sort(key=lambda p: -p[f.sort])
    return {
        "totals": totals,
        "brands": [dict(id=k, name=names[k], **_summary(by_brand[k], brand_scans[k]))
                   for k in sorted(names, key=lambda key: names[key].casefold())],
        "categories": [dict(category=k, **_summary(by_category[k], category_scans[k])) for k in sorted(by_category)],
        "products": entries if export else entries[f.offset:f.offset + f.limit], "product_count": len(entries),
        "daily": [dict(date=d, scans=len(day_scans[d]), **{k: daily[d][k] for k in ("generated", "clicks", "yes", "mid", "no")})
                  for d in sorted(set(daily) | set(day_scans))],
        "unmatched": [dict(category=k, count=n) for k, n in unmatched.most_common()],
        "unavailable": ["impressions", "views", "selections", "ctr", "revenue", "verified_screen_time", "mobile_searchability"],
    }


def export_csv(result: dict, f: Filters) -> bytes:
    def safe(value):
        text = "" if value is None else str(value)
        return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) or text.startswith(("\t", "\r", "\n")) else text

    out = io.StringIO(newline="")
    writer = csv.writer(out)
    keys = ["brand_id", "id", "title", "category", "photos", "generated", "clicks", "saves", "approved", "yes", "mid", "no", "ratings"]
    writer.writerow(["snapshot_utc", "stale", "from_utc", "through_utc", "brand", "brand_id", "product_id", "title", "category",
                     "indexed_photos_now", "generated_matches", "recorded_redirects", "saved_rows_now",
                     "approved_episode_links_now", "feedback_yes", "feedback_mid", "feedback_no", "current_ratings_in_period"])
    names = {b["id"]: b["name"] for b in result["brands"]}
    for row in result["products"]:
        writer.writerow([result["as_of"], result["stale"], f.start, f.end, safe(names[row["brand_id"]]),
                         *(safe(row[k]) for k in keys)])
    return out.getvalue().encode("utf-8-sig")
