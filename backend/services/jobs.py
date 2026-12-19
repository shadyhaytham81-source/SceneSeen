"""Durable background jobs in PostgreSQL. A worker claims one with SKIP LOCKED and a lease; if it dies, the lease
expires and another worker resumes. Every stage caches its own output (sceneseen cache, per-batch commits), so a retry
repeats only unfinished work. Cancelling is cooperative: checked at every progress report."""
from __future__ import annotations

import logging
import os
import re
import socket
import threading
import time
import traceback
from datetime import timedelta

from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from ..db.models import Episode, IngestionRun, Job, JobLog, BrandSource, WorkerHeartbeat, utcnow
from ..db.session import factory, session_scope
from ..errors import ApiError

_log = logging.getLogger("sceneseen.jobs")
LEASE = 90
BACKOFF = 5


class Cancelled(Exception):
    pass


def enqueue(db: Session, kind: str, *, episode_id=None, brand_id=None, user=None, payload=None, target: str | None = None) -> Job:
    """At most one WAITING job per kind and target. A running one has already read its inputs, so new work queues behind it
    (except a full analysis, where a second run on top of a running one would be pointless)."""
    def find():
        st = select(Job).where(Job.kind == kind, Job.episode_id.is_not_distinct_from(episode_id), Job.brand_id.is_not_distinct_from(brand_id),
                                   Job.target.is_not_distinct_from(target))
        active = (Job.status == "queued") | ((Job.status == "running") & Job.cancel_requested.is_(False)) if kind == "analyse_episode" else Job.status == "queued"
        return db.scalar(st.where(active).limit(1))
    j = find()
    if j:
        return j
    j = Job(kind=kind, episode_id=episode_id, brand_id=brand_id, payload=payload or {}, target=target, created_by=user.id if user else None)
    try:
        with db.begin_nested():
            db.add(j)
    except IntegrityError:                      # somebody queued the same thing this instant
        j = find()
    return j


def cancel(db: Session, j: Job) -> Job:
    if j.status == "queued":
        j.status, j.finished_at = "cancelled", utcnow()
        _episode_after(db, j)
        _run_after(db, j)
        add_log(db, j.id, "cancelled before it started")
    elif j.status == "running":
        j.cancel_requested = True
        add_log(db, j.id, "cancel requested; the worker stops at its next progress report")
    else:
        raise ApiError(409, "This job has already finished.")
    return j


def retry(db: Session, j: Job) -> Job:
    if j.status not in ("failed", "cancelled"):
        raise ApiError(409, "Only failed or cancelled jobs can be retried.")
    return enqueue(db, j.kind, episode_id=j.episode_id, brand_id=j.brand_id, payload=j.payload, target=j.target)


def _episode_after(db: Session, j: Job) -> None:
    """An episode must not stay 'processing' after its job ended badly."""
    if j.kind == "analyse_episode" and j.episode_id:
        ep = db.get(Episode, j.episode_id)
        if ep and ep.status == "processing":
            ep.status = "review" if ep.analysis_version else "draft"


def _run_after(db: Session, j: Job) -> None:
    """A Brand Data Hub run must not stay 'running' after its job ended without the handler's own bookkeeping."""
    if j.kind != "ingest_source":
        return
    for r in db.scalars(select(IngestionRun).where(IngestionRun.job_id == j.id, IngestionRun.status.in_(("queued", "running")))):
        r.status, r.finished_at = ("cancelled" if j.status == "cancelled" else "failed"), utcnow()
        src = db.get(BrandSource, r.source_id)
        if src:
            src.last_status = r.status


# ---------------------------------------------------------------- per-job log (append-only) and worker heartbeat

MAX_LOG_LINES = 5000
_SECRET = re.compile(r"(?i)(bearer\s+|(?:token|secret|password|passwd|api[_-]?key|authorization|signature)=)[^\s&'\"]+")


def clean(msg) -> str:
    return _SECRET.sub(lambda m: m.group(1) + "***", str(msg))[:2000]


def add_log(db: Session, job_id: str, msg, level: str = "info") -> None:
    """Append in the caller's transaction."""
    n = db.scalar(select(func.count()).select_from(JobLog).where(JobLog.job_id == job_id))
    if n > MAX_LOG_LINES:
        return
    if n == MAX_LOG_LINES:
        msg, level = f"log truncated after {MAX_LOG_LINES} lines", "warning"
    db.add(JobLog(job_id=job_id, level=level if level in ("info", "warning", "error") else "info", message=clean(msg)))


def log(job_id: str, msg, level: str = "info") -> None:
    """Append one line to a job's log, in its own transaction (so it survives a failing job). Safe to call from any handler;
    never raises: a lost log line must not fail the work. Secrets (tokens, passwords, keys in query strings) are masked."""
    try:
        with session_scope() as db:
            add_log(db, job_id, msg, level)
    except Exception:
        _log.warning("could not write a job log line", exc_info=True)


_beats: dict[str, float] = {}


def beat(worker: str, job_id: str | None = None, every: float = 0.0) -> None:
    """Worker heartbeat for the health page. Throttled per worker; never raises."""
    now = time.monotonic()
    if job_id is None and every and now - _beats.get(worker, -1e9) < every:
        return
    _beats[worker] = now
    try:
        with session_scope() as db:
            vals = dict(host=socket.gethostname()[:120], pid=os.getpid(), last_seen_at=utcnow(), current_job_id=job_id)
            db.execute(pg_insert(WorkerHeartbeat).values(worker=worker, **vals).on_conflict_do_update(index_elements=["worker"], set_=vals))
    except Exception:
        _log.warning("heartbeat write failed", exc_info=True)


