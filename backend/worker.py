"""AI worker: python -m backend.worker [--once]. Run one per machine with a GPU; more workers are safe."""
from __future__ import annotations

import logging
import os
import socket
import sys
import time

from .services import jobs
from .services.jobs import run_one


_last_housekeeping = 0.0


def housekeeping(every: float = 60.0) -> None:
    """Once a minute: start periodic source syncs that are due, and re-describe objects of episodes analysed with an older product model;
    once a day: delete events past their retention."""
    global _last_housekeeping
    now = time.monotonic()
    if now - _last_housekeeping < every:
        return
    first = _last_housekeeping == 0.0
    _last_housekeeping = now
    try:
        from .db.session import session_scope
        from .services import events, ingest
        with session_scope() as db:
            ingest.schedule_due(db)
            # object vectors made by another product model are not comparable with the catalogue: describe those objects again
            from .services import jobs, tasks
            for eid in tasks.stale_episodes(db):
                jobs.enqueue(db, "similar_episode", episode_id=eid)
            if first or int(now) % 86400 < every:
                events.purge(db)
    except Exception:
        logging.exception("housekeeping failed")


def main(once: bool = False) -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.info("worker ready")
    name = f"{socket.gethostname()}:{os.getpid()}"[:60]
    while True:
        try:
            jobs.beat(name, every=10)
            housekeeping()
            busy = run_one(name)
        except KeyboardInterrupt:
            raise
        except Exception:
            logging.exception("worker loop error")
            busy = False
        if once and not busy:
            return
        if not busy:
            time.sleep(1.5)


if __name__ == "__main__":
    try:
        main("--once" in sys.argv)
    except KeyboardInterrupt:
        pass
