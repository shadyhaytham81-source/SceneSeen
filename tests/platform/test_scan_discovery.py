"""Scanning arbitrary scenes: clothing proposals, bounded recognition, scene-crop relevance rules, region search, the scene-objects Lab."""
import io
import time

import numpy as np
import pytest
from PIL import Image
from sqlalchemy import select

from backend.db import models as M
from backend.routes import viewer
from backend.services import ai, publication, recognition, scene_objects as SO, similar
from .conftest import photo


# ---------------------------------------------------------------- pure rules (no models)
def test_body_regions_skip_the_head_and_split_upper_from_lower():
    (u, ub), (lo, lb) = SO.body_regions([.2, .1, .6, .9])
    assert u == "person-upper" and lo == "person-lower"
    assert ub[1] > .1 + .8 * .1 and ub[3] < lb[3] and lb[3] == .9 and ub[0] == lb[0] == .2


def test_person_proposals_ignore_weak_tiny_and_duplicate_people():
    dets = [("person", .5, [.1, .1, .5, .9]), ("person", .45, [.11, .1, .5, .9]), ("person", .05, [.6, .1, .9, .9]), ("person", .6, [.7, .1, .72, .15]),
            ("shirt", .9, [0, 0, 1, 1])]
    props = SO.person_proposals(dets, (100, 100))
    assert len(props) == 2 and {p.source for p in props} == {"person-upper", "person-lower"}


def test_owl_proposals_take_weak_clothing_but_not_other_things_or_page_sized_boxes():
    dets = [("hoodie", .17, [.1, .1, .4, .6]), ("hoodie", .1, [.1, .1, .4, .6]), ("sofa", .9, [.1, .1, .4, .6]), ("jacket", .5, [0, 0, 1, 1])]
    assert [(p.owl_class, p.source) for p in SO.owl_proposals(dets)] == [("hoodie", "owl")]


def prop(source="owl", score=.3, margin=1.0, cls="jacket", probs=None):
    return SO.Proposal([.1, .1, .5, .9], source, score, "x", cls if source == "owl" else None, probs or {}, margin)


def test_decide_rejects_what_does_not_look_like_clothing_and_keeps_owl_type():
    assert SO.decide(prop(margin=2))[0] == "jacket"
    assert SO.decide(prop(margin=-2)) is None                              # weak OWLv2 score and a face-like crop
    assert SO.decide(prop(score=.6, margin=-2))[0] == "jacket"             # a confident detector box is only dropped when clearly not clothing
    assert SO.decide(prop(score=.6, margin=-5)) is None
    body = prop("person-upper", .2, 1.0, probs={"shirt": .5, "dress": .3, "trousers": .2})
    assert SO.decide(body)[0] == "shirt"                                    # upper body regions only get upper-body garments
    assert SO.decide(prop("person-lower", .2, 1.0, probs={"shirt": .6, "trousers": .3, "shorts": .1}))[0] == "trousers"
    assert SO.decide(prop("person-upper", .2, -.5, probs={"shirt": 1.0})) is None


def test_two_jackets_stay_two_but_one_garment_is_not_reported_twice():
    j = lambda box, s, t="jacket": dict(type_id=t, box=box, score=s)
    out = SO.final_nms([j([.0, .1, .4, .9], .8), j([.5, .1, .9, .9], .7)])
    assert len(out) == 2                                                    # two people, two jackets
    assert len(SO.final_nms([j([.1, .1, .5, .9], .8, "shirt"), j([.12, .12, .5, .9], .6, "tshirt")])) == 1
    assert len(SO.final_nms([j([.1, .1, .6, .9], .8, "jacket"), j([.25, .2, .45, .8], .6, "shirt")])) == 2   # a shirt under a jacket stays


# ---------------------------------------------------------------- scene-crop similarity rules
def unit_orthogonal(v):
    e = np.zeros_like(v)
    e[-1] = 1.0
    o = e - v * float(e @ v)
    return o / np.linalg.norm(o)


@pytest.fixture
def shop(studio, fake_ai, jpg):
    """`w.add(title, type, colours, sim)` adds a product whose cosine to the query vector `w.v` is exactly `sim`."""
    w = studio
    w.v = fake_ai.embed_products([ai.crop(Image.open(io.BytesIO(jpg)), [.2, .2, .8, .9])])[0].astype(float)     # what the fake detector's box looks like

    def add(title, ptype, colors, sim=1.0):
        p = w.product(w.br, title, ptype, vec=sim * w.v + (1 - sim ** 2) ** .5 * unit_orthogonal(w.v))
        p.colors = colors
        w.db.commit()
        return p
    w.add = add
    return w