_versions_cache: dict | None = None


def versions() -> dict:
    """Model + pipeline versions in force; recorded on a job each time it starts."""
    global _versions_cache
    if _versions_cache is None:
        out = {"app": "1.0.0"}
        try:
            from sceneseen.config import config_hash
            from . import ai
            out |= {"product_model": ai.product_version(), "frame_model": ai.FRAME_VERSION, "pipeline": config_hash(ai._cfg().commercial)}
        except Exception:
            _log.info("model versions unavailable", exc_info=True)
        _versions_cache = out
    return _versions_cache


class Context:
    """What a running job uses to report progress. Raises Cancelled when asked to stop or when the lease was lost."""

    def __init__(self, job_id: str, worker: str):
        self.job_id, self.worker, self._last = job_id, worker, 0.0

    def log(self, msg, level: str = "info") -> None:
        log(self.job_id, msg, level)

    def progress(self, stage: str, frac: float, force: bool = False) -> None:
        now = time.monotonic()
        if not force and now - self._last < 1.0:
            return
        self._last = now
        with session_scope() as db:
            row = db.execute(update(Job).where(Job.id == self.job_id, Job.worker == self.worker, Job.status == "running").values(
                stage=stage[:60], progress=min(max(frac, 0.0), 1.0), lease_until=utcnow() + timedelta(seconds=LEASE))
                .returning(Job.cancel_requested)).first()
        if row is None or row[0]:
            raise Cancelled()


def _heartbeat(job_id: str, worker: str, stop: threading.Event) -> None:
    while not stop.wait(LEASE / 3):
        try:
            with session_scope() as db:
                db.execute(update(Job).where(Job.id == job_id, Job.worker == worker, Job.status == "running")
                           .values(lease_until=utcnow() + timedelta(seconds=LEASE)))
        except Exception:
            _log.warning("heartbeat failed", exc_info=True)


def claim(worker: str) -> Job | None:
    v = versions()
    with session_scope() as db:
        now = utcnow()
        # a worker that died for the last allowed time
        for j in db.scalars(select(Job).where(Job.status == "running", Job.lease_until < now, Job.attempts >= Job.max_attempts)
                            .with_for_update(skip_locked=True)):
            j.status, j.error, j.finished_at = "failed", "The worker stopped unexpectedly, too many times.", now
            _episode_after(db, j)
            _run_after(db, j)
            add_log(db, j.id, "the worker stopped unexpectedly, too many times: giving up", "error")
        busy = aliased(Job)                     # two jobs on one episode or brand never run at once
        clash = select(busy.id).where(busy.status == "running", busy.lease_until >= now, busy.id != Job.id, or_(
            busy.episode_id == Job.episode_id, busy.brand_id == Job.brand_id)).exists()
        j = db.scalar(select(Job).where(~clash, or_((Job.status == "queued") & or_(Job.lease_until.is_(None), Job.lease_until < now),
                                            (Job.status == "running") & (Job.lease_until < now)))
                      .order_by(Job.created_at).limit(1).with_for_update(skip_locked=True))
        if j is None:
            return None
        j.status, j.worker, j.lease_until, j.attempts, j.error = "running", worker, now + timedelta(seconds=LEASE), j.attempts + 1, None
        j.started_at, j.versions, j.finished_at = now, v, None
        add_log(db, j.id, f"attempt {j.attempts} of {j.max_attempts} started on {worker}")
        return j


def run_one(worker: str | None = None) -> bool:
    from . import tasks

    worker = worker or f"{socket.gethostname()}:{os.getpid()}"[:60]
    j = claim(worker)
    if j is None:
        return False
    beat(worker, j.id)
    stop = threading.Event()
    threading.Thread(target=_heartbeat, args=(j.id, worker, stop), daemon=True).start()
    status, error, result = "done", None, {}
    try:
        if j.cancel_requested:
            raise Cancelled()
        result = tasks.HANDLERS[j.kind](j, Context(j.id, worker)) or {}
    except Cancelled:
        status = "cancelled"
    except ApiError as e:                       # a permanent, explainable problem: retrying would not help
        status, error = "failed", e.message
    except Exception as e:
        _log.error("job %s failed:\n%s", j.id, traceback.format_exc())
        status, error = ("queued" if j.attempts < j.max_attempts else "failed"), f"{type(e).__name__}: {e}"[:800]
    finally:
        stop.set()
    with factory()() as db:
        row = db.scalar(select(Job).where(Job.id == j.id, Job.worker == worker, Job.status == "running").with_for_update())
        if row is not None:                     # otherwise another worker took over after a lost lease
            row.status, row.error, row.result = status, error, result
            add_log(db, row.id, {"done": "finished", "cancelled": "cancelled", "failed": f"failed: {error}", "queued": f"attempt failed, will retry: {error}"}[status],
                    "error" if status in ("failed", "queued") else "info")
            row.lease_until = utcnow() + timedelta(seconds=BACKOFF * j.attempts) if status == "queued" else None
            if status != "queued":
                row.finished_at, row.progress = utcnow(), 1.0 if status == "done" else row.progress
                if status != "done":
                    _episode_after(db, row)
                _run_after(db, row)
            db.commit()
    beat(worker)
    return True
