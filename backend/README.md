# SceneSeen app backend

The API the phone app calls: it finds the clothes in a photo and matches them to products. This is separate from `server/`, which is the internal video studio. The endpoints follow SRS section 3.5, and the models follow the class diagram in section 3.9.

## Start it

1. Set up Python once, as in the main [README](../README.md#setup-new-machine) (steps 1–5).
2. Copy `.env.example` to `.env` and fill it in ([details](#supabase-shared-database)).
3. Start the backend. The first start downloads about 1.2 GB of AI models.

```bash
python -m uvicorn backend.main:app --host 0.0.0.0 --port 8100
```

4. Open http://127.0.0.1:8100/health. It should say `"models": "ready"` and `"database": "connected"`.

Tests: `python -m pytest tests/test_backend_stubs.py tests/test_backend_database.py`

## Call it from a phone app

The phone and the computer must be on the same Wi-Fi. Use the computer's Wi-Fi address, such as `http://192.168.1.20:8100`; `localhost` does not work on a phone. Every endpoint can be tried at http://127.0.0.1:8100/docs.

1. `POST /scans` as a form with `image` (the photo, up to 8 MB) and `kind` (`camera` or `screenshot`). It answers with a `scan_id` when the scan is finished.
2. `GET /scans/{scan_id}/results` gives the clothes found (`items`), each with its place in the photo (`box`) and its `matches`.
3. Show `product.image_url`. If it starts with `/`, put the backend's address in front. Add `&width=500` to `cdn.shopify.com` photos, because the originals are large.
4. When a product is tapped, open the match's `link` on the backend's address. It counts the click and goes to the brand's shop.

## Endpoints

| Endpoint | FR | Who |
|---|---|---|
| `POST /scans` (image, kind) | FR3–FR8 | anyone |
| `PATCH /scans/{id}` (episode_id) | FR4 | scan owner |
| `GET /scans/{id}/results` | FR6–FR8 | scan owner |
| `GET /r/{match or product id}` | FR11 | anyone |
| `GET /products/{id}` | FR12 | anyone |
| `POST /feedback` (item_id, product_id, yes/mid/no) | – | anyone |
| `GET /recommendations`, `POST/GET /saved` | FR13–FR14 | logged in |
| `POST /brands/{id}/catalogue` (CSV, format) | FR15 | brand partner, admin |
| `POST /verified-items`, `POST /verified-items/{id}/approve` | FR17 | stylist, brand, admin / admin |
| `GET /brands/{id}/report?period=` | FR19 | brand partner, admin |

## What is real and what is a stub

| Part | Status | Milestone 3 |
|---|---|---|
| Routes, roles, request checks | real | — |
| Exact/Similar labels, cutoff, "no close match yet" (`services/matcher.py`) | real | — |
| Episode suggestion (`services/scene_recogniser.py`) | real, in memory | pgvector query |
| CSV parsing for Shopify, WooCommerce, template (`services/catalogue_importer.py`) | parsing is real, but imported products do not appear in scans yet | download and crop images |
| Analytics and brand report | real, aggregated | — |
| Garment detection (`services/detector.py`) | real, OWLv2 | — |
| Embeddings (`services/embedder.py`) | real, OpenCLIP | — |
| Catalogue search (`services/catalogue.py`) | real, pgvector search in Supabase; local catalogue files are the backup | — |
| `Recommender` | **stub** (popularity baseline) | model trained on the H&M dataset |
| Accounts (`auth.py`) | backend checks Supabase logins; the app has no sign-in screen yet | sign-in in the app |
| Stored data (`store.py`) | in memory, saved to Supabase when connected | queries instead of memory once it grows |

Settings (environment variables) are listed in `settings.py`. `SCENESEEN_MODELS=stub` starts without models or catalogue.

## Supabase (shared database)

**To join:** copy `.env.example` to `.env` in the project folder, fill in the project URL (without `/rest/v1`) and a secret key, and start the backend. `/health` should say `"database": "connected"`.

- **Keys:** the project owner adds you to the Supabase project or sends you a secret key privately. The key opens everything, so it never goes in Git, in the app or in a group chat. Give each person their own key, so that one can be revoked alone.
- **It is one database for everybody.** Your test scans are saved next to everyone else's, and deleting a row deletes it for all. Tests (`pytest`) never touch it.
- **The backend loads the data when it starts.** Restart it to see what others added, including shows and episodes added in the Supabase table editor.
- **The catalogue is shared too.** Scans search the embeddings in Supabase, so you do not need the catalogue files. Photos load from the brands' websites. After scraping and indexing a brand, upload it with `python -m backend.upload_catalogue <brand_folder>`; teammates get it at their next restart.
- **To change a table:** add a new file such as `db/005_add_something.sql`, tell the team, and run it once in the SQL editor. `db/schema.sql`, `db/002_product_photos.sql`, `db/003_fashion_model.sql` and `db/004_shared_feedback.sql` are run once by the project owner; do not run them again.
- **Embedding model:** scans and catalogue photos are embedded with Marqo-FashionSigLIP (768 numbers, `[catalogue] model` in `config/default.toml`). It downloads once (about 800 MB) the first time the backend scans. Everyone must use the same model as the vectors in Supabase.
- **Without `.env`** everything works in memory, and is lost on restart.

- **Scans, ratings and labels are shared too** (`db/004_shared_feedback.sql`). The crop of each garment you scan goes to a private storage bucket (`scan-crops`), and your Yes / Mid / No and `/label` answers go to tables, saved under `SCENESEEN_NAME` from `.env`. Anyone's `/label` page shows the whole team's crops; `/label/scores` shows who added what, how often two people's labels agree, and how much of the free 1 GB the crops use. Crops this computer has seen are cached in `data/feedback_cache/`. To move crops saved before 004 up: `python -m backend.upload_feedback`.

Without `.env`, crops, ratings and labels stay on this computer in `data/feedback/`.

Step-by-step setup for teammates: [docs/TEAM_SCANNING.md](../docs/TEAM_SCANNING.md).

## Learning from ratings

Each Yes / Mid / No in the app is saved with the crop of the garment it was about: in Supabase when it is set up, otherwise in `data/feedback/` (not in Git). Crops nobody rates or labels are deleted after 30 days.

```bash
python -m backend.train_matcher           # learn from the ratings, then restart the backend
python -m backend.train_matcher --reset   # go back to plain cosine similarity
```

It needs at least 100 ratings from 20 scans, including 10 yes and 10 no. It learns which parts of the embedding matter most, and keeps the result only if it ranks unseen scans better than plain cosine similarity does.
