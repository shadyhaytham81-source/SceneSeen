"""Operator processing queue: listing and filters, per-job log, retry/cancel, versions, heartbeat, recovery after a restart."""
import time
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from backend.db import models as M
from backend.db.models import utcnow
from backend.db.session import session_scope
from backend.services import jobs, tasks


def mk(w, kind="similar_episode", **kw):
    with session_scope() as db:
        return jobs.enqueue(db, kind, **kw).id


def test_lists_all_jobs_of_every_organisation_with_filters(ops):
    w = ops
    other = w.episode(w.other_org, title="Other show", number=1)
    a = mk(w, episode_id=w.ep.id)
    b = mk(w, episode_id=other.id)
    c = mk(w, "embed_brand", brand_id=w.br.id)
    r = w.call("GET", "/ops/jobs").json()
    assert r["total"] == 3 and {x["id"] for x in r["items"]} == {a, b, c}
    assert {x["id"] for x in w.call("GET", "/ops/jobs?kind=embed_brand").json()["items"]} == {c}
    assert {x["id"] for x in w.call("GET", f"/ops/jobs?episode_id={other.id}").json()["items"]} == {b}
    assert {x["id"] for x in w.call("GET", f"/ops/jobs?brand_id={w.br.id}").json()["items"]} == {c}
    assert w.call("GET", "/ops/jobs?status=running").json()["total"] == 0
    assert w.call("GET", "/ops/jobs?status=bogus").status_code == 422
    row = next(x for x in r["items"] if x["id"] == b)
    assert row["episode"]["label"] == "Other show S1 E1" and row["max_attempts"] == 3 and row["attempts"] == 0 and row["log_lines"] == 0
    assert next(x for x in r["items"] if x["id"] == c)["brand"]["name"] == "Nile"
    assert w.call("GET", "/ops/jobs?limit=1&offset=1").json()["total"] == 3


def test_progress_timings_versions_and_the_log(ops, monkeypatch):
    w = ops
    jid = mk(w, episode_id=w.ep.id)

    def work(job, ctx):
        ctx.progress("shots", .4, force=True)
        ctx.log("found 12 shots")
        jobs.log(job.id, "called with a link https://x.test/a?token=abc123&b=1 and password=hunter2 Bearer eyJabc")
        time.sleep(.05)
        return {"ok": 1}
    monkeypatch.setitem(tasks.HANDLERS, "similar_episode", work)
    assert jobs.run_one("w1")
    j = w.call("GET", f"/ops/jobs/{jid}").json()
    assert j["status"] == "done" and j["progress"] == 1.0 and j["result"] == {"ok": 1} and j["worker"] == "w1" and j["attempts"] == 1
    assert j["started_at"] and j["finished_at"] and j["elapsed_seconds"] >= 0.05
    assert j["versions"]["app"] and "product_model" in j["versions"] and "frame_model" in j["versions"]      # model + pipeline versions in force
    lines = w.call("GET", f"/ops/jobs/{jid}/log").json()
    msgs = [x["message"] for x in lines["items"]]
    assert msgs[0].startswith("attempt 1 of 3 started on w1") and "found 12 shots" in msgs and msgs[-1] == "finished"
    joined = " ".join(msgs)
    assert "abc123" not in joined and "hunter2" not in joined and "eyJabc" not in joined and "token=***" in joined       # secrets never reach the log
    assert [x["id"] for x in lines["items"]] == sorted(x["id"] for x in lines["items"])
    tail = w.call("GET", f"/ops/jobs/{jid}/log?after={lines['items'][1]['id']}").json()                        # tailing
    assert len(tail["items"]) == len(msgs) - 2 and tail["next_after"] == lines["next_after"] and tail["job_status"] == "done"
    assert w.call("GET", f"/ops/jobs/{jid}").json()["log_lines"] == len(msgs)
    assert w.call("GET", "/ops/jobs/nope/log").status_code == 404


def test_log_is_append_only_capped_and_never_fails_the_job(ops, monkeypatch):
    w = ops
    jid = mk(w, episode_id=w.ep.id)
    monkeypatch.setattr(jobs, "MAX_LOG_LINES", 5)
    for i in range(9):
        jobs.log(jid, f"line {i}")
    rows = w.db.scalars(select(M.JobLog.message).where(M.JobLog.job_id == jid).order_by(M.JobLog.id)).all()
    assert len(rows) == 6 and rows[-1].startswith("log truncated")
    jobs.log("00000000-0000-0000-0000-000000000000", "to a job that does not exist")        # swallowed, not raised
    for route in ("PATCH", "PUT", "DELETE", "POST"):
        assert w.call(route, f"/ops/jobs/{jid}/log").status_code in (404, 405)               # no way to edit or delete lines through the API


