"""Operator processing queue: every job of every organisation, with stage, real progress, timings, versions and a per-job log."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from ..auth import require_operator
from ..db.models import Brand, Episode, IngestionRun, Job, JobLog, Season, Show, User, utcnow
from ..db.session import get_db
from ..errors import ApiError
from ..services import jobs
from ..services.common import audit, page

router = APIRouter(prefix="/ops", tags=["ops: queue"])
OP = Depends(require_operator)
KINDS = ("analyse_episode", "similar_episode", "embed_brand", "ingest_source")
ADMIN_KINDS = ("embed_brand", "ingest_source")       # catalogue work belongs to the Control workspace: operators neither see nor touch it


def _elapsed(j: Job) -> float | None:
    if j.started_at is None:
        return None
    return round(((j.finished_at if j.status in ("done", "failed", "cancelled") and j.finished_at else utcnow()) - j.started_at).total_seconds(), 1)


def job_out(j: Job, eps: dict | None = None, brands: dict | None = None, lines: int | None = None) -> dict:
    return {"id": j.id, "kind": j.kind, "status": j.status, "stage": j.stage, "progress": round(j.progress, 3), "attempts": j.attempts,
            "max_attempts": j.max_attempts, "error": j.error, "result": j.result, "cancel_requested": j.cancel_requested, "worker": j.worker,
            "created_at": j.created_at, "started_at": j.started_at, "finished_at": j.finished_at, "elapsed_seconds": _elapsed(j),
            "versions": j.versions or {}, "episode_id": j.episode_id, "brand_id": j.brand_id, "run_id": (j.payload or {}).get("run_id"),
            "episode": (eps or {}).get(j.episode_id), "brand": (brands or {}).get(j.brand_id), "log_lines": lines}


def labels(db: Session, rows: list[Job]) -> tuple[dict, dict, dict]:
    eids = {j.episode_id for j in rows if j.episode_id}
    eps = {e.id: {"id": e.id, "label": f"{sh.title} S{se.number} E{e.number}", "show_id": sh.id, "show_title": sh.title, "season": se.number, "number": e.number,
                  "status": e.status}
           for e, se, sh in db.execute(select(Episode, Season, Show).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
                                       .where(Episode.id.in_(eids)))} if eids else {}
    bids = {j.brand_id for j in rows if j.brand_id}
    brands = {b.id: {"id": b.id, "name": b.name, "slug": b.slug} for b in db.scalars(select(Brand).where(Brand.id.in_(bids)))} if bids else {}
    ids = [j.id for j in rows]
    counts = dict(db.execute(select(JobLog.job_id, func.count()).where(JobLog.job_id.in_(ids)).group_by(JobLog.job_id)).all()) if ids else {}
    return eps, brands, counts


def one(db: Session, job_id: str, user: User) -> Job:
    j = db.get(Job, job_id)
    if j is None or (j.kind in ADMIN_KINDS and user.role != "admin"):
        raise ApiError(404, "No such job.")
    return j


@router.get("/jobs")
def list_jobs(status: Literal["queued", "running", "done", "failed", "cancelled"] | None = None, kind: str | None = Query(None, max_length=30),
              episode_id: str | None = None, brand_id: str | None = None, limit: int = Query(40, ge=1, le=200), offset: int = Query(0, ge=0),
              user: User = OP, db: Session = Depends(get_db)):
    """All jobs, newest first. Filters: status, kind, episode_id, brand_id. `elapsed_seconds` runs live while a job is running."""
    st = select(Job).order_by(desc(Job.created_at), Job.id)
    for col, v in ((Job.status, status), (Job.kind, kind), (Job.episode_id, episode_id), (Job.brand_id, brand_id)):
        if v:
            st = st.where(col == v)
    if user.role != "admin":
        st = st.where(Job.kind.not_in(ADMIN_KINDS))
    rows, total = page(db, st, limit, offset)
    eps, brands, counts = labels(db, rows)
    return {"items": [job_out(j, eps, brands, counts.get(j.id, 0)) for j in rows], "total": total}


@router.get("/jobs/summary")
def summary(user: User = OP, db: Session = Depends(get_db)):
    vis = [] if user.role == "admin" else [Job.kind.not_in(ADMIN_KINDS)]
    by_status = dict(db.execute(select(Job.status, func.count()).where(*vis).group_by(Job.status)).all())
    by_kind = [{"kind": k, "status": s, "count": n} for k, s, n in db.execute(select(Job.kind, Job.status, func.count()).where(*vis).group_by(Job.kind, Job.status))]
    oldest = db.scalar(select(func.min(Job.created_at)).where(Job.status == "queued", *vis))
    return {"by_status": {s: by_status.get(s, 0) for s in ("queued", "running", "done", "failed", "cancelled")}, "by_kind": by_kind,
            "oldest_queued_seconds": round((utcnow() - oldest).total_seconds()) if oldest else None}


@router.get("/jobs/{job_id}")
def get_job(job_id: str, user: User = OP, db: Session = Depends(get_db)):
    j = one(db, job_id, user)
    eps, brands, counts = labels(db, [j])
    return job_out(j, eps, brands, counts.get(j.id, 0))


@router.get("/jobs/{job_id}/log")
def job_log(job_id: str, after: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=1000), user: User = OP, db: Session = Depends(get_db)):
    """Append-only lines, oldest first. Poll with `after=<next_after>` to tail a running job."""
    j = one(db, job_id, user)
    rows = db.scalars(select(JobLog).where(JobLog.job_id == j.id, JobLog.id > after).order_by(JobLog.id).limit(limit)).all()
    return {"items": [{"id": r.id, "at": r.at, "level": r.level, "message": r.message} for r in rows], "next_after": rows[-1].id if rows else after,
            "job_status": j.status}


@router.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str, me: User = OP, db: Session = Depends(get_db)):
    j = jobs.cancel(db, one(db, job_id, me))
    audit(db, me, "job.cancelled", "job", j.id, kind=j.kind)
    db.commit()
    return job_out(j)


@router.post("/jobs/{job_id}/retry", status_code=202)
def retry_job(job_id: str, me: User = OP, db: Session = Depends(get_db)):
    """Queue a failed or cancelled job again. Brand Data Hub jobs get a fresh run record."""
    old = one(db, job_id, me)
    if old.status not in ("failed", "cancelled"):
        raise ApiError(409, "Only failed or cancelled jobs can be retried.")
    if old.kind == "ingest_source":
        from ..db.models import BrandSource
        from ..services import ingest
        prev = db.get(IngestionRun, (old.payload or {}).get("run_id")) if (old.payload or {}).get("run_id") else None
        src = db.get(BrandSource, prev.source_id) if prev else None
        if src is None:
            raise ApiError(409, "The source of this run no longer exists.")
        _, j = ingest.start_run(db, src, me, "retry", prev.input_key)
    else:
        j = jobs.retry(db, old)
        if j.kind == "analyse_episode" and j.episode_id:
            ep = db.get(Episode, j.episode_id)
            if ep and ep.status in ("draft", "review"):
                ep.status = "processing"
    audit(db, me, "job.retried", "job", old.id, new_job=j.id)
    db.commit()
    return job_out(j)
