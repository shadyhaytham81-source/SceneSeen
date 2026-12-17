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
from pathlib import Path

from scraper.shopify import ShopifyScraper

BRAND_NAME = "ORGANDY"
BASE_URL   = "https://organdyshop.com"
CURRENCY   = "EGP"


logger = logging.getLogger(__name__)


def build_scraper(
    source_dir: Path | None = None,
    refresh_source: bool = False,
    max_products: int | None = None,
) -> ShopifyScraper:
    return ShopifyScraper(
        brand_name=BRAND_NAME,
        base_url=BASE_URL,
        currency=CURRENCY,
        page_delay=65.0,   # organdyshop.com enforces a ~2-request-per-minute window on /products.json?limit=250
        source_dir=source_dir,
        refresh_source=refresh_source,
        max_products=max_products,
        image_workers=6,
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
