"""WooCommerce stores, read from the public Store API (/wp-json/wc/store/v1/products; no login).

Each product is turned into the shape of a Shopify one, so saved pages, pacing, photo download and filters are shared.
"""
from __future__ import annotations

import html
import re
from pathlib import Path

import requests

from .shopify import ShopifyScraper

PHOTO_WIDTH = 1200


def _photo(image: dict) -> str:
    """The smallest size that is still PHOTO_WIDTH wide; originals can be many MB."""
    sizes = [(int(w), url) for url, w in re.findall(r"(https?://\S+)\s+(\d+)w", image.get("srcset") or "")]
    return min((s for s in sizes if s[0] >= PHOTO_WIDTH), default=(0, image["src"]))[1]


def to_shopify(p: dict) -> dict:
    price = p.get("prices") or {}
    unit = 10 ** int(price.get("currency_minor_unit") or 0)
    amount = lambda key: f"{int(price[key]) / unit:.2f}" if price.get(key) else None
    slug = p.get("slug") or ""
    on_sale = p.get("on_sale") and price.get("regular_price") != price.get("price")
    names = lambda key: [html.unescape(x["name"]) for x in p.get(key) or []]
    return {
        "id": p["id"], "title": html.unescape(p.get("name") or ""), "url": p.get("permalink"),
        "handle": slug if slug.isascii() and "%" not in slug and len(slug) <= 120 else str(p["id"]),       # a folder name
        "body_html": p.get("description") or p.get("short_description") or "",
        "product_type": " / ".join(names("categories")), "tags": names("categories") + names("tags"),
        "variants": [{"id": p["id"], "price": amount("price"), "sku": p.get("sku") or "", "available": bool(p.get("is_in_stock")),
                      "compare_at_price": amount("regular_price") if on_sale else None}],
        "options": [{"name": a["name"], "values": [t["name"] for t in a.get("terms") or []]} for a in p.get("attributes") or []],
        "images": [{"src": _photo(i)} for i in p.get("images") or [] if i.get("src")],
        "currency": price.get("currency_code"),
    }


class WooCommerceScraper(ShopifyScraper):
    page_size = 100                                                          # the most the Store API gives

    def __init__(self, *args, categories: str = "", **kwargs):
        """categories: ids joined by commas (see /wp-json/wc/store/v1/products/categories); empty = the whole store."""
        super().__init__(*args, **kwargs)
        self._categories = categories

    def _page_url(self, page: int) -> str:
        only = f"&category={self._categories}" if self._categories else ""
        return f"{self._base_url}/wp-json/wc/store/v1/products?per_page={self.page_size}&page={page}{only}"

    def _page_file(self, page: int) -> Path | None:
        """Pages of different categories must not be mistaken for each other."""
        file = super()._page_file(page)
        return file.with_name(f"cat_{self._categories.replace(',', '_')}_{file.name}") if file and self._categories else file

    def _read_page(self, resp: requests.Response) -> list[dict]:
        products = [to_shopify(p) for p in resp.json()]
        other = {p["currency"] for p in products} - {self._currency, None}
        if self._currency and other:
            raise ValueError(f"prices are in {', '.join(other)}, but brands.csv says {self._currency}")
        return products
