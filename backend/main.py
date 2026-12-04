"""SceneSeen app API (milestone 2 stubs). Endpoints follow SRS section 3.5.

    uvicorn backend.main:app --reload      ->  http://127.0.0.1:8000/docs
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from .database import Database
from .routes import brands, links, recommendations, scans, verified_items
from .settings import settings
from .store import store

log = logging.getLogger("sceneseen.backend")
state = {"database": "off"}


def _connect_database() -> None:
    try:
        store.connect(Database(settings.supabase_url, settings.supabase_secret_key))
        state["database"] = "connected"
    except Exception:
        state["database"] = "failed"
        log.exception("Supabase is unreachable; new data will be lost when the backend stops")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.supabase_url:
        _connect_database()
    yield
    if store.db:
        store.db.flush()


app = FastAPI(title="SceneSeen app API", version="0.2.0", lifespan=lifespan,
              description="Milestone 2 stubs: stub detector/embedder.")

for r in (scans.router, links.router, recommendations.router, brands.router, verified_items.router):
    app.include_router(r)


@app.get("/health", tags=["meta"])
def health():
    return {"status": "ok", "stage": "milestone-2-stubs", **state}
