"""Operator authorization for every /ops route, system health, and the dev-accounts command."""
from tests.platform.conftest import no_index
import re

import pytest
from sqlalchemy import func, select

from backend import __main__ as cli
from backend.db import models as M
from backend.db.session import session_scope
from backend.main import app
from backend.services import jobs

Z = "00000000-0000-4000-8000-000000000000"


def ops_routes():
    for path, item in app.openapi()["paths"].items():
        if path.startswith("/api/v1/ops"):
            for m in item:
                yield m.upper(), path


def fill(path):
    return re.sub(r"\{(\w+)\}", lambda m: {"scope": "publish"}.get(m[1], Z), path)


def test_there_are_ops_routes_to_protect():
    assert len(set(ops_routes())) >= 50


@pytest.mark.parametrize("who", ["viewer", "verifier", "producer", "stylist", "brand_owner", "inactive"])
def test_nobody_but_operators_and_admins_can_use_any_ops_route(studio, client, who):
    w = studio
    user = {"viewer": lambda: w.user("v@x.co"), "verifier": lambda: w.verifier, "producer": lambda: w.producer, "stylist": lambda: w.stylist,
            "brand_owner": lambda: w.partner, "inactive": lambda: w.user("gone@x.co", "operator", active=False)}[who]()
    h = w.headers(user)
    bad = []
    for method, path in sorted(set(ops_routes())):
        r = client.request(method, fill(path), headers=h, json={})
        want = 401 if who == "inactive" else 403
        if r.status_code != want:
            bad.append((method, path, r.status_code))
    assert not bad, bad


ADMIN_ONLY = ("/api/v1/ops/brands", "/api/v1/ops/sources", "/api/v1/ops/runs", "/api/v1/ops/adapters", "/api/v1/ops/products", "/api/v1/ops/health", "/api/v1/ops/analytics")


def test_role_split_operators_run_content_admins_run_control(ops):
    """operator: content + queue (+ labs); admin: everything, including hub, catalogue, health. Checked on every route."""
    w = ops
    bad = []
    for method, path in sorted(set(ops_routes())):
        r = w.client.request(method, fill(path), headers=w.headers(w.operator), json={})
        control = path.startswith(ADMIN_ONLY)
        if control and r.status_code != 403 or not control and r.status_code == 403:
            bad.append((method, path, r.status_code))
    assert not bad, bad
    for path in ("/ops/shows", "/ops/episodes", "/ops/jobs", "/ops/jobs/summary", "/ops/organizations", "/ops/me"):
        assert w.call("GET", path, who=w.operator).status_code == 200, path
    for path in ("/ops/brands", "/ops/sources", "/ops/runs", "/ops/adapters", "/ops/products", "/ops/products/quality", "/ops/health"):
        assert w.call("GET", path, who=w.operator).status_code == 403, path
        assert w.call("GET", path, who=w.admin).status_code == 200, path
    # admin sees all of the operator workspace too: other organisations' content, and creates content
    assert w.call("GET", f"/ops/episodes/{w.ep.id}", who=w.admin).status_code == 200
    assert w.call("POST", "/ops/shows", who=w.admin, json={"title": "By admin"}).status_code == 201


def test_operators_do_not_see_or_touch_catalogue_jobs(ops):
    w = ops
    from backend.db.session import session_scope
    with session_scope() as db:
        a = jobs.enqueue(db, "similar_episode", episode_id=w.ep.id).id
        b = jobs.enqueue(db, "embed_brand", brand_id=w.br.id).id
    seen = lambda who: {x["id"] for x in w.call("GET", "/ops/jobs", who=who).json()["items"]}
    assert seen(w.operator) == {a} and seen(w.admin) == {a, b}
    assert w.call("GET", f"/ops/jobs/{b}", who=w.operator).status_code == 404
    assert w.call("POST", f"/ops/jobs/{b}/cancel", who=w.operator).status_code == 404
    assert w.call("GET", f"/ops/jobs/{b}/log", who=w.operator).status_code == 404
    assert sum(w.call("GET", "/ops/jobs/summary", who=w.operator).json()["by_status"].values()) == 1
    assert w.call("POST", f"/ops/jobs/{b}/cancel", who=w.admin).status_code == 200


