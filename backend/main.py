"""SceneSeen platform API.

    uvicorn backend.main:app --reload      ->  http://127.0.0.1:8000/docs
"""
from __future__ import annotations

import logging
import os
import threading
import re
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.middleware.gzip import GZipMiddleware

from . import errors
from .db.session import get_db
from .routes import admin, analytics_api, auth, brands, events, integration, lifecycle, ops_catalogue, ops_content, ops_hub, ops_queue, ops_system, public, studio, viewer, labs, shared
from .services import uploads
from .settings import get_settings

log = logging.getLogger("sceneseen.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    stop = threading.Event()
    if s.ai_inline_jobs:                        # single-command demo: the API process also works the queue
        from .services import jobs
        from .services.jobs import run_one

        def loop():
            while not stop.is_set():
                try:
                    jobs.beat("inline", every=15)
                    from .worker import housekeeping
                    housekeeping()
                    if not run_one("inline"):
                        stop.wait(1.0)
                except Exception:
                    log.exception("inline worker error")
                    stop.wait(5.0)
        threading.Thread(target=loop, daemon=True).start()
    if os.environ.get("SCENESEEN_WARMUP") == "1":
        def warm():                              # load the scan models now, so the first phone scan is as fast as the next ones
            try:
                from PIL import Image
                from .services import ai
                im = Image.new("RGB", (320, 180), "gray")
                ai.embed_frames([im]); ai.embed_products([im]); ai.detect_objects(im)
                log.info("scan models loaded")
            except Exception:
                log.warning("warm-up failed (the first scan will load the models)", exc_info=True)
        threading.Thread(target=warm, daemon=True).start()
    yield
    stop.set()


app = FastAPI(title="SceneSeen API", version="1.0.0", lifespan=lifespan, docs_url="/docs", redoc_url=None,
              description="Watch, discover, shop. Machine output and verified identity are separate: only an approved placement is Exact.")
errors.install(app)
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(CORSMiddleware, allow_origins=list(get_settings().cors_origins), allow_credentials=False, allow_methods=["*"],
                   allow_headers=["authorization", "content-type", "x-scan-token", "x-request-id"], expose_headers=["x-request-id"], max_age=600)


@app.middleware("http")
async def context(request: Request, call_next):
    # a client may name its request (the phone logs the id before sending), so a failed scan can be found in this log
    given = request.headers.get("x-request-id", "")
    rid = given if re.fullmatch(r"[A-Za-z0-9]{8,32}", given) else uuid.uuid4().hex[:12]
    t = time.perf_counter()
    try:
        r = await call_next(request)
    except Exception:
        from fastapi.responses import JSONResponse
        log.exception("unhandled error %s %s [%s]", request.method, request.url.path, rid)
        r = JSONResponse({"error": {"code": "internal", "message": "Something went wrong on our side.", "request_id": rid}}, 500)
        origin = request.headers.get("origin")             # this response skips CORSMiddleware: without these a browser says "cannot reach server"
        if origin and origin.rstrip("/") in get_settings().cors_origins:
            r.headers["Access-Control-Allow-Origin"] = origin
            r.headers["Vary"] = "Origin"
    r.headers["X-Request-ID"] = rid
    r.headers["Server-Timing"] = f"app;dur={(time.perf_counter() - t) * 1000:.0f}"
    r.headers.setdefault("X-Content-Type-Options", "nosniff")
    r.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    r.headers.setdefault("X-Frame-Options", "DENY")
    if request.url.path.startswith("/api/v1/") and "cache-control" not in r.headers:
        r.headers["Cache-Control"] = "no-store"
    log.info("%s %s %s %.0fms [%s]", request.method, request.url.path, r.status_code, (time.perf_counter() - t) * 1000, rid)
    return r


class BodyLimit:
    """Refuse oversized bodies before anything parses or stores them. Video upload streams and has its own, larger limit."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        s = get_settings()
        video = scope["method"] == "PUT" and scope["path"].endswith("/video")
        chunk = scope["method"] == "PUT" and scope["path"].startswith("/api/v1/ops/uploads/") and scope["path"].endswith("/chunks")
        bulk = scope["method"] == "POST" and scope["path"].endswith("/images/bulk")
        cap = (s.max_video_mb if video else uploads.CHUNK_MB + 1 if chunk else 64 if bulk else max(s.max_image_mb, s.max_csv_mb) + 2) * 1024 * 1024
        sent = seen = 0

        async def refuse():
            from fastapi.responses import JSONResponse
            await JSONResponse({"error": {"code": "too_large", "message": "The upload is too large."}}, 413)(scope, receive, send)
        try:
            length = int(dict(scope["headers"]).get(b"content-length", b"0"))
        except ValueError:
            length = 0
        if length > cap:
            return await refuse()

        class TooLarge(Exception):
            pass

        async def counted():
            nonlocal seen
            m = await receive()
            seen += len(m.get("body", b""))
            if seen > cap:
                raise TooLarge()
            return m

        async def watched(m):
            nonlocal sent
            sent = 1
            await send(m)
        try:
            await self.app(scope, counted, watched)
        except BaseException as e:
            if isinstance(e, TooLarge) or isinstance(e.__cause__, TooLarge) or seen > cap:
                if not sent:
                    return await refuse()
                return
            raise


app.add_middleware(BodyLimit)
for r in (auth.router, public.router, viewer.router, studio.router, brands.router, admin.router, integration.router, ops_content.router, ops_queue.router,
          ops_hub.router, ops_catalogue.router, ops_system.router, labs.router, lifecycle.router, events.router, analytics_api.router, shared.router):
    app.include_router(r, prefix="/api/v1")
app.include_router(public.media)


@app.get("/health", tags=["meta"])
def health():
    return {"status": "ok"}


@app.get("/ready", tags=["meta"])
def ready(db: Session = Depends(get_db)):
    """Database up, plus whether recognition can work: reference frames indexed and model weights loadable (checked without loading them)."""
    import importlib.util
    import os

    from sqlalchemy import func, select

    from .db.models import ReferenceFrame
    db.execute(text("select 1 from alembic_version"))
    frames = db.scalar(select(func.count()).select_from(ReferenceFrame)) or 0
    s = get_settings()
    hub = os.path.join(os.environ.get("HF_HOME") or os.path.expanduser("~/.cache/huggingface"), "hub")
    weights = {m: any(d.startswith(f"models--{m}") for d in (os.listdir(hub) if os.path.isdir(hub) else [])) for m in ("facebook--dinov2-small", "laion--CLIP-ViT-B-32-laion2B-s34B-b79K")}
    libs = all(importlib.util.find_spec(n) for n in ("torch", "transformers", "open_clip"))
    can = s.ai == "on" and libs and all(weights.values())
    return {"status": "ready", "recognition": {"enabled": s.ai == "on", "reference_frames": frames, "index_available": frames > 0, "models_loadable": can,
                                              "weights_found": weights, "hf_home": os.environ.get("HF_HOME")}}
