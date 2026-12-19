"""System health (administrators): database, storage and disk, worker heartbeat, queue, AI models, recognition index, versions."""
from __future__ import annotations

import importlib.util
import platform
import shutil
import sys
import time
from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from ..auth import require_admin
from ..db.models import Episode, Job, ReferenceFrame, User, WorkerHeartbeat, utcnow
from ..db.session import get_db
from ..services import ai, ingest, jobs, uploads
from ..settings import get_settings

router = APIRouter(prefix="/ops", tags=["ops: system"])
ALIVE = 45          # seconds without a heartbeat before a worker counts as gone


def _cached(f) -> bool:
    """Has this lazily loaded model been loaded in THIS process? (Workers load their own; see `workers`.)"""
    try:
        return f.cache_info().currsize > 0
    except Exception:
        return False


def _spec(*names) -> bool:
    return all(importlib.util.find_spec(n) is not None for n in names)


@router.get("/health")
def health(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    s = get_settings()
    out: dict = {"status": "ok", "checked_at": utcnow()}
    t = time.perf_counter()
    try:
        out["database"] = {"ok": True, "latency_ms": None, "migration": db.scalar(text("select version_num from alembic_version")),
                           "server": (db.scalar(text("select version()")) or "").split(",")[0],
                           "pgvector": db.scalar(text("select extversion from pg_extension where extname='vector'"))}
        out["database"]["latency_ms"] = round((time.perf_counter() - t) * 1000, 1)
    except Exception:
        out["database"] = {"ok": False}
        out["status"] = "degraded"
    root = s.var_dir
    root.mkdir(parents=True, exist_ok=True)
    d = shutil.disk_usage(root)
    out["storage"] = {"kind": s.storage, "path": str(root / "files"), "disk_free_gb": round(d.free / 1e9, 1), "disk_total_gb": round(d.total / 1e9, 1),
                      "disk_used_percent": round(100 * (d.total - d.free) / d.total, 1), "warning": d.free < 5e9,
                      "open_upload_bytes": sum(f.stat().st_size for f in uploads.uploads_dir().glob("*.part"))}
    if out["storage"]["warning"]:
        out["status"] = "degraded"
    now = utcnow()
    beats = db.scalars(select(WorkerHeartbeat).order_by(WorkerHeartbeat.last_seen_at.desc())).all()
    workers = [{"worker": w.worker, "host": w.host, "pid": w.pid, "last_seen_at": w.last_seen_at, "seconds_ago": round((now - w.last_seen_at).total_seconds()),
                "alive": (now - w.last_seen_at) < timedelta(seconds=ALIVE), "current_job_id": w.current_job_id} for w in beats[:20]]
    running = db.scalar(select(func.count()).select_from(Job).where(Job.status == "running", Job.lease_until >= now))
    alive = [w for w in workers if w["alive"]]
    out["worker"] = {"alive": bool(alive) or bool(running), "heartbeat_age_seconds": workers[0]["seconds_ago"] if workers else None, "workers": workers,
                     "running_jobs_with_live_lease": running, "inline": s.ai_inline_jobs}
    q = dict(db.execute(select(Job.status, func.count()).group_by(Job.status)).all())
    oldest = db.scalar(select(func.min(Job.created_at)).where(Job.status == "queued"))
    stuck = db.scalar(select(func.count()).select_from(Job).where(Job.status == "running", Job.lease_until < now))
    out["queue"] = {**{k: q.get(k, 0) for k in ("queued", "running", "done", "failed", "cancelled")}, "oldest_queued_seconds": round((now - oldest).total_seconds()) if oldest else None,
                    "expired_leases": stuck}
    if q.get("queued") and not out["worker"]["alive"]:
        out["status"] = "degraded"
        out["worker"]["warning"] = "Jobs are waiting and no worker has reported in. Start one: python -m backend worker"
    out["ai"] = {"enabled": s.ai == "on", "models": [
        {"name": "product encoder (OpenCLIP)", "version": _safe(ai.product_version), "loaded_in_api_process": _cached(getattr(ai, "product_encoder", None)),
         "available": _spec("open_clip", "torch")},
        {"name": "scene encoder (DINOv2)", "version": ai.FRAME_VERSION, "loaded_in_api_process": _cached(getattr(ai, "_frame_model", None)),
         "available": _spec("transformers", "torch")}],
        "note": "Models load lazily inside the process that uses them; a separate worker process loads its own copy."}
    frames = db.execute(select(func.count(), func.count(func.distinct(ReferenceFrame.episode_id)), func.count(ReferenceFrame.embedding))).one()
    live = db.scalar(select(func.count(func.distinct(ReferenceFrame.episode_id))).join(Episode, Episode.id == ReferenceFrame.episode_id).where(Episode.status == "published"))
    last = db.scalar(select(func.max(Job.finished_at)).where(Job.kind == "analyse_episode", Job.status == "done"))
    out["recognition_index"] = {"reference_frames": frames[0], "frames_with_vectors": frames[2], "episodes_indexed": frames[1], "published_episodes_indexed": live,
                                "avg_frames_per_episode": round(frames[0] / frames[1], 1) if frames[1] else 0, "last_indexed_at": last,
                                "frame_models": [m for m in db.scalars(select(func.distinct(ReferenceFrame.embedding_model)))]}
    out["versions"] = {"app": jobs.versions().get("app"), "python": platform.python_version(), "platform": platform.platform(terse=True), "migration": out["database"].get("migration"),
                       "product_model": _safe(ai.product_version), "frame_model": ai.FRAME_VERSION, "pipeline": jobs.versions().get("pipeline"),
                       "ingest_user_agent": ingest.user_agent(), "environment": s.env, "auth_provider": s.auth_provider}
    return out


def _safe(f):
    try:
        return f()
    except Exception:
        return None