def titles(found):
    return [m["product"].title for m in found]


def test_scene_floor_is_lower_than_the_catalogue_floor_and_still_a_floor(shop, db):
    shop.add("Close tee", "tshirt", ["red"], .45)
    shop.add("Far tee", "tshirt", ["red"], .2)
    assert titles(similar.find(db, shop.v, "T-shirt", "tshirt", None, 6)[0]) == []
    assert titles(similar.find(db, shop.v, "T-shirt", "tshirt", None, 6, scene=True)[0]) == ["Close tee"]
    assert similar.floor(scene=True) < similar.floor() and similar.floor(scene=True) > .2


def test_scene_colour_gate_drops_a_clearly_different_single_colour_only(shop, db):
    shop.add("Red tee", "tshirt", ["red"], .8)
    shop.add("Blue tee", "tshirt", ["blue"], .9)
    shop.add("Blue and red tee", "tshirt", ["blue", "red"], .85)
    shop.add("Unknown colour tee", "tshirt", [], .7)
    found = titles(similar.find(db, shop.v, "Red t-shirt", "tshirt", "red", 6, scene=True)[0])
    assert "Blue tee" not in found and {"Red tee", "Blue and red tee", "Unknown colour tee"} <= set(found)
    assert "Blue tee" in titles(similar.find(db, shop.v, "Red t-shirt", "tshirt", "red", 6)[0])       # not a scene crop: only the old small nudge


def test_a_suit_is_not_answered_by_a_biker_jacket_but_by_tailored_ones(shop, db):
    shop.add("Leather biker jacket", "jacket", ["black"], .9)
    shop.add("Field jacket", "jacket", ["black"], .85)
    assert similar.find(db, shop.v, "Black suit", "suit", "black", 6, scene=True)[0] == []
    shop.add("Tailored wool jacket", "jacket", ["black"], .8)
    shop.add("Black blazer", "blazer", ["black"], .7)
    assert titles(similar.find(db, shop.v, "Black suit", "suit", "black", 6, scene=True)[0]) == ["Tailored wool jacket", "Black blazer"]
    assert "Leather biker jacket" in titles(similar.find(db, shop.v, "Black jacket", "jacket", "black", 6, scene=True)[0])      # a plain jacket query is unchanged


def test_new_garment_types_map_to_catalogue_types_without_crossing_categories(shop, db):
    shop.add("Zip hoodie", "hoodie", [], .9)
    shop.add("Plain tee", "tshirt", [], .9)
    shop.add("Denim shorts", "denim_shorts", [], .9)
    shop.add("Wide jeans", "jeans", [], .9)
    for tid, label, want in (("hoodie", "Hoodie", ["Zip hoodie"]), ("shorts", "Shorts", ["Denim shorts"]), ("trousers", "Trousers", ["Wide jeans"]),
                             ("polo", "Polo shirt", ["Plain tee"]), ("skirt", "Skirt", [])):
        assert titles(similar.find(db, shop.v, label, tid, None, 6, scene=True)[0]) == want, tid


# ---------------------------------------------------------------- bounded recognition and `discovery`
def test_scan_says_which_path_produced_what(shop, client, jpg):
    shop.add("Near shirt", "shirt", [], .9)
    s = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}).json()
    d = s["discovery"]
    assert d["mode"] == "unknown" and d["recognition"]["status"] == "unknown" and d["objects"] == {"source": "photo", "count": 1}
    assert d["similar"] == {"source": "live_catalogue", "count": 1} and set(d["timings_ms"]) == {"detection", "recognition", "similar"}
    assert client.get(f"/api/v1/scans/{s['id']}", headers={"x-scan-token": s["scan_token"]}).json()["discovery"] == d


def test_slow_recognition_never_delays_objects_and_similar(shop, client, jpg, monkeypatch):
    shop.add("Near shirt", "shirt", [], .9)
    monkeypatch.setattr(viewer, "RECOGNITION_BUDGET_S", .3)
    monkeypatch.setattr(recognition, "recognise", lambda db, im, ep=None: time.sleep(1.5) or {"outcome": "recognised", "candidates": []})
    t = time.perf_counter()
    s = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}).json()
    assert time.perf_counter() - t < 1.2                                    # did not wait for the 1.5 s recognition
    assert s["outcome"] == "unknown" and "too long" in s["reason"] and s["discovery"]["recognition"]["status"] == "timeout"
    assert s["discovery"]["mode"] == "unknown" and len(s["detected_items"]) == 1 and s["detected_items"][0]["similar"]


