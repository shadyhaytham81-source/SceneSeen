# SceneSeen Scraper Notes, Rate-Limit Fix & Playbook

Operational notes from debugging Shopify `HTTP 429` rate limits and adding brand scrapers under `scraper/brands/`.

---

## 1. The `HTTP 429` Incident & Fix (Custom `User-Agent`)

### Symptom
When running `clue.py` against `https://clue.eg` (a public Shopify store), `ShopifyScraper` aborted immediately during `Fetching product list…`:

```text
Stopped: clue.eg refused a request (429).
```

Inspecting the response from `GET /products.json?...` showed Cloudflare/Shopify returning:
- **Status:** `429 Too Many Requests`
- **Header:** `retry-after: 60`
- **Body:** `{"errors": [{"message": "You have sent too many requests. Try again soon.", "extensions": {"code": "TOO_MANY_REQUESTS"}}]}`

### What We Ruled Out
1. **Not the `limit=250` page size:** After waiting 65 seconds past `retry-after: 60`, a single request to `/products.json?limit=50&page=1` still returned `429`.
2. **Not only an IP block:** Switching from Wi-Fi to a mobile hotspot (new IP) still returned `429` on the very first request.
3. **Not `page_delay` between pages:** Page 1 itself returned `429` immediately.

### Root Cause
A custom bot-like `User-Agent` header (`SchoolProjectCatalogueResearch/1.0 (academic fashion catalogue study)`) had been passed to `requests.Session`.
- On `organdyshop.com`, that `User-Agent` returned `429` on the first `/products.json` request.
- On `clue.eg`, `/products.json?limit=5` returned `200` on the first hit, and then every subsequent `/products.json` call carrying that `User-Agent` returned `429` — even after switching IPs and waiting out `retry-after: 60`.

### The Fix
**Do not override `User-Agent` with a custom bot string — use the default `make_session()` headers in `scraper/base.py`.**

- `scraper/base.py` supports an optional `user_agent: str | None = None` on `make_session()` and `BrandScraper.run()`, which defaults to `None` (no `User-Agent` override, matching `bazic.py`, `inyourshoe.py`, `novencci.py`, and `riddle.py`).
- Removing `user_agent=...` from `scraper/brands/clue.py` fixed the issue immediately: `GET /products.json?limit=250&page=1..3` returned `200 OK` (`250 + 250 + 249 = 749` products) and `--test` downloaded all 10 test products with `0` failures.

---

## 2. How to Evaluate & Add a New Shopify Brand Without Triggering Rate Limits

### Step 1 — Survey via Sitemap First (Never Hammer `/products.json`)
Before touching `/products.json` across candidate stores:
1. Fetch `/sitemap.xml` → `/sitemap_products_1.xml` (standard XML sitemap, lightweight).
2. Confirm:
   - The store is Shopify (has `/sitemap_products_*.xml`).
   - Total product count.
   - Product handles are clean garment names (e.g. `fringed-cotton-shirt`) rather than generic IDs (`1`, `product-3`) or non-clothing products.

