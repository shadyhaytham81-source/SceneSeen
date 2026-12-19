"""
scraper/adapters.py
-------------------
Pure conversion functions used by the platform's Brand Data Hub (backend/services/ingest.py): raw shop data in, neutral catalogue
rows out. No network here: the platform fetches through its SSRF-safe, rate-limited, robots-aware client and hands the data in.

Neutral row (what backend.services.catalogue.upsert takes):
    source_id, title, description, category, sku, url, price, compare_at_price, currency, images, variants, color_options, available
"""

from __future__ import annotations

import html
import re
from typing import Any
from urllib.parse import urljoin

from .shopify import shopify_product


def _num(v: Any) -> float | None:
    try:
        x = float(str(v).replace(",", "")) if v not in (None, "") else None
    except ValueError:
        return None
    return x if x is not None and 0 <= x < 1e9 else None


def _plain(raw: str | None, n: int = 4000) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]{0,500}>", " ", raw or ""))).strip()[:n]


# ───────────────────────── Shopify ─────────────────────────

def shopify_row(raw: dict, base_url: str, brand: str = "", currency: str = "") -> dict | None:
    """One /products.json entry. Handle and id are required; the product link is built from the shop address and handle."""
    if not raw.get("id") or not raw.get("handle") or not raw.get("title"):
        return None
    p = shopify_product(raw, f"{base_url.rstrip('/')}/products/{raw['handle']}", brand, currency)
    names = {i: str(o.get("name", "")).lower() for i, o in enumerate(raw.get("options") or [], 1)}
    colour_opt = next((i for i, n in names.items() if "colo" in n), None)
    size_opt = next((i for i, n in names.items() if n == "size"), None)
    variants, colours = [], []
    for v in raw.get("variants") or []:
        title = str(v.get("title") or "")
        col = v.get(f"option{colour_opt}") if colour_opt else None
        if col and col not in colours:
            colours.append(col)
        if title and title != "Default Title":
            variants.append(dict(name=title[:200], sku=(v.get("sku") or None), color=col, size=v.get(f"option{size_opt}") if size_opt else None,
                                 price=_num(v.get("price"))))
    first_sku = next((v.get("sku") for v in raw.get("variants") or [] if v.get("sku")), None)
    return dict(source_id=str(p.product_id), title=p.name, description=p.description, category=p.product_type or p.category or "", sku=first_sku,
                url=p.url, price=p.price, compare_at_price=p.compare_at_price, currency=currency or "EGP", images=list(p.image_urls), variants=variants,
                color_options=colours, available=bool(p.available), handle=p.handle)


# ───────────────────────── WooCommerce Store API ─────────────────────────

def woo_row(item: dict, base_url: str, default_currency: str = "") -> dict | None:
    """One item of GET /wp-json/wc/store/v1/products (public, no key needed)."""
    if not item.get("id") or not item.get("name"):
        return None
    link = item.get("permalink") or (urljoin(base_url.rstrip("/") + "/", f"?p={item['id']}"))
    pr = item.get("prices") or {}
    minor = int(pr.get("currency_minor_unit", 2) or 0)

    def money(v):
        x = _num(v)
        return None if x is None else round(x / (10 ** minor), 2)
    price, regular = money(pr.get("price")), money(pr.get("regular_price"))
    colours = []
    for a in item.get("attributes") or []:
        if "colo" in str(a.get("name", "")).lower():
            colours += [t.get("name") for t in a.get("terms") or [] if t.get("name")]
    cats = item.get("categories") or []
    return dict(source_id=str(item["id"]), title=html.unescape(item["name"]), description=_plain(item.get("description") or item.get("short_description")),
                category=html.unescape((cats[0].get("name") if cats else "") or ""), sku=item.get("sku") or None, url=link, price=price,
                compare_at_price=regular if regular and price is not None and regular > price else None,
                currency=(pr.get("currency_code") or default_currency or "EGP")[:3].upper(),
                images=[i["src"] for i in item.get("images") or [] if i.get("src")], variants=[], color_options=colours,
                available=bool(item.get("is_in_stock", True)), handle=item.get("slug"))


# ───────────────────────── generic JSON feed ─────────────────────────

FEED_KEYS = {"source_id": ("id", "product_id", "sku", "handle"), "title": ("title", "name"), "description": ("description", "body", "body_html"),
             "category": ("category", "product_type", "type"), "sku": ("sku",), "url": ("url", "link", "product_url", "permalink"),
             "price": ("price", "sale_price"), "compare_at_price": ("compare_at_price", "regular_price", "old_price"), "currency": ("currency", "currency_code"),
             "images": ("images", "image_urls", "image_url", "image", "image_link"), "colors": ("colors", "colours", "color", "colour"),
             "available": ("available", "in_stock", "is_in_stock")}


def feed_row(item: dict, mapping: dict | None = None, default_currency: str = "") -> dict | None:
    """One entry of a generic JSON feed. `mapping` ({field: key in the feed}) overrides the usual names."""
    if not isinstance(item, dict):
        return None
    m = mapping or {}

    def get(field):
        for k in ([m[field]] if m.get(field) else []) + list(FEED_KEYS[field]):
            if item.get(k) not in (None, ""):
                return item[k]
        return None
    sid, title, url = get("source_id"), get("title"), get("url")
    if sid is None or not title or not url:
        return None
    imgs = get("images") or []
    imgs = [imgs] if isinstance(imgs, str) else imgs
    imgs = [i.get("src") or i.get("url") if isinstance(i, dict) else i for i in imgs]
    cols = get("colors") or []
    cols = [c.strip() for c in cols.split(",")] if isinstance(cols, str) else [str(c) for c in cols]
    avail = get("available")
    return dict(source_id=str(sid), title=str(title)[:300], description=_plain(str(get("description") or "")), category=str(get("category") or ""),
                sku=str(get("sku")) if get("sku") else None, url=str(url), price=_num(get("price")), compare_at_price=_num(get("compare_at_price")),
                currency=str(get("currency") or default_currency or "EGP")[:3].upper(), images=[str(i) for i in imgs if i], variants=[], color_options=cols,
                available=True if avail is None else str(avail).lower() not in ("0", "false", "no", "out of stock", "outofstock"))


# ───────────────────────── named scrapers ─────────────────────────

def named() -> dict[str, dict]:
    """The brand scrapers in scraper/brands/, by name: {name: {brand, base_url, currency, delay, module}}. All are Shopify stores."""
    from .brands import inyourshoe, novencci, ystudios
    return {k: dict(brand=m.BRAND_NAME, base_url=m.BASE_URL, currency=m.CURRENCY, delay=1.2, platform="shopify", module=m.__name__)
            for k, m in (("inyourshoe", inyourshoe), ("novencci", novencci), ("ystudios", ystudios))}