def test_admin_reads_any_brand_report_read_only_and_audited(ops):
    w = ops
    imported = w.call("POST", "/ops/brands", json={"name": "Imported Co"}).json()          # lands in SceneSeen Catalogue: nobody owns it
    r = w.call("GET", f"/ops/brands/{imported['id']}/report", who=w.admin)
    assert r.status_code == 200 and "engagement" in r.json()
    assert w.call("GET", f"/ops/brands/{imported['id']}/report", who=w.operator).status_code == 403
    assert w.client.get(f"/api/v1/brand/{imported['id']}/report", headers=w.headers(w.partner)).status_code == 404       # owners of other brands: no
    assert w.client.get(f"/api/v1/brand/{imported['id']}/report", headers=w.headers(w.admin)).status_code == 200            # existing brand route, admin
    assert w.client.get(f"/api/v1/brand/{imported['id']}/report.csv", headers=w.headers(w.admin)).status_code == 200
    acts = w.db.scalars(select(M.AuditLog).where(M.AuditLog.action == "report.viewed")).all()
    assert len(acts) == 3 and all(a.actor_id == w.admin.id and a.entity_id == imported["id"] for a in acts)
    # a member reading their own brand is not an "admin read"
    w.client.get(f"/api/v1/brand/{w.br.id}/report", headers=w.headers(w.partner))
    assert len(w.db.scalars(select(M.AuditLog).where(M.AuditLog.action == "report.viewed")).all()) == 3


def test_partner_verified_is_admin_only_audited_and_never_implied(ops):
    w = ops
    imported = w.call("POST", "/ops/brands", json={"name": "Imported Co"}).json()
    assert imported["partner_verified"] is False
    site = {"id": imported["id"]}
    p = w.call("POST", f"/ops/brands/{imported['id']}/sources", json={"kind": "manual"})
    prod = w.product(w.db.get(M.Brand, imported["id"]), "Imported tee")
    # every public serializer says false, and no public text calls the brand a partner
    pubs = ["/brands", f"/brands/{imported['slug']}", f"/products/{prod.id}", "/search?q=imported", "/products?q=tee", "/home"]
    def sweep():
        out = []
        for path in pubs:
            body = w.client.get("/api/v1" + path)
            assert body.status_code == 200, path
            out.append(body.text)
        return out
    texts = sweep()
    assert all('"partner_verified":true' not in t for t in texts) and '"partner_verified":false' in texts[1] + texts[2]
    assert all("partner" not in t.replace("partner_verified", "") .lower() for t in texts)
    assert w.client.get(f"/api/v1/brands/{imported['slug']}").json()["partner_verified"] is False
    assert w.client.get(f"/api/v1/products/{prod.id}").json()["brand"]["partner_verified"] is False
    # only an admin, with a note
    url = f"/api/v1/admin/brands/{imported['id']}/partner"
    assert w.client.put(url, headers=w.headers(w.operator), json={"verified": True, "note": "Contract 2026-12"}).status_code == 403
    assert w.client.put(url, headers=w.headers(w.partner), json={"verified": True, "note": "x" * 5}).status_code == 403
    assert w.client.put(url, headers=w.headers(w.admin), json={"verified": True}).status_code == 422
    assert w.client.put(url, headers=w.headers(w.admin), json={"verified": True, "note": "x"}).status_code == 422
    assert w.call("PATCH", f"/ops/brands/{imported['id']}", json={"partner_verified": True}).status_code == 422             # not settable by editing
    r = w.client.put(url, headers=w.headers(w.admin), json={"verified": True, "note": "Signed agreement, e-mail 3 Dec"})
    assert r.status_code == 200 and r.json()["partner_verified"] is True
    assert w.client.get(f"/api/v1/brands/{imported['slug']}").json()["partner_verified"] is True
    assert w.client.get(f"/api/v1/products/{prod.id}").json()["brand"]["partner_verified"] is True
    a = w.db.scalars(select(M.AuditLog).where(M.AuditLog.action == "brand.partner_verified")).all()
    assert len(a) == 1 and a[0].actor_id == w.admin.id and a[0].detail["note"] == "Signed agreement, e-mail 3 Dec"
    w.client.put(url, headers=w.headers(w.admin), json={"verified": False, "note": "Ended"})
    assert w.client.get(f"/api/v1/brands/{imported['slug']}").json()["partner_verified"] is False
    assert w.db.scalar(select(M.AuditLog).where(M.AuditLog.action == "brand.partner_removed")) is not None
    # brands added through an ingestion run or by the scraper stay unverified
    assert all(not b["partner_verified"] for b in w.client.get("/api/v1/brands").json()["items"])


