import io

import numpy as np
import pytest
from PIL import Image
from sqlalchemy import func, select

from backend.db import models as M
from backend.services import ai, recognition, similar
from .conftest import photo


def test_no_ai_gives_a_clear_fallback(client, jpg, monkeypatch):
    import dataclasses
    from backend.settings import get_settings
    off = dataclasses.replace(get_settings(), ai="off")
    monkeypatch.setattr(ai, "get_settings", lambda: off)
    r = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)})
    assert r.status_code == 503 and "choose the show" in r.json()["error"]["message"]


@pytest.mark.parametrize("data,code", [(b"", 400), (b"not an image", 415), (b"GIF89a....", 415), (b"\xff\xd8\xff" + b"0" * 100, 415), (photo(size=(20, 20)), 422)])
def test_bad_photos(client, fake_ai, data, code):
    assert client.post("/api/v1/scans", files={"image": ("a.jpg", data)}).status_code == code


def test_oversized_photo(client, fake_ai):
    assert client.post("/api/v1/scans", files={"image": ("a.jpg", b"\xff\xd8" + b"0" * (9 * 1024 * 1024))}).status_code == 413


def test_unknown_content_still_offers_similar_products(studio, client, fake_ai, jpg):
    w = studio
    v = fake_ai.embed_products([ai.crop(Image.open(io.BytesIO(jpg)), [.2, .2, .8, .9])])[0]
    w.product(w.br, "Near shirt", vec=v)
    w.product(w.br, "Near shoes", "sneakers", vec=v)                # same look, wrong kind
    r = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}).json()
    assert r["outcome"] == "unknown" and r["scene"] is None and r["candidates"] == []
    [it] = r["detected_items"]
    assert [m["product"]["title"] for m in it["similar"]] == ["Near shirt"]
    assert all(m["label"] == "Similar" for m in it["similar"]) and "exact" not in str(it).lower()


def test_no_match_state(studio, client, fake_ai, jpg):
    far = np.zeros(512)
    far[400] = 1
    studio.product(studio.br, "Far shirt", vec=far)
    [it] = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}).json()["detected_items"]
    assert it["similar"] == [] and it["message"] == "No close match yet."


def _index(w, ep, pics):
    """Real ORB on real pictures; only the neural vector is faked."""
    from backend.services import imaging
    for sh, p in zip(w.shots(ep), pics):
        key, _ = imaging.store_public(p, "frame")
        w.db.add(M.ReferenceFrame(episode_id=ep.id, shot_id=sh.id, time=sh.start, image_key=key, embedding=ai.embed_frames([p])[0].tolist(), embedding_model=ai.FRAME_VERSION))
    w.db.commit()


def textured(seed, size=(640, 360)):
    rng = np.random.default_rng(seed)
    a = np.kron(rng.integers(0, 255, (18, 32, 3)), np.ones((20, 20, 1))).astype(np.uint8)
    return Image.fromarray(a).resize(size)


def as_file(im):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=90)
    return {"image": ("a.jpg", b.getvalue())}


@pytest.fixture
def indexed(studio, client, fake_ai, monkeypatch):
    w = studio
    monkeypatch.setattr(recognition, "MIN_COSINE", -1)
    w.pics = [textured(i) for i in range(4)]
    _index(w, w.ep, w.pics)
    o = w.obj(w.ep, w.shots(w.ep)[2:3])
    p = M.Placement(instance_id=o.id, product_id=w.prod.id, brand_id=w.br.id, evidence_kind="stylist", evidence="sheet", status="approved", submitted_by=w.stylist.id, reviewed_by=w.verifier.id)
    w.db.add(p)
    w.db.commit()
    w.c = client
    w.pub = lambda: client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer))
    return w


def test_recognised_scene_returns_that_scenes_exact_products(indexed):
    w = indexed
    w.pub()
    r = w.c.post("/api/v1/scans", files=as_file(w.pics[2])).json()
    assert r["outcome"] == "recognised" and r["scene"]["number"] == 2 and r["episode"]["id"] == w.ep.id
    assert r["scene"]["objects"][0]["exact"]["product"]["id"] == w.prod.id
    r = w.c.post("/api/v1/scans", files=as_file(w.pics[0])).json()
    assert r["outcome"] == "recognised" and r["scene"]["number"] == 1
    assert [o for o in r["scene"]["objects"] if o["exact"]] == []           # exact in another scene is not exact here


