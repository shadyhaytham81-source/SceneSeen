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
