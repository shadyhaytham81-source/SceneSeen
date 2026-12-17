"""Scrape one brand from brands.csv (Shopify and WooCommerce stores).

    python -m scraper.run mamzi --test       first 10 products
    python -m scraper.run mamzi              full catalogue; run again to resume
    python -m scraper.run mamzi --refresh    ask the store for its product list again
    python -m scraper.run mamzi --reprice    apply a new exchange rate from brands.csv to the saved products
    python -m scraper.run --list             every brand and its status

Only brands whose status in brands.csv is `approved` or `done` can be scraped: the team approves a store before we contact it.
Prices keep the store's own currency (`price`, `currency`); `price_egp` is what the app shows.
"""
from __future__ import annotations

import argparse
import csv
import json
import logging
import sys
from pathlib import Path

from .base import Product, write_csv
from .shopify import ShopifyScraper
from .woocommerce import WooCommerceScraper

PLATFORMS = {"shopify": ShopifyScraper, "woocommerce": WooCommerceScraper}
BRANDS_FILE = Path(__file__).with_name("brands.csv")
OUTPUT = Path(__file__).with_name("output")


def load_brands(file: Path = BRANDS_FILE) -> dict[str, dict]:
    with file.open(encoding="utf-8", newline="") as fh:
        return {row["slug"]: row for row in csv.DictReader(fh)}


def egp_rate(brand: dict) -> float | None:
    """EGP for one unit of the store's currency; None when we do not know it."""
    return 1.0 if brand.get("currency") == "EGP" else float(brand.get("egp_rate") or 0) or None


def reprice(brand: dict, output: Path) -> int:
    """Set the currency, rate and EGP price of every saved product. Does not contact the store."""
    folder, rate = output / brand["slug"], egp_rate(brand)
    products = [json.loads(line) for line in (folder / "catalogue.jsonl").read_text(encoding="utf-8").splitlines()]
    for p in products:
        p["currency"], p["egp_rate"] = brand.get("currency") or "", rate
        p["price_egp"] = round(p["price"] * rate, 2) if rate and p["price"] is not None else None
    tmp = folder / "catalogue.tmp"
    tmp.write_text("".join(json.dumps(p, ensure_ascii=False) + "\n" for p in products), encoding="utf-8")
    tmp.replace(folder / "catalogue.jsonl")
    write_csv([Product(**p) for p in products], folder / "catalogue.csv")
    return len(products)


def scrape(brand: dict, output: Path, *, limit: int | None = None, images: bool = True, refresh: bool = False,
           max_pages: int = 3) -> dict:
    if brand["status"] not in ("approved", "done"):
        raise SystemExit(f"{brand['name']} is '{brand['status']}' in brands.csv. Set it to 'approved' once the team agrees.")
    if brand["platform"] not in PLATFORMS:
        raise SystemExit(f"{brand['name']}: no scraper for this kind of store ({brand['platform']}).")
    if limit is None and not (brand.get("currency") and egp_rate(brand)):      # the store's list has no currency
        raise SystemExit(f"{brand['name']}: check a product page, then set `currency` (and `egp_rate` if it is not EGP) "
                         "in brands.csv. The app shows every price in EGP.")
    scraper = PLATFORMS[brand["platform"]](
        brand["name"], brand["website"], brand.get("currency") or "", page_delay=float(brand.get("page_delay") or 65),
        source_dir=output / brand["slug"] / "source", refresh_source=refresh, max_products=limit,
        max_pages=max_pages if brand["platform"] == "shopify" else None,   # stores refuse a 4th page in one visit (429)
        image_workers=6 if brand["platform"] == "shopify" else 2,     # others serve photos from their own site
        photos_per_product=4, sellable_only=True,
        **({"categories": brand.get("categories") or ""} if brand["platform"] == "woocommerce" else {}),
    )
    summary = scraper.run(output, limit=limit, download_images_flag=images, delay=0.1)
    reprice(brand, output)
    (output / brand["slug"] / "last_run_summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False))
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Scrape one brand listed in scraper/brands.csv.")
    parser.add_argument("slug", nargs="?")
    parser.add_argument("--list", action="store_true", help="show every brand and its status")
    size = parser.add_mutually_exclusive_group()
    size.add_argument("--test", action="store_true", help="first 10 products")
    size.add_argument("--limit", type=int, metavar="N", help="first N products")
    parser.add_argument("--max-pages", type=int, default=3, metavar="N",
                        help="last list page to ask for; come back an hour or more later with 6, then 9 (default 3)")
    parser.add_argument("--no-images", action="store_true")
    parser.add_argument("--refresh", action="store_true", help="do not reuse the saved product list")
    parser.add_argument("--reprice", action="store_true", help="only recalculate the saved EGP prices")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--log-level", default="INFO", choices=["DEBUG", "INFO", "WARNING", "ERROR"])
    args = parser.parse_args()
    logging.basicConfig(level=args.log_level, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")

    brands = load_brands()
    if args.list:
        for b in brands.values():
            print(f"{b['status']:<10} {b['slug']:<26} {b['platform']:<9} {b['website']}")
        return
    if args.slug not in brands:
        sys.exit(f"'{args.slug}' is not in {BRANDS_FILE.name}. Use --list to see the brands.")
    if args.reprice:
        print(f"{args.slug}: {reprice(brands[args.slug], args.output)} products repriced. Rebuild the index and upload it.")
        return
    s = scrape(brands[args.slug], args.output, limit=10 if args.test else args.limit, images=not args.no_images,
               refresh=args.refresh, max_pages=args.max_pages)
    print(f"\n{s['brand']}: {s['scraped_this_run']} new, {s['failed_this_run']} failed, {s['total_in_jsonl']} saved in total")


if __name__ == "__main__":
    main()