def test_perspective_photo_of_a_screen_is_recognised(indexed):
    import cv2
    w = indexed
    w.pub()
    a = np.asarray(w.pics[2])[..., ::-1]
    room = np.full((720, 1000, 3), 25, np.uint8)
    q = np.float32([[150, 120], [860, 70], [880, 560], [130, 520]])
    H = cv2.getPerspectiveTransform(np.float32([[0, 0], [640, 0], [640, 360], [0, 360]]), q)
    cv2.warpPerspective(a, H, (1000, 720), room, borderMode=cv2.BORDER_TRANSPARENT)
    r = w.c.post("/api/v1/scans", files=as_file(Image.fromarray(room[..., ::-1]))).json()
    assert r["outcome"] == "recognised" and r["scene"]["number"] == 2


def test_different_picture_is_rejected(indexed):
    indexed.pub()
    r = indexed.c.post("/api/v1/scans", files=as_file(textured(99))).json()
    assert r["outcome"] == "unknown" and r["episode"] is None


def test_unpublished_episodes_are_never_recognised(indexed):
    w = indexed
    assert w.c.post("/api/v1/scans", files=as_file(w.pics[2])).json()["outcome"] == "unknown"
    w.pub()
    w.c.post(f"/api/v1/studio/episodes/{w.ep.id}/unpublish", headers=w.headers(w.producer))
    r = w.c.post("/api/v1/scans", files=as_file(w.pics[2])).json()
    assert r["outcome"] == "unknown" and r["candidates"] == []


def test_manual_choice_and_ownership(indexed):
    w = indexed
    w.pub()
    r = w.c.post("/api/v1/scans", files=as_file(textured(99))).json()
    sc = w.scenes(w.ep)[1].id
    body = {"episode_id": w.ep.id, "scene_id": sc}
    u = f"/api/v1/scans/{r['id']}"
    assert w.c.patch(u, json=body).status_code == 404 and w.c.get(u).status_code == 404
    assert w.c.get(u, headers=w.headers(w.outsider)).status_code == 404
    ok = w.c.patch(u, json=body, headers={"X-Scan-Token": r["scan_token"]}).json()
    assert ok["outcome"] == "manual" and ok["scene"]["objects"][0]["exact"]
    other = w.episode(w.prod_org, "Hidden")
    assert w.c.patch(u, json={"episode_id": other.id}, headers={"X-Scan-Token": r["scan_token"]}).status_code == 404
    assert w.c.patch(u, json={"episode_id": w.ep.id, "scene_id": w.scenes(other)[0].id}, headers={"X-Scan-Token": r["scan_token"]}).status_code == 422


def test_history_belongs_to_the_account_and_photos_are_not_kept(indexed):
    w = indexed
    w.pub()
    from backend.settings import get_settings
    before = {p for p in get_settings().var_dir.rglob("*.jpg")}
    w.c.post("/api/v1/scans", files=as_file(textured(99)), headers=w.headers(w.partner))
    assert {p for p in get_settings().var_dir.rglob("*.jpg")} == before
    assert w.c.get("/api/v1/me/scans", headers=w.headers(w.partner)).json()["total"] == 1
    assert w.c.get("/api/v1/me/scans", headers=w.headers(w.outsider)).json()["total"] == 0


def test_saved_and_recommendations(studio, client):
    w = studio
    h = w.headers(w.partner)
    p2 = w.product(w.br, "Second shirt")
    w.product(w.br, "Shoes", "sneakers")
    for _ in range(2):
        assert client.put(f"/api/v1/me/saved/{w.prod.id}", headers=h).status_code == 204
    assert client.get("/api/v1/me/saved", headers=h).json()["total"] == 1
    assert w.db.scalar(select(func.count()).select_from(M.AnalyticsEvent).where(M.AnalyticsEvent.kind == "save")) == 1
    r = client.get("/api/v1/recommendations", headers=h).json()
    assert r["items"][0]["id"] == p2.id and w.prod.id not in [x["id"] for x in r["items"]] and "saved" in r["reason"]
    assert client.get("/api/v1/recommendations").json()["reason"] == "Popular on SceneSeen"
    assert client.delete(f"/api/v1/me/saved/{w.prod.id}", headers=h).status_code == 204
    assert client.get("/api/v1/me/saved", headers=h).json()["total"] == 0
    assert client.put(f"/api/v1/me/saved/00000000-0000-4000-8000-000000000000", headers=h).status_code == 404


