"""Brand Data Hub: pull a brand's catalogue from a source and upsert it.

Sources: Shopify (/products.json), WooCommerce Store API, generic JSON feed, uploaded CSV / JSON, and the named scrapers in scraper/.
Rules every network request follows (see `Fetcher`):
  * only through safe_fetch (public addresses only, redirects re-checked, size caps);
  * at least INGEST_MIN_DELAY seconds (default 1) between two requests to the same host, across all runs in this process;
  * robots.txt is read once per host per run and its Disallow rules are honoured for every path fetched. A robots.txt that cannot be read
    (5xx, 401/403, network error) allows only the public Shopify / WooCommerce JSON endpoints; that is recorded on the run;
  * a clear User-Agent; no cookies, no logins, no CAPTCHA handling.
A run is a durable job (kind `ingest_source`). It upserts incrementally (unchanged rows are not rewritten), downloads images, then queues `embed_brand`.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
from dataclasses import dataclass
from typing import Callable, Iterator
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import selectinload

from ..db.models import BrandSource, IngestionRun, Product, ProductImage, utcnow
from ..db.session import session_scope
from ..errors import ApiError
from ..settings import get_settings
from . import catalogue, imaging, jobs
from .safe_fetch import FetchError, fetch_response, safe_link
from .storage import storage

log = logging.getLogger("sceneseen.ingest")
MIN_DELAY = float(os.environ.get("INGEST_MIN_DELAY", "1.0"))
UA_TOKEN = "SceneSeenBot"
JSON_KINDS = ("shopify", "woocommerce")                     # public JSON endpoints: usable when robots.txt cannot be read
KINDS = ("shopify", "woocommerce", "csv", "json", "feed", "manual")
UPLOAD_KINDS = ("csv", "json")
DEFAULTS = dict(delay_seconds=1.0, max_pages=100, max_products=5000, max_images=4, download_images=True, images_if_robots_unreadable=False)


class IngestError(Exception):
    """A permanent problem with the source itself (not a network blip): the run fails with this message, no retry."""


def user_agent() -> str:
    return f"{UA_TOKEN}/1.0 (+{get_settings().web_url}; product catalogue sync, honours robots.txt)"


# ---------------------------------------------------------------- polite fetching

_last: dict[str, float] = {}
_lock = threading.Lock()


class Fetcher:
    """GET with a per-host delay, robots.txt, and the SSRF-safe transport. `say` and `robots` report to the run."""

    def __init__(self, delay: float, say: Callable[[str], None], robots: dict, json_kinds_ok: bool, images_if_unreadable: bool = False,
                 sleep=time.sleep, clock=time.monotonic):
        self.delay, self.say, self.record = max(float(delay), MIN_DELAY), say, robots
        self.json_ok, self.images_ok = json_kinds_ok, images_if_unreadable
        self.sleep, self.clock = sleep, clock
        self._robots: dict[str, RobotFileParser | str] = {}      # origin -> parser | "absent" | "unreadable"
        self.requests = 0

    def _wait(self, host: str) -> None:
        with _lock:
            now = self.clock()
            at = max(now, _last.get(host, -1e9) + self.delay)
            _last[host] = at
        if at > now:
            self.sleep(at - now)

    def _get(self, url: str, max_mb: float, accept: str):
        self._wait(urlsplit(url).netloc.lower())
        self.requests += 1
        try:
            return fetch_response(url, max_mb=max_mb, accept=accept, user_agent=user_agent())
        except FetchError as e:
            if any(k in str(e) for k in ("not public", "plain http", "malformed")):
                raise IngestError(f"this address cannot be fetched: {e}") from e          # permanent: retrying will not make it public
            raise

    def _policy(self, url: str):
        u = urlsplit(url)
        origin = f"{u.scheme}://{u.netloc.lower()}"
        if origin not in self._robots:
            state, detail = "unreadable", ""
            try:
                status, _, body = self._get(origin + "/robots.txt", 0.5, "text/plain")
                if status == 200:
                    p = RobotFileParser()
                    p.parse(body.decode("utf-8", "replace").splitlines())
                    self._robots[origin], state, detail = p, "read", "robots.txt read"
                elif status in (404, 410):
                    self._robots[origin], state, detail = "absent", "absent", "no robots.txt (no restrictions)"
                else:
                    self._robots[origin], detail = "unreadable", f"robots.txt answered {status}"
            except (FetchError, IngestError) as e:
                self._robots[origin], detail = "unreadable", f"robots.txt could not be fetched ({e})"
            self.record[origin] = {"state": state if state != "unreadable" else "unreadable", "detail": detail}
            self.say(f"{origin}: {detail}")
        return self._robots[origin]

    def allowed(self, url: str, kind: str = "data") -> tuple[bool, str]:
        pol = self._policy(url)
        if pol == "absent":
            return True, ""
        if pol == "unreadable":
            ok = self.json_ok if kind == "json" else (self.images_ok if kind == "image" else False)
            why = "" if ok else "robots.txt could not be read, so only the public Shopify/WooCommerce JSON endpoints may be fetched"
            origin = f"{urlsplit(url).scheme}://{urlsplit(url).netloc.lower()}"
            self.record[origin]["proceeded"] = ok
            if ok:
                self.say(f"{origin}: robots.txt unreadable; proceeding with {kind} fetches as allowed for this source")
            return ok, why
        return pol.can_fetch(UA_TOKEN, url), "robots.txt disallows this path"

    def get(self, url: str, *, kind: str = "json", max_mb: float = 8, accept: str = "*/*") -> bytes:
        """Body of a 200 answer. IngestError for a robots refusal or a refused status; FetchError for network trouble (retried)."""
        ok, why = self.allowed(url, kind)
        if not ok:
            raise IngestError(f"{why}: {urlsplit(url).path or '/'}")
        status, headers, body = self._get(url, max_mb, accept)
        for attempt in range(2):        # 429 "too many requests": do as the server asks (Retry-After, at most 2 minutes), twice, then stop
            if status != 429:
                break
            wait = _retry_after(headers)
            if wait is None:
                break
            self.say(f"the server asked us to slow down; waiting {wait:.0f} s as it requested (retry {attempt + 1} of 2)")
            time.sleep(wait)
            status, headers, body = self._get(url, max_mb, accept)
        self.last_headers = headers
        if status in (401, 403, 407, 429):
            raise IngestError(f"the server refused access ({status}); no workaround is attempted")
        if status != 200:
            raise FetchError(f"the server answered {status}")
        return body


def _retry_after(headers) -> float | None:
    """Seconds a 429 answer asks us to wait (Retry-After in seconds), capped at 120; None when it does not say or asks for longer."""
    h = {str(k).lower(): v for k, v in (headers or {}).items()}
    try:
        v = float(h.get("retry-after", ""))
    except ValueError:
        return None
    return v if 0 <= v <= 120 else None


# ---------------------------------------------------------------- adapters: yield (raw item count, [row or None]) per page

def _json(body: bytes, what: str):
    try:
        return json.loads(body.decode("utf-8-sig"))
    except (ValueError, UnicodeDecodeError) as e:
        raise IngestError(f"{what} did not return JSON") from e


def _origin(url: str | None) -> str:
    if not url or not safe_link(url):
        raise IngestError("the source needs a full http(s) address")
    return url.strip().rstrip("/")


def discover_shopify(src: BrandSource, f: Fetcher, cfg: dict, base: str | None = None, brand: str = "", currency: str = "") -> Iterator[tuple[int, list]]:
    from scraper.adapters import shopify_row
    base = _origin(base or src.url)
    for page in range(1, cfg["max_pages"] + 1):
        data = _json(f.get(f"{base}/products.json?limit=250&page={page}", kind="json", max_mb=20, accept="application/json"), "/products.json")
        items = data.get("products") if isinstance(data, dict) else None
        if items is None:
            raise IngestError("this does not look like a Shopify store (/products.json has no products list)")
        if not items:
            return
        yield len(items), [shopify_row(i, base, brand, currency or cfg.get("currency", "")) if isinstance(i, dict) else None for i in items]
        if len(items) < 250:
            return


def discover_woocommerce(src: BrandSource, f: Fetcher, cfg: dict) -> Iterator[tuple[int, list]]:
    from scraper.adapters import woo_row
    base = _origin(src.url)
    for page in range(1, cfg["max_pages"] + 1):
        data = _json(f.get(f"{base}/wp-json/wc/store/v1/products?per_page=100&page={page}", kind="json", max_mb=20, accept="application/json"),
                     "the WooCommerce Store API")
        if not isinstance(data, list):
            raise IngestError("this does not look like WooCommerce (the Store API did not return a list)")
        if not data:
            return
        yield len(data), [woo_row(i, base, cfg.get("currency", "")) if isinstance(i, dict) else None for i in data]
        total = int((getattr(f, "last_headers", {}) or {}).get("x-wp-totalpages", "0") or 0)
        if page >= total or len(data) < 100 and not total:
            return


def discover_feed(src: BrandSource, f: Fetcher, cfg: dict) -> Iterator[tuple[int, list]]:
    from scraper.adapters import feed_row
    data = _json(f.get(_origin(src.url), kind="feed", max_mb=50, accept="application/json"), "the feed")
    yield from _feed_items(data, cfg)


def _feed_items(data, cfg):
    from scraper.adapters import feed_row
    if isinstance(data, dict):
        data = next((data[k] for k in ("products", "items", "data") if isinstance(data.get(k), list)), None)
    if not isinstance(data, list):
        raise IngestError("the JSON must be a list of products, or an object with a 'products' list")
    for i in range(0, len(data), 250):
        chunk = data[i:i + 250]
        yield len(chunk), [feed_row(x, cfg.get("mapping"), cfg.get("currency", "")) for x in chunk]


def discover_upload(src: BrandSource, run: IngestionRun, brand_site: str | None, cfg: dict) -> Iterator[tuple[int, list]]:
    if not run.input_key:
        raise IngestError("no file was uploaded for this run")
    data = storage().get(run.input_key)
    if src.kind == "csv":
        fmt = cfg.get("format", "template")
        if fmt not in ("shopify", "woocommerce", "template"):
            raise IngestError("csv format must be shopify, woocommerce or template")
        rows, errors = catalogue.PARSERS[fmt](data, src.url or brand_site or "")
        yield len(rows) + len(errors), rows + [None] * len(errors)
        return
    # One JSON document (array or {products: [...]}) or JSON lines (one product per line, as the scrapers in scraper/ write).
    # Decide by parsing, not by how the first line happens to start.
    try:
        whole = json.loads(data.decode("utf-8-sig"))
    except (ValueError, UnicodeDecodeError):
        whole = None
    if isinstance(whole, (list, dict)) and not (isinstance(whole, dict) and "product_id" in whole and "name" in whole):
        yield from _feed_items(whole, cfg)
    else:
        rows, errors = catalogue.parse_jsonl(data)
        yield len(rows) + len(errors), rows + [None] * len(errors)


def discover(src: BrandSource, run: IngestionRun, f: Fetcher, cfg: dict, brand_site: str | None) -> Iterator[tuple[int, list]]:
    k = src.kind
    if k == "shopify":
        return discover_shopify(src, f, cfg)
    if k == "woocommerce":
        return discover_woocommerce(src, f, cfg)
    if k == "feed":
        return discover_feed(src, f, cfg)
    if k in UPLOAD_KINDS:
        return discover_upload(src, run, brand_site, cfg)
    if k.startswith("scraper:"):
        from scraper.adapters import named
        spec = named().get(k.split(":", 1)[1])
        if spec is None:
            raise IngestError(f"no scraper called '{k.split(':', 1)[1]}'")
        return discover_shopify(src, f, cfg, src.url or spec["base_url"], spec["brand"], spec["currency"])
    raise IngestError("a manual source has nothing to sync: add products in the catalogue")


def adapters() -> list[dict]:
    from scraper.adapters import named
    out = [dict(kind="shopify", label="Shopify store", input="url", example="https://brand.com", note="reads /products.json"),
           dict(kind="woocommerce", label="WooCommerce store", input="url", example="https://brand.com", note="reads /wp-json/wc/store/v1/products"),
           dict(kind="feed", label="JSON feed", input="url", example="https://brand.com/feed.json", note="list of products or {products: [...]}; settings.mapping renames fields"),
           dict(kind="csv", label="CSV upload", input="file", settings={"format": ["template", "shopify", "woocommerce"]}, note="upload through POST /ops/sources/{id}/upload"),
           dict(kind="json", label="JSON / JSON-lines upload", input="file", note="array, {products: [...]}, or scraper catalogue.jsonl"),
           dict(kind="manual", label="Manual", input="none", note="products are added by hand; nothing to sync")]
    out += [dict(kind=f"scraper:{k}", label=f"Scraper: {v['brand']}", input="optional url", example=v["base_url"], note="named scraper from scraper/brands (Shopify)")
            for k, v in named().items()]
    return out


# ---------------------------------------------------------------- one run

FIELDS = ("title", "description", "category", "sku", "url", "price", "compare_at_price", "currency", "images", "variants", "color_options", "available")


def row_hash(r: dict, max_images: int) -> str:
    d = {k: r.get(k) for k in FIELDS}
    d["images"] = list(r.get("images") or [])[:max_images]
    return hashlib.sha256(json.dumps(d, sort_keys=True, default=str, ensure_ascii=False).encode()).hexdigest()


def settings_of(src: BrandSource) -> dict:
    cfg = DEFAULTS | {k: v for k, v in (src.settings or {}).items() if v is not None}
    cfg["max_pages"], cfg["max_products"] = min(int(cfg["max_pages"]), 500), min(int(cfg["max_products"]), catalogue.MAX_ROWS)
    cfg["max_images"] = min(int(cfg["max_images"]), 10)
    return cfg


class Run:
    def __init__(self, job, ctx):
        self.job, self.ctx = job, ctx
        self.run_id = job.payload["run_id"]
        self.errors: list[dict] = []
        self.seen: set[str] = set()
        self.urls: set[str] = set()

    # -- reporting (own short transactions: live counts, survive a failing run)
    def bump(self, **n) -> None:
        with session_scope() as db:
            db.execute(update(IngestionRun).where(IngestionRun.id == self.run_id).values(**{k: getattr(IngestionRun, k) + v for k, v in n.items()}))

    def say(self, msg: str, level: str = "info") -> None:
        msg = jobs.clean(msg)
        with session_scope() as db:
            r = db.get(IngestionRun, self.run_id)
            if r and len(r.log) < 500:
                r.log = [*r.log, f"{utcnow().strftime('%H:%M:%S')} {msg}"]
        self.ctx.log(msg, level)

    def error(self, item, reason: str) -> None:
        reason = jobs.clean(reason)[:300]
        if len(self.errors) < 200:
            self.errors.append({"item": item, "reason": reason})
        self.bump(failed=1)

    def flush_errors(self) -> None:
        with session_scope() as db:
            r = db.get(IngestionRun, self.run_id)
            r.errors = list(self.errors)

    def finish(self, status: str, last: str) -> None:
        with session_scope() as db:
            r = db.get(IngestionRun, self.run_id)
            r.status, r.finished_at, r.errors = status, utcnow(), list(self.errors)
            src = db.get(BrandSource, r.source_id)
            if src:
                src.last_status = last
                if status == "done":
                    src.last_sync_at = r.finished_at

    # -- the work
    def execute(self) -> dict:
        try:
            result = self._run()
        except jobs.Cancelled:
            self.finish("cancelled", "cancelled")
            self.say("cancelled by an operator", "warning")
            raise
        except IngestError as e:
            self.error("run", str(e))
            self.say(f"failed: {e}", "error")
            self.finish("failed", "failed")
            raise ApiError(422, str(e)) from e
        except BaseException as e:
            self.error("run", f"{type(e).__name__}: {e}")
            self.finish("failed", "failed")
            raise
        return result

    def _run(self) -> dict:
        with session_scope() as db:
            r = db.get(IngestionRun, self.run_id)
            if r is None:
                raise IngestError("this run no longer exists")
            src = db.get(BrandSource, r.source_id)
            brand = src.brand
            if not src.enabled:
                raise IngestError("this source is disabled")
            r.status, r.started_at, r.finished_at, r.job_id = "running", utcnow(), None, self.job.id
            for c in ("discovered", "created_count", "updated_count", "unchanged_count", "duplicates", "failed", "images_downloaded", "images_failed"):
                setattr(r, c, 0)
            r.errors, r.log, r.robots = [], [], {}
            src.last_status = "running"
            started, cfg, brand_id, brand_site = r.started_at, settings_of(src), brand.id, brand.website
            src_id = src.id
        self.say(f"started: {src.kind} for {brand.name}")
        robots: dict = {}
        f = Fetcher(cfg["delay_seconds"], self.say, robots, json_kinds_ok=src.kind in JSON_KINDS or src.kind.startswith("scraper:"),
                    images_if_unreadable=bool(cfg["images_if_robots_unreadable"]))
        partial = False
        pages = 0
        try:
            for raw_n, rows in discover(src, r, f, cfg, brand_site):
                pages += 1
                self.ctx.progress(f"reading catalogue (page {pages})", min(.45, .04 * pages), force=True)
                self.bump(discovered=raw_n)
                fresh = self.page(src_id, brand_id, started, cfg, [x for x in rows], raw_n)
                if raw_n and not fresh and pages > 1:
                    self.say("the source repeated products it had already listed; stopping", "warning")
                    break
                if len(self.seen) >= cfg["max_products"]:
                    partial = True
                    self.say(f"stopped at the limit of {cfg['max_products']} products", "warning")
                    break
        finally:
            with session_scope() as db:
                db.get(IngestionRun, self.run_id).robots = robots
        with session_scope() as db:
            discovered = db.get(IngestionRun, self.run_id).discovered
        if discovered == 0:
            raise IngestError("the source returned no products")
        self.mark_missing(src_id, started, complete=not partial and not self.errors_in_rows)
        if cfg["download_images"]:
            self.images(src_id, f, cfg)
        embed_id = self.queue_embedding(brand_id)
        self.flush_errors()
        with session_scope() as db:
            run = db.get(IngestionRun, self.run_id)
            run.embed_job_id = embed_id
            summary = dict(discovered=run.discovered, created=run.created_count, updated=run.updated_count, unchanged=run.unchanged_count,
                           duplicates=run.duplicates, failed=run.failed, images_downloaded=run.images_downloaded, images_failed=run.images_failed,
                           requests=f.requests)
        self.say("done: " + ", ".join(f"{k} {v}" for k, v in summary.items()))
        self.finish("done", "partial" if summary["failed"] else "ok")
        return summary

    errors_in_rows = False

    def page(self, src_id: str, brand_id: str, started, cfg: dict, rows: list, raw_n: int) -> int:
        """Upsert one page. Returns how many products on it were new to this run."""
        good, dup, bad = [], 0, 0
        for n, r in enumerate(rows):
            if r is None:
                self.error(len(self.seen) + n + 1, "unreadable item (missing id, title or link)")
                bad += 1
                continue
            if not r.get("title") or not safe_link(r.get("url")):
                self.error(r.get("source_id"), "missing title or the link is not a valid http(s) address")
                bad += 1
                continue
            key = str(r["source_id"])[:255]
            if key in self.seen or r["url"] in self.urls:
                dup += 1
                continue
            self.seen.add(key)
            self.urls.add(r["url"])
            r["source_id"] = key
            good.append(r)
        if bad:
            self.errors_in_rows = True
        if dup:
            self.bump(duplicates=dup)
        if not good:
            return 0
        ids = [r["source_id"] for r in good]
        with session_scope() as db:
            known = {p.source_id: p for p in db.scalars(select(Product).where(Product.brand_id == brand_id, Product.source_id.in_(ids)))}
            changed = [r for r in good if (known.get(r["source_id"]) is None or known[r["source_id"]].content_hash != row_hash(r, cfg["max_images"]))]
            made, updated = catalogue.upsert(db, brand_id, changed, max_images=cfg["max_images"]) if changed else (0, 0)
            now = utcnow()
            by_id = {r["source_id"]: r for r in good}
            changed_ids = {c["source_id"] for c in changed}
            for p in db.scalars(select(Product).where(Product.brand_id == brand_id, Product.source_id.in_(list(changed_ids)))) if changed_ids else []:
                p.source_ref_id, p.last_seen_at, p.sync_issue = src_id, now, None
                p.content_hash, p.ingest_run_id = row_hash(by_id[p.source_id], cfg["max_images"]), self.run_id
            same = [i for i in ids if i not in changed_ids]
            if same:                                         # seen and unchanged: only the bookkeeping moves; updated_at stays
                db.execute(update(Product).where(Product.brand_id == brand_id, Product.source_id.in_(same)).values(
                    source_ref_id=src_id, last_seen_at=now, sync_issue=None, updated_at=Product.updated_at))
            r = db.get(IngestionRun, self.run_id)
            r.created_count, r.updated_count, r.unchanged_count = r.created_count + made, r.updated_count + updated, r.unchanged_count + len(good) - len(changed)
        self.say(f"page: {len(good)} products ({made} new, {updated} updated, {len(good) - len(changed)} unchanged)" + (f", {bad} unreadable" if bad else ""))
        return len(good)

    def mark_missing(self, src_id: str, started, complete: bool) -> None:
        """A product this source used to list and no longer does is flagged (never deleted: people may have used it)."""
        if not complete:
            self.say("not checking for products missing from the source: the run was partial", "warning")
            return
        with session_scope() as db:
            n = db.execute(update(Product).where(Product.source_ref_id == src_id, or_(Product.last_seen_at.is_(None), Product.last_seen_at < started),
                                                 Product.sync_issue.is_(None)).values(sync_issue="missing_from_source")).rowcount
        if n:
            self.say(f"{n} products are no longer listed by the source (flagged missing_from_source)", "warning")

    def images(self, src_id: str, f: Fetcher, cfg: dict) -> None:
        with session_scope() as db:
            todo = [(i.id, i.source_url) for i in db.scalars(
                select(ProductImage).join(Product).where(Product.source_ref_id == src_id, ProductImage.storage_key.is_(None), ProductImage.source_url.is_not(None),
                                                        or_(ProductImage.error.is_(None), ProductImage.error.like("ingest:%"))).order_by(Product.updated_at.desc(), ProductImage.position))]
        for n, (iid, url) in enumerate(todo):
            self.ctx.progress("downloading images", .5 + .45 * n / max(1, len(todo)), force=True)       # also where a cancel is noticed
            err = key = sha = None
            try:
                body = f.get(url, kind="image", max_mb=get_settings().max_image_mb, accept="image/*")
                key, sha = imaging.store_public(imaging.decode(body, get_settings().max_image_mb), "product")
            except (IngestError, FetchError, ApiError, ValueError, OSError) as e:
                err = "ingest: " + jobs.clean(getattr(e, "message", str(e)))[:250]
            with session_scope() as db:
                im = db.get(ProductImage, iid)
                if im is not None:
                    im.storage_key, im.sha256, im.error = key or im.storage_key, sha or im.sha256, err
            self.bump(**({"images_failed": 1} if err else {"images_downloaded": 1}))
            if err and len([e for e in self.errors if e["item"] == "image"]) < 20:
                self.errors.append({"item": "image", "reason": f"{url[:120]}: {err[8:]}"})
        if todo:
            self.say(f"images: {len(todo)} tried")

    def queue_embedding(self, brand_id: str) -> str | None:
        with session_scope() as db:
            if not db.scalar(select(func.count()).select_from(ProductImage).join(Product).where(Product.brand_id == brand_id, ProductImage.embedding.is_(None),
                                                                                              ProductImage.storage_key.is_not(None))):
                return None
            j = jobs.enqueue(db, "embed_brand", brand_id=brand_id)
            db.flush()
            self.say("queued the embedding job (embed_brand)")
            return j.id


def ingest_source(job, ctx) -> dict:
    """Job handler (registered in tasks.HANDLERS)."""
    return Run(job, ctx).execute()


# ---------------------------------------------------------------- starting a run (API / CLI)

def start_run(db, src: BrandSource, user=None, trigger: str = "manual", input_key: str | None = None) -> tuple[IngestionRun, "jobs.Job"]:
    if src.kind == "manual":
        raise ApiError(409, "A manual source has nothing to sync.")
    if not src.enabled:
        raise ApiError(409, "This source is disabled.")
    if src.kind in UPLOAD_KINDS and not input_key:
        raise ApiError(409, "Upload a file for this source (POST /ops/sources/{id}/upload).")
    run = IngestionRun(source_id=src.id, brand_id=src.brand_id, status="queued", trigger=trigger, input_key=input_key, created_by=user.id if user else None)
    db.add(run)
    db.flush()
    target = src.id if src.kind not in UPLOAD_KINDS else f"{src.id}:{run.id[:8]}"
    j = jobs.enqueue(db, "ingest_source", brand_id=src.brand_id, user=user, payload={"run_id": run.id}, target=target)
    if (j.payload or {}).get("run_id") != run.id:            # an identical run was already waiting: report that one
        db.delete(run)
        db.flush()
        run = db.get(IngestionRun, j.payload["run_id"])
    else:
        run.job_id = j.id
    return run, j


def schedule_due(db) -> list[str]:
    """Authorised periodic sync: start a run for every enabled network source whose `interval_hours` has passed since its last run and that has
    nothing queued or running. Called by the worker about once a minute. Returns the run ids started."""
    from datetime import timedelta
    started = []
    for src in db.scalars(select(BrandSource).where(BrandSource.enabled.is_(True), BrandSource.kind.not_in(("manual",) + UPLOAD_KINDS))):
        hours = (src.settings or {}).get("interval_hours")
        if not hours:
            continue
        last = db.scalar(select(IngestionRun).where(IngestionRun.source_id == src.id).order_by(IngestionRun.created_at.desc()).limit(1))
        if last and (last.status in ("queued", "running") or last.created_at > utcnow() - timedelta(hours=float(hours))):
            continue
        run, _ = start_run(db, src, None, "schedule")
        started.append(run.id)
    return started
