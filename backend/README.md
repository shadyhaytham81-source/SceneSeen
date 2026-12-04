# SceneSeen app backend (milestone 2 stubs)

The API the Expo app will call. This is separate from `server/`, which is the internal video studio. The endpoints follow SRS section 3.5, and the models follow the class diagram in section 3.9.

```bash
pip install -r requirements.txt
uvicorn backend.main:app --reload        # interactive docs at http://127.0.0.1:8000/docs
python -m pytest tests/test_backend_stubs.py
```

| Endpoint | FR | Who |
|---|---|---|
| `POST /scans` (image, kind) | FR3–FR8 | anyone |
| `PATCH /scans/{id}` (episode_id) | FR4 | scan owner |
| `GET /scans/{id}/results` | FR6–FR8 | scan owner |
| `GET /r/{match_id}` | FR11 | anyone |
| `GET /recommendations`, `POST/GET /saved` | FR13–FR14 | logged in |
| `POST /brands/{id}/catalogue` (CSV, format) | FR15 | brand partner, admin |
| `POST /verified-items`, `POST /verified-items/{id}/approve` | FR17 | stylist, brand, admin / admin |
| `GET /brands/{id}/report?period=` | FR19 | brand partner, admin |

## What is real and what is a stub

| Part | Status | Milestone 3 |
|---|---|---|
| Routes, roles, request checks | real | — |
| Exact/Similar labels, cutoff, "no close match yet" (`services/matcher.py`) | real | pgvector query |
| Episode suggestion (`services/scene_recogniser.py`) | real, in memory | pgvector query |
| CSV parsing for Shopify, WooCommerce, template (`services/catalogue_importer.py`) | real | download and crop images |
| Analytics and brand report | real, aggregated | — |
| `Detector` | **stub** (finds nothing) | OWLv2 via `sceneseen.commercial.detector` |
| `Embedder` | **stub** (hash vector) | OpenCLIP via `sceneseen.commercial.matching.ClipEncoder` |
| `Recommender` | **stub** (popularity baseline) | model trained on the H&M dataset |
| Accounts (`auth.py`) | real: checks Supabase logins | sign-in in the app |
| Stored data (`store.py`) | real: in memory, saved to Supabase when connected | queries instead of memory once it grows |

## Supabase (shared database)

**To join:** copy `.env.example` to `.env` in the project folder, fill in the project URL (without `/rest/v1`) and a secret key, and start the backend. `/health` should say `"database": "connected"`.

- **Keys:** the project owner adds you to the Supabase project or sends you a secret key privately. The key opens everything, so it never goes in Git, in the app or in a group chat. Give each person their own key, so that one can be revoked alone.
- **It is one database for everybody.** Your test scans are saved next to everyone else's, and deleting a row deletes it for all. Tests (`pytest`) never touch it.
- **The backend loads the data when it starts.** Restart it to see what others added, including shows and episodes added in the Supabase table editor.
- **To change a table:** add a new file such as `db/002_add_something.sql`, tell the team, and run it once in the SQL editor. `db/schema.sql` has already been run; do not run it again.
- **Without `.env`** everything works in memory, and is lost on restart.