def test_brand_owners_cannot_see_other_brands_through_their_own_api(ops):
    w = ops
    other = w.brand(w.org("brand", "Rival Org", w.user("rival@x.co")), "Rival")
    assert w.client.get(f"/api/v1/brand/{other.id}", headers=w.headers(w.partner)).status_code == 404
    assert [b["name"] for b in w.client.get("/api/v1/brand", headers=w.headers(w.partner)).json()["items"]] == ["Nile"]
    assert w.call("GET", f"/ops/brands/{other.id}", who=w.partner).status_code == 403          # and the operator API is closed to them
    assert w.call("GET", f"/ops/brands/{other.id}").status_code == 200


def test_roles_are_set_by_admins_only(ops):
    w = ops
    r = w.client.patch(f"/api/v1/admin/users/{w.outsider.id}", headers=w.headers(w.admin), json={"role": "operator"})
    assert r.status_code == 200 and r.json()["role"] == "operator"
    assert w.client.patch(f"/api/v1/admin/users/{w.outsider.id}", headers=w.headers(w.operator), json={"role": "admin"}).status_code == 403       # operators cannot promote
    assert w.client.patch(f"/api/v1/auth/me", headers=w.headers(w.stylist), json={"role": "operator"}).status_code in (404, 405, 422)


# ---------------------------------------------------------------- health

def test_health_reports_every_part(ops):
    w = ops
    jobs.beat("worker-1")
    h = w.call("GET", "/ops/health").json()
    assert h["status"] == "ok" and h["database"]["ok"] and h["database"]["migration"] == "0006" and h["database"]["pgvector"] and h["database"]["latency_ms"] >= 0
    st = h["storage"]
    assert st["kind"] == "local" and st["path"].endswith("files") and st["disk_free_gb"] > 0 and st["disk_total_gb"] >= st["disk_free_gb"] and "warning" in st
    assert h["worker"]["alive"] is True and h["worker"]["workers"][0]["worker"] == "worker-1" and h["worker"]["workers"][0]["alive"] and h["worker"]["heartbeat_age_seconds"] < 30
    assert set(h["queue"]) >= {"queued", "running", "done", "failed", "cancelled", "oldest_queued_seconds", "expired_leases"}
    names = {m["name"] for m in h["ai"]["models"]}
    assert h["ai"]["enabled"] is True and names == {"product encoder (OpenCLIP)", "scene encoder (DINOv2)"}
    assert all({"version", "loaded_in_api_process", "available"} <= set(m) for m in h["ai"]["models"])
    v = h["versions"]
    assert v["app"] and v["python"] and v["migration"] == "0006" and "SceneSeenBot" in v["ingest_user_agent"] and v["frame_model"]


def test_health_recognition_index_counts_and_degrades_without_a_worker(ops):
    w = ops
    no_index(w.db)
    empty = w.call("GET", "/ops/health").json()
    assert empty["recognition_index"]["reference_frames"] == 0 and empty["recognition_index"]["episodes_indexed"] == 0 and empty["recognition_index"]["last_indexed_at"] is None
    assert empty["worker"]["alive"] is False and empty["worker"]["heartbeat_age_seconds"] is None and empty["status"] == "ok"        # nothing waiting: not a problem
    for s in w.shots(w.ep)[:3]:
        w.db.add(M.ReferenceFrame(episode_id=w.ep.id, shot_id=s.id, time=s.start, image_key="private/frame/aa/x.jpg", embedding=[0.0] * 383 + [1.0],
                                  embedding_model="dinov2"))
    w.db.commit()
    with session_scope() as db:
        j = jobs.enqueue(db, "analyse_episode", episode_id=w.ep.id)
        jid = j.id
    w.db.execute(M.Job.__table__.update().where(M.Job.id == jid).values(status="done", finished_at=M.utcnow()))
    w.db.commit()
    idx = w.call("GET", "/ops/health").json()["recognition_index"]
    assert (idx["reference_frames"], idx["frames_with_vectors"], idx["episodes_indexed"], idx["published_episodes_indexed"]) == (3, 3, 1, 0)
    assert idx["avg_frames_per_episode"] == 3.0 and idx["last_indexed_at"] and idx["frame_models"] == ["dinov2"]
    w.ep.status = "published"
    w.db.commit()
    assert w.call("GET", "/ops/health").json()["recognition_index"]["published_episodes_indexed"] == 1
    with session_scope() as db:
        jobs.enqueue(db, "embed_brand", brand_id=w.br.id)
    h = w.call("GET", "/ops/health").json()
    assert h["status"] == "degraded" and "no worker" in h["worker"]["warning"] and h["queue"]["queued"] == 1 and h["queue"]["oldest_queued_seconds"] >= 0
    jobs.beat("w-late")
    assert w.call("GET", "/ops/health").json()["status"] == "ok"


