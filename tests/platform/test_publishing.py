from datetime import timedelta

import pytest
from .conftest import live_similar
from sqlalchemy import func, select

from backend.db import models as M
from backend.db.models import utcnow


@pytest.fixture
def p(studio, client, fake_ai):
    w = studio
    w.c = client
    w.post = lambda path, body=None, who=None: client.post("/api/v1/studio" + path, headers=w.headers(who or w.producer), json=body)
    o = w.obj(w.ep, w.shots(w.ep)[:1], review="confirmed")
    live_similar(w, o, w.prod)
    w.o = o
    return w


def test_no_rights_no_publishing(p):
    e = p.episode(p.prod_org, "Norights", rights=("analyse",))
    r = p.post(f"/episodes/{e.id}/publish")
    assert r.status_code == 409 and r.json()["error"]["code"] == "rights_missing"
    n = p.episode(p.prod_org, "Nothing", rights=())
    assert p.post(f"/episodes/{n.id}/analyse").status_code == 409
    assert p.c.put(f"/api/v1/studio/episodes/{n.id}/video?filename=a.mp4", headers=p.headers(p.producer), content=b"x").status_code == 409


def test_unreleased_episode_is_not_published(p):
    p.ep.release_at = utcnow() + timedelta(days=2)
    p.db.commit()
    assert p.post(f"/episodes/{p.ep.id}/publish").json()["error"]["code"] == "not_released"


def test_publish_version_rollback_unpublish(p):
    e = p.ep.id
    assert p.post(f"/episodes/{e}/publish").json()["version"] == 1
    assert p.c.get(f"/api/v1/episodes/{e}").json()["version"] == 1
    p.c.patch(f"/api/v1/studio/episodes/{e}/scenes/{p.scenes(p.ep)[0].id}", headers=p.headers(p.producer), json={"title": "Café"})
    assert p.c.get(f"/api/v1/episodes/{e}").json()["scenes"][0]["title"] == ""      # edits are not public until published
    assert p.post(f"/episodes/{e}/publish").json()["version"] == 2
    assert p.c.get(f"/api/v1/episodes/{e}").json()["scenes"][0]["title"] == "Café"
    assert p.post(f"/episodes/{e}/rollback", {"version": 1}).status_code == 200
    assert p.c.get(f"/api/v1/episodes/{e}").json()["scenes"][0]["title"] == ""
    assert p.post(f"/episodes/{e}/rollback", {"version": 9}).status_code == 404
    assert p.post(f"/episodes/{e}/unpublish").status_code == 200
    assert p.c.get(f"/api/v1/episodes/{e}").status_code == 404
    assert p.c.get("/api/v1/shows").json()["items"] == []


def test_expired_rights_hide_the_episode(p):
    e = p.ep.id
    p.post(f"/episodes/{e}/publish")
    g = p.db.scalar(select(M.RightsGrant).where(M.RightsGrant.episode_id == e, M.RightsGrant.scope == "publish"))
    g.valid_until = utcnow() - timedelta(seconds=1)
    p.db.commit()
    assert p.c.get(f"/api/v1/episodes/{e}").status_code == 404
    assert p.c.get(f"/api/v1/scenes/{p.scenes(p.ep)[0].id}").status_code == 404


def test_public_episode_exposes_nothing_private(p):
    p.post(f"/episodes/{p.ep.id}/publish")
    t = p.c.get(f"/api/v1/episodes/{p.ep.id}").text
    for secret in ("private/", "video_key", "evidence", "submitted_by", "detection_score", "@x.co"):
        assert secret not in t