def test_a_detection_failure_keeps_recognition(shop, client, jpg, monkeypatch):
    def boom(im, trace=None):
        raise RuntimeError("detector exploded")
    monkeypatch.setattr(ai, "detect_objects", boom)
    s = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}).json()
    assert s["detected_items"] == [] and s["detection_note"] and s["discovery"]["objects"]["count"] == 0


# ---------------------------------------------------------------- region search
@pytest.fixture
def region_world(shop, client, jpg, monkeypatch, fake_ai):
    region_img = fake_ai.embed_products([Image.open(io.BytesIO(photo((200, 20, 20))))])[0].astype(float)
    shop.v = region_img
    shop.add("Red hoodie", "hoodie", ["red"], .9)
    monkeypatch.setattr(SO, "classify", lambda vecs: ([{"hoodie": .9, "shirt": .1}] * len(vecs), [3.0] * len(vecs)))
    monkeypatch.setattr(SO, "owl", lambda im: [])
    shop.scan = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}).json()
    shop.tok = {"x-scan-token": shop.scan["scan_token"]}
    return shop


def post_region(client, w, headers=None, data=None, files=None, sid=None):
    return client.post(f"/api/v1/scans/{sid or w.scan['id']}/region", headers=w.tok if headers is None else headers, data=data or {},
                       files=files or {"image": ("r.jpg", photo((200, 20, 20)))})


def test_region_search_returns_the_contract_shape(region_world, client):
    r = post_region(client, region_world, data={"label": ""})
    assert r.status_code == 200 and set(r.json()) == {"item"}
    it = r.json()["item"]
    assert set(it) == {"label", "category", "similar", "message"} and it["category"] == "fashion" and it["message"] is None
    assert [m["product"]["title"] for m in it["similar"]] == ["Red hoodie"] and it["similar"][0]["label"] == "Similar"
    assert set(it["similar"][0]) == {"label", "similarity", "product"}         # same shape as detected_items[].similar


def test_region_search_authorisation_and_input_limits(region_world, client):
    w = region_world
    assert post_region(client, w, headers={}).status_code == 404               # no token, not the owner
    assert post_region(client, w, headers={"x-scan-token": "x" * 32}).status_code == 404
    assert post_region(client, w, sid="00000000-0000-4000-8000-000000000000").status_code == 404
    assert post_region(client, w, files={"image": ("r.jpg", b"not an image")}).status_code == 415
    assert post_region(client, w, files={"image": ("r.jpg", b"\xff\xd8" + b"0" * (9 * 1024 * 1024))}).status_code == 413
    assert client.post(f"/api/v1/scans/{w.scan['id']}/region", headers=w.tok).status_code == 422          # image is required
    other = client.post("/api/v1/scans", files={"image": ("a.jpg", photo())}).json()
    assert post_region(client, w, headers={"x-scan-token": other["scan_token"]}).status_code == 404       # another guest's token


def test_region_search_is_never_stored_and_records_events(region_world, client, db):
    w = region_world
    before = db.scalar(select(__import__("sqlalchemy").func.count()).select_from(M.Scan))
    post_region(client, w, data={"surface": "mobile", "session_id": "sess-abcdefgh"})
    assert db.scalar(select(__import__("sqlalchemy").func.count()).select_from(M.Scan)) == before          # the region is not a new scan
    recs = db.scalars(select(M.AnalyticsEvent).where(M.AnalyticsEvent.kind == "recommendation_generated", M.AnalyticsEvent.recommendation_id.like(f"{w.scan['id']}:r%"))).all()
    assert len(recs) == 1 and recs[0].label == "similar" and recs[0].rank == 1 and recs[0].session_id == "sess-abcdefgh" and recs[0].product_id
    post_region(client, w)
    ids = {e.recommendation_id for e in db.scalars(select(M.AnalyticsEvent).where(M.AnalyticsEvent.recommendation_id.like(f"{w.scan['id']}:r%")))}
    assert ids == {f"{w.scan['id']}:r0", f"{w.scan['id']}:r1"}


def test_region_search_without_a_match_is_honest_and_counts_as_unmet_demand(region_world, client, db):
    w = region_world
    it = post_region(client, w, data={"label": "dress"}).json()["item"]
    assert it["similar"] == [] and it["message"] and it["label"] == "dress"
    ev = db.scalars(select(M.AnalyticsEvent).where(M.AnalyticsEvent.recommendation_id == f"{w.scan['id']}:r0")).all()
    assert len(ev) == 1 and ev[0].detail["empty"] is True and ev[0].product_id is None


