"""Container health check of the AI worker: exit 0 while this machine's worker is heard from, 1 otherwise.
Idle, it writes a heartbeat; during a job only the job's lease is renewed, so either counts."""
from __future__ import annotations

import socket
import sys
from datetime import timedelta

from sqlalchemy import func, select

from ..db.models import Job, WorkerHeartbeat, utcnow
from ..db.session import session_scope

FRESH = 180          # seconds


def alive(host: str | None = None, within: int = FRESH) -> bool:
    host = host or socket.gethostname()
    with session_scope() as db:
        if db.scalar(select(Job.id).where(Job.status == "running", Job.worker.startswith(host[:50] + ":", autoescape=True), Job.lease_until > utcnow()).limit(1)):
            return True
        seen = db.scalar(select(func.max(WorkerHeartbeat.last_seen_at)).where(WorkerHeartbeat.host == host[:120]))
    return seen is not None and utcnow() - seen < timedelta(seconds=within)


if __name__ == "__main__":
    sys.exit(0 if alive() else 1)
