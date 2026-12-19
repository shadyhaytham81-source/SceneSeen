"""The worker container's health check follows its heartbeat, never the API's."""
from datetime import timedelta

from backend.db.models import Job, WorkerHeartbeat, utcnow
from backend.services import worker_health


def test_health_follows_the_heartbeat_of_this_machine(studio):
    db = studio.db
    assert not worker_health.alive("box-a")
    db.add(WorkerHeartbeat(worker="w1", host="box-a", pid=1, last_seen_at=utcnow()))
    db.add(WorkerHeartbeat(worker="w2", host="box-b", pid=1, last_seen_at=utcnow() - timedelta(minutes=10)))
    db.commit()
    assert worker_health.alive("box-a") and not worker_health.alive("box-b") and not worker_health.alive("box-c")
    db.add(Job(kind="analyse_episode", status="running", worker="box-b:1", lease_until=utcnow() + timedelta(seconds=60)))      # a long analysis
    db.commit()
    assert worker_health.alive("box-b") and not worker_health.alive("box")