def test_region_label_names_the_kind_and_unrecognisable_crops_get_no_filler(region_world, client, monkeypatch):
    w = region_world
    monkeypatch.setattr(SO, "classify", lambda vecs: ([{"shirt": 1.0}] * len(vecs), [-6.0] * len(vecs)))      # the crop does not look like clothing
    it = post_region(client, w).json()["item"]
    assert it["similar"] == [] and it["category"] is None and "could not tell" in it["message"]
    it = post_region(client, w, data={"label": "Red hoodie"}).json()["item"]                                     # the viewer's words name the kind
    assert [m["product"]["title"] for m in it["similar"]] == ["Red hoodie"]


# ---------------------------------------------------------------- Lab
def test_scene_objects_lab_shows_proposals_to_operators_only(shop, client, jpg, monkeypatch):
    op = shop.user("lab@x.co", "operator")
    monkeypatch.setattr(SO, "owl", lambda im: [("person", .5, [.1, .1, .6, .9])])
    monkeypatch.setattr(SO, "classify", lambda vecs: ([{"shirt": .8, "jacket": .2}] * len(vecs), [2.0] * len(vecs)))
    assert client.post("/api/v1/labs/scene-objects", files={"image": ("a.jpg", jpg)}).status_code == 401
    r = client.post("/api/v1/labs/scene-objects", files={"image": ("a.jpg", jpg)}, headers=shop.headers(op))
    assert r.status_code == 200
    j = r.json()
    assert {p["source"] for p in j["proposals"]} == {"person-upper", "person-lower"} and all("margin" in p and "accepted" in p for p in j["proposals"])
    assert j["objects"] and all("vec" not in o for o in j["objects"]) and j["rule"]["clothing_margin"] == SO.CLOTHING_MARGIN


# ---------------------------------------------------------------- boxes are fractions of the UPLOADED photo
def test_boxes_are_mapped_back_from_a_straightened_screen_to_the_photo(client, fake_ai, studio, monkeypatch):
    import cv2
    rng = np.random.default_rng(1)
    canvas = np.full((600, 800, 3), 25, np.uint8)
    canvas += rng.integers(0, 6, canvas.shape, dtype=np.uint8)
    cv2.rectangle(canvas, (200, 150), (600, 375), (200, 160, 120), -1)          # a 400 x 225 "TV" on a dark wall, left edge x=200, top y=150
    buf = io.BytesIO()
    Image.fromarray(canvas).save(buf, "JPEG")
    seen = {}

    def fake_detect(im, trace=None):
        seen["size"] = im.size
        return [dict(type_id="shirt", label="Shirt", category="fashion", score=.7, box=[.5, .5, 1.0, 1.0], color=None)]      # lower-right quarter of the SCREEN
    monkeypatch.setattr(ai, "detect_objects", fake_detect)
    box = client.post("/api/v1/scans", files={"image": ("a.jpg", buf.getvalue())}).json()["detected_items"][0]["box"]
    assert seen["size"][0] == 896                                                # the analysis really ran on the straightened screen
    # the screen spans x 0.25-0.75, y 0.25-0.625 of the photo; its lower-right quarter is x 0.5-0.75, y 0.4375-0.625
    assert box == pytest.approx([.5, .4375, .75, .625], abs=.03)



def test_curators_get_the_same_similar_products_as_viewers(shop, db):
    """The stored suggestions (Studio, published snapshot) and the live ones follow the same film-crop rules."""
    from backend.services import tasks
    close = shop.add("Close shirt", "shirt", [], .45)                # below the floor for catalogue photos
    shop.add("Far shirt", "shirt", [], .2)
    shot = shop.shots(shop.ep)[0]
    inst = M.ObjectInstance(episode_id=shop.ep.id, type_id="shirt", label="Shirt", category="fashion", relevance=.5)
    db.add(inst)
    db.flush()
    db.add(M.ObjectOccurrence(episode_id=shop.ep.id, instance_id=inst.id, shot_id=shot.id, start=shot.start, end=shot.end, box=[0, 0, .5, 1],
                              observed=True, embedding=shop.v.tolist()))
    db.commit()
    tasks.match_episode(inst.episode_id, only=[inst.id])
    db.expire_all()
    stored = [m.product_id for m in db.scalars(select(M.SimilarMatch).where(M.SimilarMatch.instance_id == inst.id).order_by(M.SimilarMatch.rank))]
    live = [m["product_id"] for m in similar.live(db, vector=shop.v, type_id=inst.type_id, label=inst.label, color=inst.color)]
    assert close.id in stored and stored == live
