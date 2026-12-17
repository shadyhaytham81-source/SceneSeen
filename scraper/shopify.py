"""
scraper/shopify.py
------------------
Generic Shopify-powered brand scraper.
Reads /products.json (no auth needed; public Shopify API).

Usage for any Shopify store:
    scraper = ShopifyScraper(
        brand_name="My Brand",
        base_url="https://example.myshopify.com",
        currency="EGP",           # optional, falls back to price string
    )
    scraper.run(Path("data/catalogues"), limit=10)
"""

from __future__ import annotations

import html
import json
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Iterator

import requests

from .base import _CONTENT_EXT, _VALID_IMG_EXTS, BrandScraper, Product, _existing_image, _url_to_filename, make_session

_OFFLINE = (requests.ConnectionError, requests.Timeout)
logger = logging.getLogger(__name__)


def _strip_html(raw_html: str | None) -> str:
    """Remove HTML tags and decode entities, return clean plain text."""
    if not raw_html:
        return ""
    text = re.sub(r"<[^>]+>", " ", raw_html)
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _sellable(raw: dict) -> bool:
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    variants = raw.get("variants") or []
    return (bool(raw.get("images")) and any(v.get("available") for v in variants) and max((float(v.get("price") or 0) for v in variants), default=0) > 1
            and not load_taxonomy().describe_product(raw.get("title") or "", raw.get("product_type") or "").kids)


def _knows_type(name: str) -> bool:
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    return load_taxonomy().describe_product(name).product_type is not None


def _type_from_tags(tags: list[str]) -> str:
    """The one tag that names a kind of clothing, for shops whose products are only called "Fadila"."""
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    found: dict[str, str] = {}
    for tag in tags:
        info = load_taxonomy().describe_product("", tag)
        if info.product_type and info.product_type != "set":
            found.setdefault(info.product_type, tag)
    if set(found) == {"trousers", "jeans"}:
        return found["jeans"]
    if len(found) > 1:                                  # "Bottoms" next to "Skirts": the clearer tag wins
        found = {t: tag for t, tag in found.items() if tag.lower() not in ("bottoms", "tops", "denim")}
    return next(iter(found.values())) if len(found) == 1 else ""