### Step 2 — Single Metadata Sample Check
On a chosen candidate, make **one** request to `/products.json?limit=5` (using default `make_session()` headers) to check:
- `product_type` and `tags` are populated (SceneSeen's product matcher uses these for garment-type filtering).
- Variant `price` / currency matches the store's currency (e.g. `EGP`).
- Multiple clean product photos exist in `images`.

### Step 3 — Always Run `--test --log-level DEBUG` First
```bash
python -m scraper.brands.<brand> --test --log-level DEBUG
```
- `--log-level DEBUG` shows every `/products.json?limit=250&page=N` response and every `cdn.shopify.com` image download.
- Verify `catalogue.jsonl`, `catalogue.csv`, `last_run_summary.json`, and `images/<brand_slug>/<handle>/` look right before launching the full catalogue.

### Step 4 — Safe Pacing Settings
Two different endpoints are hit during a run:
1. **`<store>/products.json?limit=250&page=N`** (storefront API — strictest rate limit):
   - Use **`page_delay=8.0`**. Even for 750 products, that is only 3 requests (~19s total), so there is no reason to make it faster.
2. **`cdn.shopify.com/...?width=1200`** (Shopify static image CDN — much higher tolerance):
   - `BrandScraper.run(..., delay=0.6)` sleeps `delay * 0.5` (`0.3s`) between images and `delay` (`0.6s`) between products.
   - `delay=0.6` + `page_delay=8.0` is the proven setting used by `bazic.py` (542 products, 0 failures) and `inyourshoe.py` (1,183 products).
   - If a store is extra sensitive, raise `delay` (e.g. `riddle.py` uses `delay=3.0` → `1.5s` between photos).

### Step 5 — If You Hit `403` / `429` / `430` / `503`
- **Never add retry loops.** `_stop_if_refused()` in `scraper/base.py` intentionally stops the run on the first refusal so a soft rate limit doesn't become a longer block.
- Check `--log-level DEBUG` to see which endpoint (`<store>/products.json` vs `cdn.shopify.com`) and which page failed, and inspect the `retry-after` header once.
- When ready, re-run the same command: `catalogue.jsonl` deduplicates by `product_id` and `download_images()` skips files already on disk, so resuming never duplicates work.

---

## 3. Storefront Sliding-Window `429` on `organdyshop.com` (Default `User-Agent`)

### Symptom
Even after keeping the default `make_session()` `User-Agent`, `organdyshop.com` still returned `HTTP 429` during pagination:
- `GET /products.json?limit=250&page=1` → `200 OK`
- `GET /products.json?limit=250&page=2` (after `page_delay=8.0`) → `200 OK`
- `GET /products.json?limit=250&page=3` (after `page_delay=8.0`) → `429 Too Many Requests` (`169` bytes)
- Even with `page_delay=35.0`, `page=1`–`3` succeeded and `page=4` hit `429` (`71s` after `page=2`). Waiting ~70s cleared the window (`200 OK`).

### Root Cause
1. **Tighter storefront `/products.json` bucket:** On `organdyshop.com`, each `limit=250` page is ~1.0–1.3 MB and the store enforces roughly **2 `/products.json?limit=250` requests per ~60–90s window**, much stricter than `bazic.py` or `clue.eg`.
2. **In-memory pagination in `ShopifyScraper`:** `ShopifyScraper.fetch_product_urls()` held all pages in memory until pagination finished and fetched all pages even for `--test` (`limit=10`). Any `429` on `page=3` or `page=4` discarded pages 1–2, forcing the next run to re-fetch from `page=1` and hit `429` again.

### The Fix (`scraper/brands/organdy.py`)
`OrgandyScraper(ShopifyScraper)` solves this without retry loops while keeping `_stop_if_refused()` active on every request:
1. **Atomic per-page JSON cache (`source/page_<N>.json`):** Each fetched `/products.json?limit=250&page=N` response is saved atomically under `scraper/output/organdy/source/` as soon as it returns `200 OK`. Resumed runs load cached pages from disk without hitting `organdyshop.com` again (pass `--refresh` to re-fetch from the network).
2. **Conservative storefront pacing + early limit stop:** `page_delay=65.0` between network page requests, and pagination stops as soon as `max_products` (`--test` / `--limit`) is satisfied so `--test` only touches `page=1`.
3. **Concurrent `cdn.shopify.com` image downloads:** Because `cdn.shopify.com` tolerates normal browser concurrency without rate-limit warnings, `OrgandyScraper` downloads each product's images using 6 worker threads (`image_workers=6`, `delay=0.1`) with per-thread `make_session()` instances (preserving `_stop_if_refused`) and atomic `.tmp` writes. On ORGANDY (908 products, 3,721 images; 846 remaining products completed in 39m30s, ~2.8s/product average vs. ~6–7s/product sequentially), this finished with `0` failures.

---

## 4. Adding a Brand from `brands.csv`

`scraper/brands.csv` lists every brand we use or are considering. A new Shopify or WooCommerce brand needs a row there, not its own file (`categories` limits a WooCommerce store to those category ids, joined by commas):

```bash
python -m scraper.run --list            # every brand and its status
python -m scraper.run mamzi --test      # first 10 products
python -m scraper.run mamzi             # full catalogue; run again to resume
```

- **`status`:** `find_site` (no website yet) → `candidate` → `proposed` → `approved` → `done`. The scraper refuses a store until it is `approved`.
- **`permission`:** `not_asked`, `asked`, `agreed` or `refused`. Scraped catalogues are for internal testing and the demo only.
- **`currency`:** confirmed on a product page, never guessed: `/products.json` gives prices without one. Empty means not checked, and blocks a full run.
- **`egp_rate`, `rate_date`:** EGP for one unit of the store's currency, and when we looked it up. Empty for EGP stores. `catalogue.jsonl` keeps the store's `price` and `currency` and adds `price_egp`, which the app shows. To update: change the rate, run `python -m scraper.run <slug> --reprice`, rebuild the index and upload.
- **`page_delay`:** seconds between product-list pages. Empty means 65: on 2026-12-15 Fabric Tales and Carina refused (429) the third page in a row at 8 s, and ORGANDY did the same earlier. Most stores have one to four pages, so this costs a few minutes at most. Pages already saved are kept.
- The file is in Git, so it never holds phone numbers, emails or contact names.
- Product-list pages are saved in `output/<brand>/source/`, so a resumed run does not ask for them again. Use `--refresh` to get new products. A page that fails ends the run, so a partial catalogue is never mistaken for a full one.
