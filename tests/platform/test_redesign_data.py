"""Data behind the redesigned screens: hotspots, episode search, report filters and markers."""
from sqlalchemy import select

from backend.db import models as M
from .conftest import live_similar
from backend.services.storage import storage


def test_hotspots_are_real_observations_and_close_with_the_episode(studio, client, jpg, fake_ai):
    w = studio
    sh = w.shots(w.ep)
    storage().put("private/frame/ff/f.jpg", jpg)
    for s in sh[:2]:
        w.db.add(M.ReferenceFrame(episode_id=w.ep.id, shot_id=s.id, time=s.start, image_key="private/frame/ff/f.jpg"))
    o = w.obj(w.ep, sh[:2], review="confirmed")
    live_similar(w, o, w.prod)
    w.db.scalar(select(M.ObjectOccurrence).where(M.ObjectOccurrence.shot_id == sh[1].id)).observed = False
    w.db.commit()
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer))
    [obj] = client.get(f"/api/v1/episodes/{w.ep.id}").json()["scenes"][0]["objects"]
    [spot] = obj["spots"]                                             # the copied (unobserved) appearance has no hotspot
    assert spot["box"] == [.1, .1, .5, .9] and "private/" not in spot["frame_url"]
    u = spot["frame_url"].replace("http://testserver", "")
    assert client.get(u).status_code == 200
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/unpublish", headers=w.headers(w.producer))
    assert client.get(u).status_code == 404


def test_player_qr_only_for_published_episodes(studio, client):
    w = studio
    u = f"/api/v1/episodes/{w.ep.id}/qr.svg"
    assert client.get(u).status_code == 404
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer))
    r = client.get(u)
    assert r.status_code == 200 and r.headers["content-type"].startswith("image/svg") and b"<svg" in r.content


def test_search_finds_published_episodes_only(studio, client):
    w = studio
    find = lambda q: [e["id"] for e in client.get(f"/api/v1/search?q={q}").json()["episodes"]]
    assert find("layali") == []
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer))
    assert find("layali") == [w.ep.id]


def test_report_filters_and_markers(studio, client):
    w = studio
    o = w.obj(w.ep, w.shots(w.ep)[:1])
    w.db.add(M.Placement(instance_id=o.id, product_id=w.prod.id, brand_id=w.br.id, evidence_kind="stylist", evidence="s", status="approved", reviewed_by=w.verifier.id))
    p2 = w.product(w.br, "Second")
    w.db.add_all([M.AnalyticsEvent(kind="impression", brand_id=w.br.id, product_id=w.prod.id, episode_id=w.ep.id), M.AnalyticsEvent(kind="impression", brand_id=w.br.id, product_id=p2.id)])
    w.db.commit()
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer))
    rep = lambda q="": client.get(f"/api/v1/brand/{w.br.id}/report{q}", headers=w.headers(w.partner)).json()
    assert rep()["engagement"]["impression"] == 2 and rep(f"?product_id={p2.id}")["engagement"]["impression"] == 1 and rep(f"?episode_id={w.ep.id}")["engagement"]["impression"] == 1
    assert rep(f"?product_id={p2.id}")["observed_screen_time"] == [] and len(rep()["observed_screen_time"]) == 1
    assert rep()["markers"][0]["label"] == "Layali S1 E1"


def test_a_tiny_crop_never_blocks_publishing():
    """Our own stored crop can be a few pixels high (a necklace far away). Only uploads have a minimum size."""
    import io

    import pytest
    from PIL import Image

    from backend.errors import ApiError
    from backend.services import imaging
    b = io.BytesIO()
    Image.new("RGB", (60, 14), "white").save(b, "JPEG")
    with pytest.raises(ApiError):
        imaging.decode(b.getvalue())
    assert imaging.decode(b.getvalue(), min_side=1).size == (60, 14)


def test_childrens_products_are_not_similar_to_adult_clothes():
    from backend.services.similar import CHILD
    for t in ("Off White Oversized Kids Tee", "Let Go Kid's Tee", "Boys Jacket", "Baby shoes", "تيشيرت أطفال"):
        assert CHILD.search(t), t
    for t in ("Boyfriend jeans", "Girlish crew tee", "White tee", "Babydoll dress"):
        assert not CHILD.search(t), t


def test_home_says_when_it_is_a_demo_and_scan_has_a_code(client):
    assert client.get("/api/v1/home").json()["demo"] is False
    r = client.get("/api/v1/scan/qr.svg")
    assert r.status_code == 200 and r.headers["content-type"].startswith("image/svg")


def test_a_t_shirt_is_not_a_shirt():
    from backend.services.catalogue import describe
    for title, cat in (("Cotton T-Shirt", ""), ("Crew tee", "T-Shirts"), ("White t shirt", ""), ("Everyday tee", "tshirt")):
        assert describe(title, cat, []).product_type == "tshirt", title
    for title in ("Linen shirt", "Button down shirt", "Men's shirts"):
        assert describe(title, "", []).product_type == "shirt", title


def test_a_confirmed_object_without_any_product_is_still_shown_to_viewers(studio, client):
    """The Office Hour bug: ten objects a person confirmed vanished from the public scene because no product matched them."""
    from backend.db import models as M
    w = studio
    o = w.obj(w.ep, w.shots(w.ep)[:1])
    o.review = "confirmed"
    w.db.commit()
    assert client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer)).status_code in (200, 201)
    objs = [x for s in client.get(f"/api/v1/episodes/{w.ep.id}").json()["scenes"] for x in s["objects"]]
    mine = [x for x in objs if x["instance_id"] == o.id]
    assert mine and mine[0]["exact"] is None and mine[0]["similar"] == []
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/unpublish", headers=w.headers(w.producer))
