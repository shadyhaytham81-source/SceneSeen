# Product database: contract for the catalogue team

Written 4 Dec 2026 for the team member who is building the scraped product database. The aim is that his products reach the scanner with **no change to the scanner and no reprocessing of videos**, and that the two of us never build competing databases.

**Status:** his database is not on GitHub yet (no branch on `origin`). Nothing here has been tested against it. When it exists, the first step is to read its schema and map it to the table below; no tables are dropped or rewritten before that.

## How products become searchable today

```
source rows ─► catalogue.upsert()  ─► products / product_images (Postgres)
                                           │
                    worker: embed_brand ◄──┘  downloads each image, embeds it (Marqo FashionCLIP, 512-d),
                                              writes product_images.embedding + embedding_model
                                           │
scanner ──► similar.live() ─► pgvector cosine search over product_images, filtered by sellable()
```

- The scanner never reads a product list of its own. Every scan asks Postgres at that moment, so a product is findable as soon as its image embedding is written (seconds after import with the worker running). Unpublished or archived products disappear the same way.
- Videos store **object** embeddings, not product lists. New products need no video work.
- Every vector carries `embedding_model`. Vectors from another model are never compared. If the model changes, the worker re-embeds by itself.

## Recommended integration: his database is the source, ours is the index

He owns collection (scraping, cleaning, deduplication). The platform keeps its own `products` tables because they also hold things his do not: moderation, brand approval, analytics links, attributed shop redirects, embeddings. One sync step connects the two:

1. **Now, no code needed:** export his data as JSON lines (format below) and upload it in **Control → Brand Data Hub → (brand) → Upload file**, or in **Business → Import** for CSV/XLSX. This is how the 130 IN YOUR SHOE products were loaded.
2. **When his database is stable:** a small read-only adapter, `ingest` source type `database`, that reads his tables with a read-only connection string (an environment variable such as `CATALOGUE_SOURCE_URL`, never committed) and feeds the same `catalogue.upsert`. Re-syncs update by `(brand, source_id)` and never duplicate.

What we will **not** do: point the platform's `DATABASE_URL` at his database and let both apps migrate the same tables. Two migration histories on one schema break both.

If the team decides instead that his database *becomes* the platform database, that is a schema merge. It needs a written plan and a backup first, and both of you must approve it.

## Fields

One JSON object per line. Required fields are in bold.

| Field | Type | Notes |
|---|---|---|
| **`product_id`** | string | Stable id inside the brand's store. Re-imports update by this. Never reuse it for another product. |
| **`name`** | string | Product title. |
| **`url`** | string | `https://` product page. This is what the Shop button opens (through our attributed redirect). |
| **`image_urls`** | string[] | At least one public `https://` image, front-facing product photo first. We use up to 4. Products without a downloadable image are never searchable. |
| `price` | number or string | In `currency`. |
| `compare_at_price` | number | Original price when on sale. |
| `currency` | string | ISO code, default `EGP`. |
| `product_type` / `category` | string | The shop's own words, e.g. "Corduroy Jackets". We map them to our taxonomy (`product_type`, `umbrella`); unknown words leave the type empty, which only weakens category filtering. |
| `description` | string | HTML allowed; it is stripped. |
| `available` | bool | Default true. Unavailable products stay visible but are marked. |
| `options` | `[{name, values[]}]` | A "Color"/"Colour" option feeds colour matching. |
| `local_images` | string[] | Paths to already-downloaded images, only for imports from disk. |

Brand: one file is imported **into one brand** (chosen in Control). Imported brands are marked *imported* and never shown as partners.

Example line:
```json
{"product_id":"8123","name":"Havan Corduroy Puffer Jacket","url":"https://store.example/products/havan","image_urls":["https://cdn.example/havan-1.jpg"],"price":2199,"currency":"EGP","product_type":"Corduroy Jackets","available":true}
```

## Images and embeddings

- **He does not need to compute embeddings.** Our worker downloads and embeds every image (`embed_brand`), so the model can change without touching his data.
- If he does store vectors, they are only usable when they come from **exactly** our model and preprocessing (`openclip/Marqo/marqo-fashionCLIP/pad0.08`, 512-d, L2-normalised). Otherwise we ignore them and embed again.
- Images should be product shots on a plain background, at least 400 px on the short side, served without login or bot protection. We do not bypass Cloudflare or similar.

## When a product is searchable

All of these must be true (`similar.sellable()` and the embedding check):
- at least one image downloaded and embedded with the active model
- product `visible`, moderation `approved`, not archived
- brand visible, its organisation approved
- a valid http(s) link (checked at import)

Brands with the *manual* publication policy need an admin to approve new products first. *Auto* brands publish valid products at once.

## What the scanner returns per Similar product (API contract)

`POST /api/v1/scans` → `detected_items[].similar[]` (and `scene.objects[].similar[]` on known scenes):
```json
{"label":"Similar","similarity":0.43,
 "product":{"id","title","price","compare_at_price","currency","available","category","product_type","umbrella","colors",
            "image_url","brand":{"id","name",...}}}
```
`similarity` is cosine, not a probability. Under 0.40 for scene photos the item shows "No close match yet". Field names here are stable; new fields may be added. The full schema is in `docs/openapi.json`.

## Configuration

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | The platform's own Postgres (with pgvector). Empty = embedded development database under `data/platform/pg`. |
| `CATALOGUE_SOURCE_URL` | *(planned, not built)* read-only connection to his database for the adapter above. |
| `SCENESEEN_DEVICE`, `HF_HOME` | where the models run and where their weights live |

Secrets and connection strings go in `.env` (git-ignored), never in code or in the mobile/web apps.

## Checklist when his database is ready

1. `git fetch`. Read his branch, which must not be `main`, and his schema. Change nothing in it.
2. Map his columns to the table above and write down what is missing (images, links, stable ids).
3. Import a sample of 20 products into a test brand with the dev database. Check the embeddings and do one scan.
4. Then do the full import, or build the read-only adapter.
5. Re-measure `docs/CATALOGUE_INVENTORY.md`.
