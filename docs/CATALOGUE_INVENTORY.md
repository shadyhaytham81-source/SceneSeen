# Catalogue inventory

Measured on 4 Dec 2026 from the running development database, not estimated. Active product model: `openclip/Marqo/marqo-fashionCLIP/pad0.08`.

"Searchable" means published, with a stored image, embedded with the active model, and the brand and organisation visible and approved: the products that live Similar search can return.

| Brand | Partner | In the DB | Published | With image | With http(s) link | Embedded (active model) | **Searchable** | Source | Last sync |
|---|---|---|---|---|---|---|---|---|---|
| IN YOUR SHOE | no (imported) | 130 | 130 | 130 | 130 | 130 | **130** | the team's scraper output (JSON lines), uploaded in Control | 4 Dec 00:39 |
| Demo Basics | no (fictional) | 14 | 14 | 14 | 14 | 14 | **14** | demo loader (Pexels photos) | – |
| Demo Atelier | no (fictional) | 11 | 11 | 11 | 11 | 11 | **11** | demo loader (crops of the demo films) | – |
| Studio Kanaba | no (fictional, applied and approved in the acceptance run) | 5 | 4 | 5 | 5 | 5 | **4** | Business import wizard (CSV + photos) | – |
| Novencci | no (imported) | 0 | 0 | 0 | 0 | 0 | **0** | Shopify feed: refused (Cloudflare 429 to automated clients, not worked around) | 3 Dec, failed |
| **Total** | | 160 | 159 | 160 | 160 | 160 | **159** | | |

Studio Kanaba's fifth product was unpublished on purpose during the acceptance test (step E).

## What exists on disk but is not in the platform

| Dataset | Where | Records | State |
|---|---|---|---|
| IN YOUR SHOE scrape | `data/catalogues/in_your_shoe/catalogue.jsonl` | 130 products, 251 images | **all imported** |
| IN YOUR SHOE full store | — | The store lists about 1,183 products (`docs/MATCHING.md`); only 130 were ever saved | **Checked 4 Dec with the SSD connected:** `AI/Datasets/sceneseen-phase0-data/catalogues/in_your_shoe/` holds the same 130-product file (identical bytes) and 257 images. The remaining products were never saved: the original scrape was rate-limited by the store. |
| Phase 1 demo catalogue | SSD `…/sceneseen-phase0-data/demo/catalog.db` | 92 products, 8 brands ("Delta Tech (demo)", "Nile Wear (demo)", …) | **Not imported on purpose:** fictional demo products ("Not a real company") would pollute the real catalogue |
| Novencci, Y Studios | scrapers in `scraper/brands/` | no output on disk | Their stores block automated reading; an export from the brand (Shopify or WooCommerce CSV) goes through Control → Brand Data Hub → upload, or the brand's own import in Business |

## How to add a catalogue without code

- **Control → Brand Data Hub:** create or open a brand, add a source, then sync it or upload a file. Supported: Shopify JSON, WooCommerce, feed URL, CSV, JSON or JSON lines (scraper output).
- **Business → Import:** CSV or XLSX with column mapping and preview, plus photos by SKU or as a zip.
- Both write through `catalogue.upsert` and then queue `embed_brand`. Products become searchable after validation (image and link), embedding and publication. They are retrieved live, with no reprocessing of videos.

Re-measure this table at any time with Control → Product Catalogue (embedding and publication filters), or with the query in `scripts/` used for this table.
