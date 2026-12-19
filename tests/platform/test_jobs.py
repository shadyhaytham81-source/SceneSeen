import threading
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from backend.db import models as M
from backend.db.models import utcnow
from backend.db.session import session_scope
from backend.services import jobs, tasks


@pytest.fixture
def j(studio):
    with session_scope() as db:
        return jobs.enqueue(db, "similar_episode", episode_id=studio.ep.id).id


def get(db, i):
    db.expire_all()
    return db.get(M.Job, i)


def test_one_active_job_per_target(studio, j):
    with session_scope() as db:
        assert jobs.enqueue(db, "similar_episode", episode_id=studio.ep.id).id == j
        assert jobs.enqueue(db, "embed_brand", brand_id=studio.br.id).id != j


def test_success_failure_and_retry(studio, db, j, monkeypatch):
    n = []

    def flaky(job, ctx):
        n.append(1)
        if len(n) < 3:
            raise RuntimeError("boom")
        return {"ok": True}
    monkeypatch.setitem(tasks.HANDLERS, "similar_episode", flaky)
    for k in range(3):
        db.execute(update(M.Job).values(lease_until=None))
        db.commit()
        assert jobs.run_one("w")
        assert get(db, j).status == ("done" if k == 2 else "queued")
    assert get(db, j).result == {"ok": True} and get(db, j).progress == 1.0
    assert jobs.run_one("w") is False


def test_gives_up_after_the_last_attempt(studio, db, j, monkeypatch):
    monkeypatch.setitem(tasks.HANDLERS, "similar_episode", lambda *_: 1 / 0)
    for _ in range(3):
        db.execute(update(M.Job).values(lease_until=None))
        db.commit()
        jobs.run_one("w")
    assert get(db, j).status == "failed" and "ZeroDivisionError" in get(db, j).error


def test_cancel_queued_and_running(studio, db, j, monkeypatch):
    with session_scope() as s:
        jobs.cancel(s, s.get(M.Job, j))
    assert get(db, j).status == "cancelled" and jobs.run_one("w") is False
    with session_scope() as s:
        k = jobs.retry(s, s.get(M.Job, j)).id
    started, go = threading.Event(), threading.Event()

    def slow(job, ctx):
        started.set()
        go.wait(5)
        ctx.progress("x", .5, force=True)
        raise AssertionError("must have been cancelled")
    monkeypatch.setitem(tasks.HANDLERS, "similar_episode", slow)
    t = threading.Thread(target=jobs.run_one, args=("w",))
    t.start()
    started.wait(5)
    with session_scope() as s:
        jobs.cancel(s, s.get(M.Job, k))
    go.set()
    t.join(10)
    assert get(db, k).status == "cancelled"


def test_a_dead_worker_is_replaced_and_cannot_overwrite(studio, db, j, monkeypatch):
    assert jobs.claim("dead").id == j
    assert jobs.claim("other") is None
    db.execute(update(M.Job).values(lease_until=utcnow() - timedelta(seconds=1)))
    db.commit()
    assert jobs.claim("alive").id == j and get(db, j).attempts == 2
    with pytest.raises(jobs.Cancelled):
        jobs.Context(j, "dead").progress("late", .9, force=True)      # the zombie notices it lost the job


def test_two_workers_never_share_a_job(studio, db):
    ids = []
    with session_scope() as s:
        for b in range(6):
            ids.append(jobs.enqueue(s, "embed_brand", brand_id=studio.br.id).id if b == 0 else s.merge(M.Job(kind=f"k{b}")).id)
    got, lock = [], threading.Lock()

    def w(n):
        while (x := jobs.claim(f"w{n}")) is not None:
            with lock:
                got.append(x.id)
    ts = [threading.Thread(target=w, args=(n,)) for n in range(4)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert len(got) == 6 and len(set(got)) == 6


def test_failed_analysis_does_not_leave_the_episode_stuck(studio, client, db, monkeypatch):
    w = studio
    ep = db.get(M.Episode, w.ep.id)
    ep.status, ep.video_key = "draft", "private/video/x.mp4"
    db.commit()
    assert client.post(f"/api/v1/studio/episodes/{ep.id}/analyse", headers=w.headers(w.producer)).status_code == 202
    assert get(db, db.scalar(select(M.Job.id))).status == "queued"
    jobs.run_one("w")                                   # the file does not exist -> explained, permanent failure
    db.expire_all()
    assert db.scalar(select(M.Job)).status == "failed" and db.get(M.Episode, ep.id).status in ("draft", "review")