def test_qr_lifecycle(p):
    e = p.ep.id
    sh = p.db.scalar(select(M.Show)).id
    sc = p.scenes(p.ep)[0].id
    mk = lambda **b: p.post(f"/shows/{sh}/qr", b)
    assert mk(kind="episode").status_code == 422 and mk(kind="scene", episode_id=e).status_code == 422 and mk(kind="campaign").status_code == 422
    other = p.episode(p.other_org, "Else")
    assert mk(kind="episode", episode_id=other.id).status_code in (403, 404)
    qs, qe, qc = mk(kind="show").json(), mk(kind="episode", episode_id=e).json(), mk(kind="scene", episode_id=e, scene_id=sc).json()
    assert qe["url"] == f"http://localhost:3000/q/{qe['code']}"
    assert p.c.get(f"/api/v1/qr/{qe['code']}").json()["error"]["code"] == "qr_unpublished"
    p.post(f"/episodes/{e}/publish")
    assert p.c.get(f"/api/v1/qr/{qe['code']}").json()["path"] == f"/episodes/{e}"
    assert p.c.get(f"/api/v1/qr/{qc['code']}").json()["path"] == f"/scenes/{sc}"
    assert p.c.get(f"/api/v1/qr/{qs['code']}").json()["path"] == "/shows/layali"
    assert p.c.get("/api/v1/qr/nothing").status_code == 404
    n = lambda: p.db.scalar(select(func.count()).select_from(M.AnalyticsEvent).where(M.AnalyticsEvent.kind == "qr_scan"))
    assert n() == 0                                     # resolving (link previews) is not a scan
    assert p.c.post(f"/api/v1/qr/{qe['code']}/scan").status_code == 204 and n() == 1
    for ext, magic in (("png", b"\x89PNG"), ("svg", b"<?xml")):
        r = p.c.get(f"/api/v1/studio/qr/{qe['id']}/image.{ext}", headers=p.headers(p.producer))
        assert r.status_code == 200 and r.content.startswith(magic)
    assert p.c.get(f"/api/v1/studio/qr/{qe['id']}/image.png", headers=p.headers(p.outsider)).status_code in (403, 404)
    assert p.post(f"/qr/{qe['id']}/revoke").json()["active"] is False
    assert p.c.get(f"/api/v1/qr/{qe['code']}").json()["error"]["code"] == "qr_inactive"
    assert p.c.post(f"/api/v1/qr/{qe['code']}/scan").status_code == 404


def test_qr_image_really_encodes_the_url(p):
    import cv2
    import numpy as np
    sh = p.db.scalar(select(M.Show)).id
    q = p.post(f"/shows/{sh}/qr", {"kind": "show"}).json()
    png = p.c.get(f"/api/v1/studio/qr/{q['id']}/image.png", headers=p.headers(p.producer)).content
    text, *_ = cv2.QRCodeDetector().detectAndDecode(cv2.imdecode(np.frombuffer(png, np.uint8), 1))
    assert text == q["url"]


def test_scene_boundaries_snap_to_cuts_and_keep_ids(p):
    e = p.ep.id
    first = p.scenes(p.ep)[0].id
    put = lambda b: p.c.put(f"/api/v1/studio/episodes/{e}/boundaries", headers=p.headers(p.producer), json={"boundaries": b}).json()
    t = put([11.3, 20.4, 29.9])
    assert [s["start"] for s in t["scenes"]] == [0, 10, 20, 30] and t["scenes"][0]["id"] == first
    assert all(s["scene_id"] for s in t["shots"])
    t = put([])
    assert len(t["scenes"]) == 1 and t["scenes"][0]["id"] == first and {s["scene_id"] for s in t["shots"]} == {first}


def test_export_neutralises_formulas(p):
    p.c.patch(f"/api/v1/studio/episodes/{p.ep.id}/objects/{p.o.id}", headers=p.headers(p.producer), json={"label": "=HYPERLINK(1)"})
    t = p.c.get(f"/api/v1/studio/episodes/{p.ep.id}/export.csv", headers=p.headers(p.producer)).text
    assert "'=HYPERLINK" in t


def test_studio_show_search(p):
    find = lambda q: [s["title"] for s in p.c.get(f"/api/v1/studio/shows?q={q}", headers=p.headers(p.producer)).json()["items"]]
    assert find("layal") == ["Layali"] and find("nothing") == [] and find("%25") == []


def test_integration_cues(p):
    k = p.c.post("/api/v1/admin/api-clients", headers=p.headers(p.admin), json={"org_id": p.prod_org.id, "name": "player"}).json()["key"]
    p.post(f"/episodes/{p.ep.id}/publish")
    h = {"X-API-Key": k}
    [cue] = p.c.get(f"/api/v1/integration/v1/episodes/{p.ep.id}/cues", headers=h).json()["cues"]
    assert cue["start"] == 0 and cue["exact_count"] == 0 and cue["similar_count"] == 1
    assert p.c.get(f"/api/v1/integration/v1/episodes/{p.ep.id}/at?t=5", headers=h).json()["scene"]["number"] == 1
