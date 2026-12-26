"""SceneSeen app API. Endpoints follow SRS section 3.5.

    uvicorn backend.main:app --port 8100      ->  http://127.0.0.1:8100/docs
"""
from __future__ import annotations

import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import deps
from .routes import brands, build, feedback, label, links, products, rate, recommendations, scans, verified_items
from .database import Database
from .settings import settings
from .store import store

log = logging.getLogger("sceneseen.backend")
state = {"models": "stub" if not settings.use_models else "loading", "database": "off"}

# The Expo web app in development: this machine or a phone on the same Wi-Fi.
DEV_ORIGINS = r"http://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?"


def _warm_up() -> None:
    """Load the models before the first viewer scans, without delaying startup."""
    try:
        svc = deps.get_scan_service()
        svc.detector.load()
        svc.embedder.load()
        if svc.colours:
            svc.colours.load()
        if svc.patterns:
            svc.patterns._prompts()
        if svc.opinion:
            svc.opinion.load()
        deps.get_cutouts().tool()                         # builds the small cut-out program the first time
        state["models"] = "ready"
        _load_outlines(svc)
    except Exception:
        state["models"] = "failed"
        log.exception("models could not be loaded; scans will fail")


def _load_outlines(svc) -> None:
    """Last, and scans work without it: the app then shows the plain photo."""
    try:
        if svc.spotlight:
            svc.spotlight.load()
    except Exception as e:
        log.warning("the outline model could not be loaded, scans are shown without it: %s", e)


def _connect_database() -> None:
    try:
        store.connect(Database(settings.supabase_url, settings.supabase_secret_key))
        state["database"] = "connected"
    except Exception:
        state["database"] = "failed"
        log.exception("Supabase is unreachable; new data will be lost when the backend stops")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.use_models:
        deps.get_scan_service()                       # reads the catalogue; models load in the background
        deps.get_feedback().delete_unrated()
        threading.Thread(target=_warm_up, daemon=True).start()
    if settings.supabase_url:
        _connect_database()
    yield
    if store.db:
        store.db.flush()
    if settings.use_models and hasattr(deps.get_feedback(), "flush"):
        deps.get_feedback().flush()                   # crops and ratings still on their way to Supabase


app = FastAPI(title="SceneSeen app API", version="0.3.0", lifespan=lifespan,
              description="Scan a scene, find similar clothes.")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_origin_regex=DEV_ORIGINS,
                   allow_methods=["*"], allow_headers=["*"])

for r in (scans.router, feedback.router, label.router, rate.router, build.router, links.router, products.router, recommendations.router, brands.router, verified_items.router):
    app.include_router(r)


@app.get("/health", tags=["meta"])
def health():
    return {"status": "ok", **state}
