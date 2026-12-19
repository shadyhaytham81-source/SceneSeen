# Developer guide

Setup: `docs/DEPLOYMENT.md`. Map of the code and diagrams: `docs/ARCHITECTURE.md`. Why things are as they are: `docs/DECISIONS.md`.

- **Add an endpoint:** route in `backend/routes`, permission through `Access` (404 across organisations), audit what matters, shape in `serializers.py`, types and method in `packages/api-client`, `python -m backend openapi docs/openapi.json`, tests. `test_authorization.py` fails if a new route answers guests.
- **Change the schema:** edit `backend/db/models.py`, `alembic revision` through `backend.db.session.alembic_config()`, enable row-level security on new tables. `test_ops.py` checks that models and migrations agree.
- **Public data** must use `publishing.live_filter()` or a publication snapshot. Never read working tables for viewers.
- **Exact** comes only from `placements`. Nothing that computes similarity may write there. If you add something that changes what an approved object or product is, call `placements.instance_changed` / `product_changed`.
- **Jobs:** handlers in `services/tasks.py` must be safe to repeat and call `ctx.progress`.
- **Models** load only through `services/ai.py`. New embeddings need a new version string; stale ones are rebuilt.
- **Web:** server components read `publicApi`; the browser uses `api` (proxy). Never put a token in page code. **Mobile:** `src/lib/api.ts`.
- Existing pipeline, internal studio and evaluation: `README.md`, `docs/EVALUATION.md`, `python -m sceneseen --help`.
