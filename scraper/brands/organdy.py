"""
scraper/brands/organdy.py
----------------------------
Scraper for https://organdyshop.com  (Shopify store).
Currency: EGP (Egyptian Pounds — prices shown on the site).

Usage:
    python -m scraper.brands.organdy              # full catalogue
    python -m scraper.brands.organdy --test       # 10-product test
    python -m scraper.brands.organdy --limit 50   # custom limit
    python -m scraper.brands.organdy --no-images  # skip image downloads
    python -m scraper.brands.organdy --refresh    # re-fetch cached /products.json pages
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Iterator

import requests

from scraper.base import (
    Product,
    _CONTENT_EXT,
    _VALID_IMG_EXTS,
    _existing_image,
    _url_to_filename,
    make_session,
)
from scraper.shopify import ShopifyScraper

BRAND_NAME = "ORGANDY"
BASE_URL   = "https://organdyshop.com"
CURRENCY   = "EGP"


class OrgandyScraper(ShopifyScraper):
    """
    ShopifyScraper with:
    1. Per-page JSON caching under <output>/organdy/source/ and conservative
       page_delay=65.0 (organdyshop.com rate-limits /products.json?limit=250
       above ~2 requests per ~60-90s).
    2. Concurrent cdn.shopify.com image downloading (with per-thread sessions
       keeping _stop_if_refused active) for fast, resumable catalogue runs.
    """

    def __init__(
        self,
        brand_name: str,
        base_url: str,
        currency: str = "",
        page_delay: float = 65.0,
        source_dir: Path | None = None,
        refresh_source: bool = False,
        max_products: int | None = None,
        image_workers: int = 6,
    ):
        super().__init__(
            brand_name=brand_name,
            base_url=base_url,
            currency=currency,
            page_delay=page_delay,
        )
        self._source_dir = Path(source_dir) if source_dir else None
        self._refresh_source = refresh_source
        self._max_products = max_products
        self._image_workers = max(1, image_workers)
        self._images_dir: Path | None = None
        self._seen_ids: set[str] = set()
        self._user_agent: str | None = None
        self._thread_local = threading.local()
        self._executor: ThreadPoolExecutor | None = None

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
        except SystemExit:
            raise
        except Exception as exc:
            logger.warning("  ✗ image download failed for %s: %s", url, exc)

    def parse_product(self, url: str, session: requests.Session) -> Product | None:
        product = super().parse_product(url, session)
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
            for fut in futures:
                fut.result()
        return product

    def run(
        self,
        output_dir: Path,
        *,
        limit: int | None = None,
        download_images_flag: bool = True,
        delay: float = 0.1,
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
        self._images_dir = (brand_dir / "images") if download_images_flag else None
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

    def _iter_raw_products(self, session: requests.Session) -> Iterator[dict]:
        """Paginate /products.json, caching each page locally so resumes never re-hit fetched pages."""
        page = 1
        yielded = 0
        while True:
            cache_path = self._source_dir / f"page_{page}.json" if self._source_dir else None
            data = None
            fetched_from_network = False

            if cache_path and cache_path.exists() and not self._refresh_source:
                try:
                    data = json.loads(cache_path.read_text(encoding="utf-8"))
                    logger.debug("  Page %d ← cached (%s)", page, cache_path.name)
                except Exception:
                    data = None

            if data is None:
                url = f"{self._base_url}/products.json?limit=250&page={page}"
                try:
                    resp = session.get(url, timeout=session._default_timeout)
                    resp.raise_for_status()
                    data = resp.json()
                    fetched_from_network = True
                except Exception as exc:
                    logger.error("Failed fetching page %d: %s", page, exc)
                    break

                if cache_path:
                    cache_path.parent.mkdir(parents=True, exist_ok=True)
                    tmp_path = cache_path.with_suffix(".json.tmp")
                    tmp_path.write_text(resp.text, encoding="utf-8")
                    tmp_path.replace(cache_path)

            products = data.get("products", [])
            if not products:
                break

            logger.debug("  Page %d → %d products", page, len(products))
            for raw in products:
                yield raw
                yielded += 1
                if self._max_products is not None and yielded >= self._max_products:
                    return

            if len(products) < 250:
                break
            page += 1
            if fetched_from_network:
                time.sleep(self._page_delay)


logger = logging.getLogger(__name__)


def build_scraper(
    source_dir: Path | None = None,
    refresh_source: bool = False,
    max_products: int | None = None,
) -> OrgandyScraper:
    return OrgandyScraper(
        brand_name=BRAND_NAME,
        base_url=BASE_URL,
        currency=CURRENCY,
        page_delay=65.0,   # organdyshop.com enforces a ~2-request-per-minute window on /products.json?limit=250
        source_dir=source_dir,
        refresh_source=refresh_source,
        max_products=max_products,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Scrape the ORGANDY catalogue.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--test",  action="store_true", help="Quick 10-product test run")
    group.add_argument("--limit", type=int, metavar="N",  help="Scrape first N products")
    parser.add_argument("--no-images", action="store_true", help="Skip image downloads")
    parser.add_argument(
        "--refresh", action="store_true",
        help="Re-fetch /products.json pages instead of reading cached source/page_*.json",
    )
    parser.add_argument(
        "--output", default="scraper/output",
        help="Root output directory (default: scraper/output)",
    )
    parser.add_argument(
        "--log-level", default="INFO",
        choices=["DEBUG", "INFO", "WARNING", "ERROR"],
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=getattr(logging, args.log_level),
        format="%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%H:%M:%S",
    )

    limit = 10 if args.test else args.limit  # None → full catalogue

    # Resolve output dir relative to the repo root
    repo_root = Path(__file__).resolve().parent.parent.parent
    output_dir = repo_root / args.output
    source_dir = output_dir / "organdy" / "source"

    scraper = build_scraper(
        source_dir=source_dir,
        refresh_source=args.refresh,
        max_products=limit,
    )
    summary = scraper.run(
        output_dir=output_dir,
        limit=limit,
        download_images_flag=not args.no_images,
        delay=0.1,
    )

    print("\n" + "═" * 60)
    print("  SCRAPE SUMMARY — ORGANDY")
    print("═" * 60)
    print(f"  Total products in catalogue : {summary['total_in_catalogue']}")
    print(f"  Processed this run          : {summary['processed_this_run']}")
    print(f"  Scraped (new) this run      : {summary['scraped_this_run']}")
    print(f"  Failed this run             : {summary['failed_this_run']}")
    print(f"  Total records in JSONL      : {summary['total_in_jsonl']}")
    print(f"  JSONL output                : {summary['jsonl_path']}")
    print(f"  CSV  output                 : {summary['csv_path']}")
    print(f"  Images directory            : {summary['images_dir']}")
    if summary["failed_urls"]:
        print(f"\n  ⚠ Failed URLs ({len(summary['failed_urls'])}):")
        for u in summary["failed_urls"]:
            print(f"    - {u}")
    print("═" * 60)

    # Write run summary JSON alongside the catalogue
    brand_dir = Path(summary["jsonl_path"]).parent
    summary_path = brand_dir / "last_run_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2, ensure_ascii=False))
    print(f"  Run summary saved to        : {summary_path}")
    print("═" * 60 + "\n")


if __name__ == "__main__":
    main()