def test_search_and_listing(studio, client):
    w = studio
    w.product(w.br, "100% wool coat", "coat")
    assert client.get("/api/v1/products?q=100%25").json()["total"] == 1              # % is text, not a wildcard
    assert client.get("/api/v1/products?q=%25").json()["total"] == 1
    assert client.get("/api/v1/products?q='; DROP TABLE users;--").json()["total"] == 0
    assert client.get("/api/v1/products?limit=1&offset=1").json()["total"] == 2
    assert client.get("/api/v1/products?limit=1000").status_code == 422
    assert client.get("/api/v1/search?q=shirt").json()["products"][0]["title"] == "White shirt"
    assert client.get("/api/v1/shows/not-a-show").status_code == 404
    assert client.get("/api/v1/products/not-a-uuid").status_code == 404
    assert set(client.get("/api/v1/products/not-a-uuid").json()["error"]) == {"code", "message"}
    assert client.get("/api/v1/home").status_code == 200 and client.get("/api/v1/facets").status_code == 200


def test_store_link_is_tracked_and_safe(studio, client):
    w = studio
    w.prod.url = "https://shop.example/p?ref=1"
    w.db.commit()
    r = client.get(f"/r/{w.prod.id}?l=similar&s=mobile", follow_redirects=False)
    assert r.status_code == 302 and r.headers["location"].startswith("https://shop.example/p?ref=1&utm_source=sceneseen")
    ev = w.db.scalars(select(M.AnalyticsEvent)).all()
    assert [(e.kind, e.label, e.surface, e.brand_id) for e in ev] == [("store_click", "similar", "mobile", w.br.id)]
    client.get(f"/r/{w.prod.id}?l=exact", follow_redirects=False)           # claiming "exact" where nothing is verified is not believed
    assert w.db.scalars(select(M.AnalyticsEvent).order_by(M.AnalyticsEvent.id.desc())).first().label is None
    client.get(f"/r/{w.prod.id}", headers={"User-Agent": "Googlebot"}, follow_redirects=False)
    client.head(f"/r/{w.prod.id}", follow_redirects=False)
    assert w.db.scalar(select(func.count()).select_from(M.AnalyticsEvent)) == 2
    w.prod.url = "javascript:alert(1)"
    w.db.commit()
    assert client.get(f"/r/{w.prod.id}", follow_redirects=False).status_code == 404


def test_report_counts_real_events_only(studio, client):
    w = studio
    o = w.obj(w.ep, w.shots(w.ep)[:3])
    w.db.add(M.Placement(instance_id=o.id, product_id=w.prod.id, brand_id=w.br.id, evidence_kind="stylist", evidence="s", status="approved", reviewed_by=w.verifier.id))
    w.db.commit()
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer))
    for _ in range(4):
        client.post("/api/v1/events/impressions", json={"product_ids": [w.prod.id, "junk"], "episode_id": w.ep.id, "label": "exact"}) if False else \
            client.post("/api/v1/events/impressions", json={"product_ids": [w.prod.id], "episode_id": w.ep.id, "label": "exact"})
    client.get(f"/api/v1/products/{w.prod.id}")
    client.get(f"/r/{w.prod.id}?e={w.ep.id}&l=exact", follow_redirects=False)
    other = w.episode(w.prod_org, "Elsewhere")                          # a scan of an episode without this brand must not count
    w.db.add_all([M.AnalyticsEvent(kind="scan", episode_id=w.ep.id), M.AnalyticsEvent(kind="qr_scan", episode_id=w.ep.id), M.AnalyticsEvent(kind="scan", episode_id=other.id),
                  M.AnalyticsEvent(kind="scan")])
    w.db.commit()
    r = client.get(f"/api/v1/brand/{w.br.id}/report", headers=w.headers(w.partner)).json()
    assert r["engagement"] == {"impression": 4, "product_view": 1, "store_click": 1, "save": 0, "scan": 1, "qr_scan": 1, "click_through_rate": .25}
    assert r["episodes"][0]["episode_id"] == w.ep.id and r["observed_screen_time"][0]["seconds"] == 30
    assert r["unavailable"] == ["audience_reach", "sales", "viewer_demographics"] and "Not enough activity" in r["insights"][0]
    for bad in ("revenue", "user_id", "@"):
        assert bad not in str({k: v for k, v in r.items() if k != "definitions"})
    csv_ = client.get(f"/api/v1/brand/{w.br.id}/report.csv", headers=w.headers(w.partner)).text
    assert "White shirt,4,1,1" in csv_
    assert client.get(f"/api/v1/brand/{w.br.id}/report?start=2020-01-01&end=2026-01-01", headers=w.headers(w.partner)).status_code == 422
    old = client.get(f"/api/v1/brand/{w.br.id}/report?start=2020-01-01&end=2020-02-01", headers=w.headers(w.partner)).json()
    assert old["engagement"]["click_through_rate"] is None