# ---------------------------------------------------------------- dev-accounts

def run_cli(monkeypatch, *args, email="mate@x.co", name="Mate", pw="a long typed password", repeat=None):
    import getpass
    asked = []
    monkeypatch.setattr("builtins.input", lambda p="": (asked.append(p), email if "mail" in p else name)[1])
    pws = iter([pw, pw if repeat is None else repeat])
    monkeypatch.setattr(getpass, "getpass", lambda p="": (asked.append(p), next(pws))[1])
    monkeypatch.delenv("SCENESEEN_OPERATOR_PASSWORD", raising=False)
    cli.main(["dev-accounts", *args])
    return asked


def test_dev_accounts_creates_an_operator_who_can_sign_in(ops, monkeypatch, capsys, client):
    w = ops
    asked = run_cli(monkeypatch)
    out = capsys.readouterr().out
    assert "created operator account: mate@x.co" in out and "a long typed password" not in out          # never printed
    assert sum("assword" in p for p in asked) == 2                                                      # asked through getpass (no echo), twice
    u = w.db.scalar(select(M.User).where(M.User.email == "mate@x.co"))
    assert u.role == "operator" and u.active and u.password_hash.startswith("$argon2") and "typed" not in u.password_hash
    studio = w.db.scalar(select(M.Organization).where(M.Organization.slug == "sceneseen-studio"))
    assert w.db.scalar(select(M.Membership.role).where(M.Membership.user_id == u.id, M.Membership.org_id == studio.id)) == "owner"
    r = client.post("/api/v1/auth/login", json={"email": "mate@x.co", "password": "a long typed password"})
    assert r.status_code == 200 and r.json()["user"]["role"] == "operator"
    tok = {"Authorization": "Bearer " + r.json()["access_token"]}
    assert client.get("/api/v1/ops/me", headers=tok).status_code == 200
    # running it again updates (password change) instead of duplicating
    run_cli(monkeypatch, pw="another typed password")
    assert "updated operator account" in capsys.readouterr().out
    assert w.db.scalar(select(func.count()).select_from(M.User).where(M.User.email == "mate@x.co")) == 1
    assert client.post("/api/v1/auth/login", json={"email": "mate@x.co", "password": "a long typed password"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "mate@x.co", "password": "another typed password"}).status_code == 200


def test_dev_accounts_refuses_weak_or_mismatched_passwords_and_never_demotes_an_admin(ops, monkeypatch, capsys):
    w = ops
    with pytest.raises(SystemExit, match="10 characters"):
        run_cli(monkeypatch, pw="short")
    with pytest.raises(SystemExit, match="differ"):
        run_cli(monkeypatch, repeat="something else entirely")
    with pytest.raises(SystemExit, match="e-mail"):
        run_cli(monkeypatch, email="not-an-email")
    assert w.db.scalar(select(M.User).where(M.User.email == "mate@x.co")) is None
    run_cli(monkeypatch, email="admin@x.co")
    w.db.expire_all()
    assert w.db.scalar(select(M.User.role).where(M.User.email == "admin@x.co")) == "admin"             # kept
    with pytest.raises(SystemExit):
        cli.main(["dev-accounts", "--role", "root"])


def test_dev_accounts_list(ops, monkeypatch, capsys):
    w = ops
    run_cli(monkeypatch)
    capsys.readouterr()
    cli.main(["dev-accounts", "--list"])
    out = capsys.readouterr().out
    assert "mate@x.co" in out and "op@x.co" in out and "admin@x.co" in out and "password" not in out.lower() and "viewer" not in out
    assert "out@x.co" not in out and "$argon2" not in out