class ShopifyScraper(BrandScraper):
    """
    Works with any public Shopify store.
    Pagination: /products.json?limit=250&page=N (stops when empty page returned).
    """

    def __init__(
        self,
        brand_name: str,
        base_url: str,
        currency: str = "",
        page_delay: float = 8.0,
        source_dir: Path | None = None,       # keep each catalogue page here, so a resumed run never asks for it again
        refresh_source: bool = False,         # ask the store again instead of reading source_dir
        max_products: int | None = None,      # stop paging once this many products are listed
        max_pages: int | None = None,         # never ask the store for a list page after this one
        image_workers: int = 1,               # photos downloaded at once (6 is proven on ORGANDY)
        photos_per_product: int = 0,          # at most this many photos, spread over the product's colours (0 = all)
        sellable_only: bool = False,          # skip products that are out of stock, free, or for kids, or have no photo
    ):
        self._brand_name = brand_name.strip()
        self._base_url = base_url.rstrip("/")
        self._currency = currency
        self._page_delay = page_delay
        self._source_dir = Path(source_dir) if source_dir else None
        self._refresh_source = refresh_source
        self._max_products = max_products
        self._max_pages = max_pages
        self._image_workers = max(1, image_workers)
        self._photos_per_product = photos_per_product
        self._sellable_only = sellable_only
        self._images_dir: Path | None = None
        self._executor: ThreadPoolExecutor | None = None
        self._seen_ids: set[str] = set()
        self._user_agent: str | None = None
        self._thread_local = threading.local()
        self._offline_in_a_row = 0

    @property
    def brand_name(self) -> str:
        return self._brand_name

    # ── catalogue fetch ──────────────────────────────────────────

    def _iter_raw_products(
        self, session: requests.Session
    ) -> Iterator[dict]:
        """Paginate /products.json and yield raw product dicts. A page that cannot be read ends the run:
        carrying on would save part of a catalogue as if it were all of it."""
        page, listed, listed_all, asked_store = 1, 0, 0, False
        while True:
            products = self._cached_page(page)
            if products is None:
                if self._max_pages and page > self._max_pages:
                    logger.warning("%s lists more than %d products; only those were read.", self._brand_name, listed_all)
                    return
                if asked_store:
                    time.sleep(self._page_delay)
                products, asked_store = self._fetch_page(page, session), True
            logger.debug("  Page %d → %d products", page, len(products))
            listed_all += len(products)
            for raw in products:
                if self._sellable_only and not _sellable(raw):
                    continue
                yield raw
                listed += 1
                if self._max_products and listed >= self._max_products:
                    return
            if len(products) < self.page_size:   # last page
                return
            page += 1

    page_size = 250

    def _page_url(self, page: int) -> str:
        return f"{self._base_url}/products.json?limit={self.page_size}&page={page}"

    def _read_page(self, resp: requests.Response) -> list[dict]:
        return resp.json()["products"]

    def _page_file(self, page: int) -> Path | None:
        return self._source_dir / f"page_{page}.json" if self._source_dir else None

    def _cached_page(self, page: int) -> list[dict] | None:
        file = self._page_file(page)
        if self._refresh_source or not file or not file.exists():
            return None
        try:
            return json.loads(file.read_text(encoding="utf-8"))["products"]
        except (json.JSONDecodeError, KeyError):
            return None

    def _fetch_page(self, page: int, session: requests.Session) -> list[dict]:
        try:
            resp = session.get(self._page_url(page), timeout=session._default_timeout)
            resp.raise_for_status()
            products = self._read_page(resp)
        except Exception as exc:
            raise SystemExit(f"Stopped: could not read catalogue page {page} of {self._base_url} ({exc}).") from exc
        if file := self._page_file(page):
            file.parent.mkdir(parents=True, exist_ok=True)
            tmp = file.with_suffix(".tmp")
            tmp.write_text(json.dumps({"products": products}, ensure_ascii=False), encoding="utf-8")
            tmp.replace(file)
        return products

    def fetch_product_urls(self, session: requests.Session) -> list[str]:
        """
        Return synthetic product-page URLs derived from handles.
        We actually parse directly from the JSON API so fetch_product_urls
        is used only for the base-class URL-list interface.
        The real data is in _raw_products (populated as a side effect).
        """
        self._raw_products: dict[str, dict] = {}
        urls: list[str] = []
        for raw in self._iter_raw_products(session):
            handle = raw.get("handle", "")
            url = raw.get("url") or f"{self._base_url}/products/{handle}"
            self._raw_products[url] = raw
            urls.append(url)
        return urls

    # ── product parsing ──────────────────────────────────────────

    def parse_product(self, url: str, session: requests.Session) -> Product | None:
        """Parse a product from the already-fetched raw JSON dict."""
        raw = self._raw_products.get(url)
        if raw is None:
            logger.warning("No cached raw for URL %s — skipping.", url)
            return None

        product = self._raw_to_product(raw, url)
        if self._photos_per_product:
            from sceneseen.commercial.matching import _spread

            product.image_urls = [u for _, u in _spread(product.image_urls, self._photos_per_product)]
        if (
            product is not None
            and self._images_dir is not None
            and self._executor is not None
            and str(product.product_id or "") not in self._seen_ids
            and product.image_urls
        ):
            brand_slug = re.sub(r"[^\w\-]", "_", (product.brand or "unknown").lower())
            dest = self._images_dir / brand_slug / (product.handle or product.product_id or "unknown")
            dest.mkdir(parents=True, exist_ok=True)
            futures = [
                self._executor.submit(self._download_one_image, dest, img_url, idx)
                for idx, img_url in enumerate(product.image_urls)
            ]
            try:
                for fut in futures:
                    fut.result()
            except _OFFLINE as exc:                  # not saved, so the next run tries this product again
                self._offline_in_a_row += 1
                if self._offline_in_a_row >= 3:
                    raise SystemExit("Stopped: the internet connection seems to be down. Run again to continue.") from exc
                raise
            self._offline_in_a_row = 0
        return product

    # ── photos, several at once ──────────────────────────────────

    def _get_worker_session(self) -> requests.Session:
        sess = getattr(self._thread_local, "session", None)
        if sess is None:
            sess = make_session(user_agent=self._user_agent)
            self._thread_local.session = sess
        return sess

    def _download_one_image(self, dest: Path, url: str, index: int) -> None:
        filename = _url_to_filename(url, index)
        if _existing_image(dest, filename) is not None:
            return
        sess = self._get_worker_session()
        try:
            resp = sess.get(url, params={"width": 1200}, timeout=sess._default_timeout, stream=True)
            resp.raise_for_status()
            ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            ext = Path(filename).suffix.lower()
            if ext not in _VALID_IMG_EXTS and ctype in _CONTENT_EXT:
                filename = f"{Path(filename).stem}{_CONTENT_EXT[ctype]}"
            filepath = dest / filename
            tmp = filepath.with_suffix(filepath.suffix + ".tmp")
            tmp.write_bytes(resp.content)
            tmp.replace(filepath)
        except (SystemExit, *_OFFLINE):
            raise
        except Exception as exc:
            logger.warning("  ✗ image download failed for %s: %s", url, exc)

    def run(
        self,
        output_dir: Path,
        *,
        limit: int | None = None,
        download_images_flag: bool = True,
        delay: float = 0.5,
        user_agent: str | None = None,
    ) -> dict:
        brand_dir = Path(output_dir) / re.sub(r"[^\w\-]", "_", self.brand_name.lower())
        jsonl_path = brand_dir / "catalogue.jsonl"
        self._seen_ids = set()
        if jsonl_path.exists():
            for line in jsonl_path.read_text(encoding="utf-8").splitlines():
                try:
                    rec = json.loads(line)
                    if rec.get("product_id"):
                        self._seen_ids.add(str(rec["product_id"]))
                except json.JSONDecodeError:
                    pass
        self._images_dir = (brand_dir / "images") if download_images_flag and self._image_workers > 1 else None
        self._user_agent = user_agent

        with ThreadPoolExecutor(max_workers=self._image_workers) as executor:
            self._executor = executor
            try:
                return super().run(
                    output_dir,
                    limit=limit,
                    download_images_flag=download_images_flag,
                    delay=delay,
                    user_agent=user_agent,
                )
            finally:
                self._executor = None

    def _raw_to_product(self, raw: dict, url: str) -> Product:
        # ── basic fields ───────────────────────────────────────
        product_id = str(raw.get("id", ""))
        handle     = raw.get("handle", "")
        name       = raw.get("title", "")
        description = _strip_html(raw.get("body_html", ""))
        product_type = raw.get("product_type", "")
        vendor       = raw.get("vendor", "")
        if not product_type and not _knows_type(name):
            product_type = _type_from_tags(raw.get("tags") or [])
        tags         = raw.get("tags") or []
        published_at = raw.get("published_at", "")
        created_at   = raw.get("created_at", "")
        updated_at   = raw.get("updated_at", "")

        # ── price / availability (from variants) ───────────────
        variants_raw = raw.get("variants") or []
        prices = [
            float(v["price"]) for v in variants_raw
            if v.get("price") not in (None, "")
        ]
        compare_prices = [
            float(v["compare_at_price"])
            for v in variants_raw
            if v.get("compare_at_price") not in (None, "")
        ]
        price            = min(prices) if prices else None
        compare_at_price = min(compare_prices) if compare_prices else None
        available        = any(v.get("available", False) for v in variants_raw)

        # ── structured variants ────────────────────────────────
        variants = [
            {
                "id":               str(v.get("id", "")),
                "title":            v.get("title", ""),
                "sku":              v.get("sku", ""),
                "price":            v.get("price"),
                "compare_at_price": v.get("compare_at_price"),
                "available":        v.get("available", False),
                "option1":          v.get("option1"),
                "option2":          v.get("option2"),
                "option3":          v.get("option3"),
                "grams":            v.get("grams"),
                "position":         v.get("position"),
            }
            for v in variants_raw
        ]

        # ── options (e.g. Size, Color) ─────────────────────────
        options = [
            {"name": o.get("name", ""), "values": o.get("values", [])}
            for o in (raw.get("options") or [])
        ]

        # ── images ────────────────────────────────────────────
        images_raw = raw.get("images") or []
        # Clean CDN URLs: strip query param for a consistent key but keep full URL
        image_urls = [img["src"] for img in images_raw if img.get("src")]
        # Deduplicate while preserving order
        seen_imgs: set[str] = set()
        unique_image_urls: list[str] = []
        for img_url in image_urls:
            base_url_img = re.sub(r"\?.*$", "", img_url)
            if base_url_img not in seen_imgs:
                seen_imgs.add(base_url_img)
                unique_image_urls.append(img_url)

        # ── category: use product_type or fall back to tags ───
        category = product_type or next(
            (t for t in tags if not t[0].isdigit()), ""
        )

        return Product(
            brand=self._brand_name,
            product_id=product_id,
            handle=handle,
            name=name,
            description=description,
            category=category,
            product_type=product_type,
            tags=tags,
            vendor=vendor,
            url=url,
            price=price,
            compare_at_price=compare_at_price,
            currency=self._currency,
            available=available,
            variants=variants,
            options=options,
            image_urls=unique_image_urls,
            local_images=[],
            published_at=published_at,
            created_at=created_at,
            updated_at=updated_at,
            raw=raw,
        )