def test_retry_and_cancel(ops, monkeypatch):
    w = ops
    jid = mk(w, episode_id=w.ep.id)
    c = w.call("POST", f"/ops/jobs/{jid}/cancel")
    assert c.status_code == 200 and c.json()["status"] == "cancelled"
    assert w.call("POST", f"/ops/jobs/{jid}/cancel").status_code == 409                   # already finished
    r = w.call("POST", f"/ops/jobs/{jid}/retry")
    assert r.status_code == 202 and r.json()["status"] == "queued" and r.json()["id"] != jid
    assert w.call("POST", f"/ops/jobs/{r.json()['id']}/retry").status_code == 409         # still queued: nothing to retry
    monkeypatch.setitem(tasks.HANDLERS, "similar_episode", lambda *_: 1 / 0)
    for _ in range(3):
        w.db.execute(update(M.Job).values(lease_until=None))
        w.db.commit()
        jobs.run_one("w")
    failed = w.call("GET", f"/ops/jobs?status=failed").json()["items"]
    assert len(failed) == 1 and "ZeroDivisionError" in failed[0]["error"] and failed[0]["attempts"] == 3
    log = [x["message"] for x in w.call("GET", f"/ops/jobs/{failed[0]['id']}/log").json()["items"]]
    assert sum("attempt failed, will retry" in m for m in log) == 2 and log[-1].startswith("failed: ZeroDivisionError")
    again = w.call("POST", f"/ops/jobs/{failed[0]['id']}/retry").json()
    assert again["status"] == "queued" and again["attempts"] == 0
    # retrying a failed analysis puts the episode back to "processing"
    ej = mk(w, "analyse_episode", episode_id=w.ep.id)
    w.db.execute(update(M.Job).where(M.Job.id == ej).values(status="failed"))
    w.db.execute(update(M.Episode).where(M.Episode.id == w.ep.id).values(status="review"))
    w.db.commit()
    assert w.call("POST", f"/ops/jobs/{ej}/retry").status_code == 202
    assert w.call("GET", f"/ops/episodes/{w.ep.id}").json()["status"] == "processing"


def test_cancelling_a_running_job_stops_it_at_the_next_report(ops, monkeypatch):
    import threading
    w = ops
    jid = mk(w, episode_id=w.ep.id)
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
    r = w.call("POST", f"/ops/jobs/{jid}/cancel").json()
    assert r["status"] == "running" and r["cancel_requested"] is True
    go.set()
    t.join(10)
    assert w.call("GET", f"/ops/jobs/{jid}").json()["status"] == "cancelled"


def test_a_worker_that_died_is_recovered_after_restart(ops, monkeypatch):
    """The lease is the only thing keeping a job 'running'. When the process is gone and the lease runs out, the next worker resumes it."""
    w = ops
    jid = mk(w, episode_id=w.ep.id)
    assert jobs.claim("worker-before-restart").id == jid                       # it starts, then the machine goes away
    row = w.call("GET", f"/ops/jobs/{jid}").json()
    assert row["status"] == "running" and row["worker"] == "worker-before-restart"
    assert jobs.run_one("worker-after-restart") is False                       # lease still valid: nobody steals it
    w.db.execute(update(M.Job).values(lease_until=utcnow() - timedelta(seconds=1)))
    w.db.commit()
    monkeypatch.setitem(tasks.HANDLERS, "similar_episode", lambda job, ctx: {"resumed": True})
    assert jobs.run_one("worker-after-restart") is True
    j = w.call("GET", f"/ops/jobs/{jid}").json()
    assert j["status"] == "done" and j["attempts"] == 2 and j["worker"] == "worker-after-restart" and j["result"] == {"resumed": True}
    log = [x["message"] for x in w.call("GET", f"/ops/jobs/{jid}/log").json()["items"]]
    assert "attempt 1 of 3 started on worker-before-restart" in log and "attempt 2 of 3 started on worker-after-restart" in log
    # and a job that died on its last allowed attempt is failed with an explanation, not left running for ever
    k = mk(w, "embed_brand", brand_id=w.br.id)
    w.db.execute(update(M.Job).where(M.Job.id == k).values(status="running", attempts=3, lease_until=utcnow() - timedelta(seconds=1), worker="gone"))
    w.db.commit()
    jobs.claim("anyone")
    w.db.expire_all()
    dead = w.call("GET", f"/ops/jobs/{k}").json()
    assert dead["status"] == "failed" and "stopped unexpectedly" in dead["error"]


def test_summary_and_heartbeat(ops, monkeypatch):
    w = ops
    mk(w, episode_id=w.ep.id)
    s = w.call("GET", "/ops/jobs/summary").json()
    assert s["by_status"]["queued"] == 1 and s["oldest_queued_seconds"] >= 0 and {"kind": "similar_episode", "status": "queued", "count": 1} in s["by_kind"]
    jobs.beat("w-test", every=0)
    jobs.beat("w-test", job_id=None, every=100)                                  # throttled: no second write
    beats = w.db.scalars(select(M.WorkerHeartbeat)).all()
    assert [b.worker for b in beats] == ["w-test"]
