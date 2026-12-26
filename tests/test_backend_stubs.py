"""App backend stubs (backend/): routes, roles, labelling rules and catalogue import.

Uses a fake detector and a fresh in-memory store per test; no models are downloaded.
"""
import os

os.environ["SUPABASE_URL"] = ""          # tests never touch the real database, whatever .env says

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend import deps
from backend.main import app
from backend.schemas import Box, Brand, DetectedItem, Episode, Show
from backend.services.embedder import Embedder
from backend.services.scan_service import ScanService
from backend.store import Store

IMAGE = b"fake-screen-photo"
ADMIN = {"X-User-Id": "admin1", "X-User-Role": "admin"}
VIEWER = {"X-User-Id": "viewer1", "X-User-Role": "viewer"}


class OneDressDetector:
    def detect(self, image):
        return [DetectedItem(category="dress", colour="red", confidence=0.9, box=Box(x=0.1, y=0.1, w=0.5, h=0.8))]


class FixedEmbedder(Embedder):
    """Scan frames and the 'match' product image share one vector; everything else is random."""
    def embed(self, image):
        return super().embed(b"same" if image in (IMAGE, b"https://img/match.jpg") else image)


@pytest.fixture
def env():
    store = Store()
    svc = ScanService(store, detector=OneDressDetector(), embedder=FixedEmbedder())
    app.dependency_overrides[deps.get_store] = lambda: store
    app.dependency_overrides[deps.get_scan_service] = lambda: svc
    app.dependency_overrides[deps.get_embedder] = lambda: svc.embedder
    from backend.services.analytics import AnalyticsService
    from backend.services.recommender import Recommender
    app.dependency_overrides[deps.get_analytics] = lambda: AnalyticsService(store)
    app.dependency_overrides[deps.get_recommender] = lambda: Recommender(store)
    brand = Brand(name="Test Brand")
    store.brands[brand.id] = brand
    show = Show(title="Test Show")
    ep = Episode(show_id=show.id, season=1, number=1)
    store.shows[show.id], store.episodes[ep.id] = show, ep
    yield TestClient(app), store, brand, ep
    app.dependency_overrides.clear()


TEMPLATE = (b"title,category,price,product_url,image_url,colour\n"
            b"Red dress,dress,1200,https://shop/red,https://img/match.jpg,red\n"
            b"Blue shirt,shirt,500,https://shop/blue,https://img/other.jpg,blue\n"
            b",dress,100,https://shop/x,,\n")


def _import(client, brand):
    return client.post(f"/brands/{brand.id}/catalogue", headers=ADMIN, data={"format": "template"},
                       files={"file": ("c.csv", TEMPLATE, "text/csv")})


def _scan(client, headers=None):
    r = client.post("/scans", files={"image": ("s.jpg", IMAGE, "image/jpeg")}, headers=headers or {})
    assert r.status_code == 201
    return r.json()["scan_id"]


def test_health(env):
    client, *_ = env
    assert client.get("/health").json()["status"] == "ok"


def test_import_reports_bad_rows(env):
    client, store, brand, _ = env
    r = _import(client, brand)
    assert r.status_code == 201
    assert r.json()["imported"] == 2 and r.json()["skipped_rows"] == [3]


def test_viewer_cannot_import(env):
    client, _, brand, _ = env
    r = client.post(f"/brands/{brand.id}/catalogue", headers=VIEWER, files={"file": ("c.csv", TEMPLATE)})
    assert r.status_code == 403


def test_scan_returns_similar_then_exact_after_approval(env):
    client, store, brand, ep = env
    _import(client, brand)
    sid = _scan(client)
    items = client.get(f"/scans/{sid}/results").json()["items"]
    assert len(items) == 1
    [m] = items[0]["matches"]                       # shirt is filtered out by category
    assert m["product"]["title"] == "Red dress" and m["label"] == "Similar"

    product_id = m["product"]["id"]
    stylist = {"X-User-Id": "sty1", "X-User-Role": "stylist"}
    v = client.post("/verified-items", headers=stylist, json={"episode_id": ep.id, "product_id": product_id}).json()
    assert v["status"] == "pending"
    assert client.post(f"/verified-items/{v['id']}/approve", headers=stylist).status_code == 403
    assert client.post(f"/verified-items/{v['id']}/approve", headers=ADMIN).json()["status"] == "approved"

    client.patch(f"/scans/{sid}", json={"episode_id": ep.id})
    m = client.get(f"/scans/{sid}/results").json()["items"][0]["matches"][0]
    assert m["label"] == "Exact"


def test_no_close_match_message(env):
    client, *_ = env                                 # no catalogue imported
    sid = _scan(client)
    item = client.get(f"/scans/{sid}/results").json()["items"][0]
    assert item["matches"] == [] and item["message"] == "no close match yet"


def test_episode_suggested_from_earlier_tagged_scan(env):
    client, _, _, ep = env
    first = _scan(client)
    client.patch(f"/scans/{first}", json={"episode_id": ep.id})
    r = client.post("/scans", files={"image": ("s.jpg", IMAGE)})
    assert r.json()["suggested_episode"]["id"] == ep.id


def test_redirect_records_click_and_report_aggregates(env):
    client, store, brand, _ = env
    _import(client, brand)
    sid = _scan(client, VIEWER)
    link = client.get(f"/scans/{sid}/results", headers=VIEWER).json()["items"][0]["matches"][0]["link"]
    r = client.get(link, headers=VIEWER, follow_redirects=False)
    assert r.status_code == 307 and "utm_source=sceneseen" in r.headers["location"]

    partner = {"X-User-Id": "bp1", "X-User-Role": "brand_partner", "X-Brand-Id": brand.id}
    rep = client.get(f"/brands/{brand.id}/report", headers=partner).json()
    assert rep["clicks"] == 1 and rep["views"] == 1
    assert "user_id" not in str(rep)


def test_other_users_scan_is_private(env):
    client, *_ = env
    sid = _scan(client, VIEWER)
    other = {"X-User-Id": "someone-else", "X-User-Role": "viewer"}
    assert client.get(f"/scans/{sid}/results", headers=other).status_code == 403


def test_recommendations_need_login(env):
    client, _, brand, _ = env
    _import(client, brand)
    assert client.get("/recommendations").status_code == 401
    assert len(client.get("/recommendations", headers=VIEWER).json()) == 2


def test_shopify_rows_and_variants():
    from backend.services.catalogue_importer import ShopifyImporter
    csv = (b"Handle,Title,Type,Variant Price,Image Src\n"
           b"red-dress,Red Dress,Dress,1500.00,https://img/1.jpg\n"
           b"red-dress,,,1500.00,https://img/2.jpg\n")
    store = Store()
    rep = ShopifyImporter(store, Embedder(), "https://brand.com/").run(csv, "b1")
    assert rep.imported == 1
    [p] = store.products.values()
    assert p.product_url == "https://brand.com/products/red-dress" and p.category == "dress"


def test_embedder_is_unit_length():
    v = Embedder().embed(b"x")
    assert v.shape == (Embedder.dim,) and abs(float(np.linalg.norm(v)) - 1) < 1e-5


# ---------------------------------------------------------------- app-facing behaviour

def test_redirect_still_works_when_the_match_is_gone(env):
    client, store, brand, _ = env
    _import(client, brand)
    link = client.get(f"/scans/{_scan(client)}/results").json()["items"][0]["matches"][0]["link"]
    store.matches.clear()                                                  # e.g. the server restarted
    assert client.get(link, follow_redirects=False).headers["location"].startswith("https://shop/red")
    assert client.get("/r/unknown", follow_redirects=False).status_code == 404
    assert store.clicks[-1].match_id is None


# ---------------------------------------------------------------- tap to fix

SHIRTS = (b"title,category,price,product_url,image_url,colour\n"
          b"Red dress,dress,1200,https://shop/red,https://img/match.jpg,red\n"
          b"Black shirt,shirt,500,https://shop/black,https://img/match.jpg,black\n"
          b"Blue shirt,shirt,500,https://shop/blue,https://img/match.jpg,blue\n")


@pytest.fixture
def fixable(env):
    client, store, brand, _ = env
    client.post(f"/brands/{brand.id}/catalogue", headers=ADMIN, data={"format": "template"},
                files={"file": ("c.csv", SHIRTS, "text/csv")})
    sid = _scan(client)
    item = client.get(f"/scans/{sid}/results").json()["items"][0]
    return client, store, sid, item


def _fix(client, sid, item_id, **choice):
    return client.post(f"/scans/{sid}/items/{item_id}/refine", json={"type": None, "colour": None, **choice})


def titles(res):
    return sorted(m["product"]["title"] for m in res["matches"])


def test_results_carry_the_detectors_guess(fixable):
    _, _, _, item = fixable
    assert item["guess"]["types"][0] == "dress" and item["chosen"] is None and titles(item) == ["Red dress"]


def test_the_guess_starts_with_what_the_detector_said():
    from backend.services.choices import guess
    coat = guess(DetectedItem(category="coat", label="Green coat", colour="green", confidence=0.5, box=Box(x=0, y=0, w=1, h=1)))
    assert coat.types[0] == "coat" and "blazer" in coat.types and len(coat.types) <= 5 and coat.colour == "green"
    unsure = guess(DetectedItem(category="shirt", label="Shirt", colour="blue", confidence=0.5, box=Box(x=0, y=0, w=1, h=1)))
    assert unsure.colour is None                                    # the viewer was not shown "blue", so it is not filled in


def test_the_viewer_can_change_type_and_colour(fixable):
    client, _, sid, item = fixable
    iid = item["item"]["id"]
    shirts = _fix(client, sid, iid, type="shirt").json()
    assert titles(shirts) == ["Black shirt", "Blue shirt"] and shirts["chosen"] == {"type": "shirt", "colour": None, "pattern": None}
    black = _fix(client, sid, iid, type="shirt", colour="black").json()
    assert titles(black) == ["Black shirt"] and not black["other_colours"]
    assert titles(client.get(f"/scans/{sid}/results").json()["items"][0]) == ["Black shirt"]      # the app reloads this
    back = _fix(client, sid, iid).json()
    assert titles(back) == ["Red dress"] and back["chosen"] is None


def test_no_product_in_that_colour_shows_other_colours(fixable):
    client, _, sid, item = fixable
    res = _fix(client, sid, item["item"]["id"], type="shirt", colour="green").json()
    assert titles(res) == ["Black shirt", "Blue shirt"] and res["other_colours"]


def test_tap_to_fix_checks_its_input(fixable):
    client, store, sid, item = fixable
    iid = item["item"]["id"]
    assert _fix(client, sid, iid, type="candle").status_code == 422              # not something people wear
    assert _fix(client, sid, iid, colour="sparkly").status_code == 422
    assert _fix(client, sid, "nope", type="shirt").status_code == 404
    store.item_vectors.clear()                                                     # e.g. the server restarted
    assert _fix(client, sid, iid, type="shirt").status_code == 409


def test_someone_elses_scan_cannot_be_fixed(env):
    client, store, brand, _ = env
    _import(client, brand)
    sid = _scan(client, VIEWER)
    iid = client.get(f"/scans/{sid}/results", headers=VIEWER).json()["items"][0]["item"]["id"]
    other = {"X-User-Id": "viewer2", "X-User-Role": "viewer"}
    assert client.post(f"/scans/{sid}/items/{iid}/refine", json={"type": "shirt"}, headers=other).status_code == 403


# ---------------------------------------------------------------- video scans

def _video(*shots, frames=30):
    """An mp4 of a few shots, each a still textured picture tinted (B, G, R)."""
    import tempfile

    import cv2

    rng = np.random.default_rng(0)
    texture = rng.integers(0, 120, (240, 320, 1), dtype=np.uint8)
    path = tempfile.mktemp(suffix=".mp4")
    out = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), 30, (320, 240))
    for tint in shots:
        for _ in range(frames):
            out.write(np.clip(texture + np.array(tint, np.uint8), 0, 255).astype(np.uint8))
    out.release()
    data = open(path, "rb").read()
    os.unlink(path)
    return data


def test_a_video_scan_stops_at_the_first_cut():
    from backend.services import clip

    stills = clip.stills(_video((0, 0, 130), (130, 0, 0)))          # red shot, then a cut to blue
    assert 1 <= len(stills) <= 3
    assert all(np.asarray(im)[..., 0].mean() > np.asarray(im)[..., 2].mean() for im in stills)    # all red (RGB)


def test_a_garment_seen_in_several_frames_is_voted_on():
    from backend.services.scan_service import combine

    def seen(category, confidence, x=0.1, colour=None):
        return DetectedItem(category=category, label=category.title(), colour=colour, colour_confidence=0.5,
                            confidence=confidence, box=Box(x=x, y=0.1, w=0.4, h=0.6))
    first = seen("shirt", 0.3, colour="blue")
    looks = [([first], [np.array([1.0, 0, 0])]),
             ([seen("jacket", 0.5, x=0.12, colour="black")], [np.array([0, 1.0, 0])]),
             ([seen("jacket", 0.5, x=0.11, colour="black"), seen("hat", 0.9, x=0.7)], [np.array([0, 1.0, 0]), np.ones(3)])]
    items, vectors = combine(looks)
    assert [(i.id, i.category, i.colour, i.label) for i in items] == [(first.id, "jacket", "black", "Black jacket")]
    assert np.allclose(vectors[0], np.array([1, 2, 0]) / np.sqrt(5))     # the hat only in one later frame is left out


def test_video_scans_through_the_api(env):
    client, store, *_ = env
    r = client.post("/scans", files={"image": ("s.mp4", _video((0, 0, 130)), "video/mp4")}, data={"kind": "video"})
    assert r.status_code == 201 and r.json()["still"].startswith("data:image/jpeg;base64,")
    sid = r.json()["scan_id"]
    assert store.scans[sid].input_kind == "video" and len(store.scan_results[sid]) == 1
    bad = client.post("/scans", files={"image": ("s.mp4", b"not a video", "video/mp4")}, data={"kind": "video"})
    assert bad.status_code == 415


def test_unreadable_photo_is_rejected(env):
    from functools import partial

    from backend.services.imaging import normalise
    client, store, *_ = env
    svc = ScanService(store, preprocess=partial(normalise, long_side=1280))
    app.dependency_overrides[deps.get_scan_service] = lambda: svc
    assert client.post("/scans", files={"image": ("s.jpg", b"not an image")}).status_code == 415
    assert store.scans == {}


def test_photo_is_resized_and_loses_its_metadata():
    import io

    from PIL import Image

    from backend.services.imaging import normalise
    exif = Image.Exif()
    exif[0x0112], exif[0x010F] = 6, "PhoneMaker"                           # rotated 90 degrees, camera brand
    buf = io.BytesIO()
    Image.new("RGB", (3000, 2000), "red").save(buf, "JPEG", exif=exif)
    out = Image.open(io.BytesIO(normalise(buf.getvalue(), 1280)))
    assert out.size == (853, 1280) and not out.getexif()


def test_media_serves_catalogue_photos_only(tmp_path):
    from types import SimpleNamespace

    from backend.services.catalogue import Catalogue
    (tmp_path / "images").mkdir()
    (tmp_path / "images" / "a.jpg").write_bytes(b"x")
    (tmp_path / "secret.jpg").write_bytes(b"x")
    cat = Catalogue.__new__(Catalogue)
    cat.index = SimpleNamespace(indices={"b": SimpleNamespace(brand_dir=tmp_path)})
    assert cat.image_file("b", "a.jpg") and not cat.image_file("b", "../secret.jpg") and not cat.image_file("x", "a.jpg")


# ---------------------------------------------------------------- ratings

@pytest.fixture
def rated(env, tmp_path):
    import io

    from PIL import Image

    from backend.services.feedback import FeedbackLog
    client, store, brand, _ = env
    buf = io.BytesIO()
    Image.new("RGB", (200, 100), "red").save(buf, "PNG")

    class Same(Embedder):
        def embed(self, image):
            return super().embed(b"same")
    log = FeedbackLog(tmp_path)
    svc = ScanService(store, detector=OneDressDetector(), embedder=Same(), feedback=log)
    app.dependency_overrides[deps.get_scan_service] = lambda: svc
    app.dependency_overrides[deps.get_embedder] = lambda: svc.embedder
    app.dependency_overrides[deps.get_feedback] = lambda: log
    _import(client, brand)
    sid = client.post("/scans", files={"image": ("s.png", buf.getvalue())}).json()["scan_id"]
    r = client.get(f"/scans/{sid}/results").json()["items"][0]
    return client, log, {"item_id": r["item"]["id"], "product_id": r["matches"][0]["product"]["id"]}


def test_ratings_become_labels_and_the_last_tap_counts(rated):
    from PIL import Image
    client, log, pair = rated
    for verdict in ("no", "yes"):
        assert client.post("/feedback", json={**pair, "verdict": verdict}).status_code == 204
    [label] = log.labels()
    assert label.verdict.value == "yes" and label.product_id == pair["product_id"]
    assert Image.open(label.crop).width < 200                              # only the garment is kept, not the photo
    client.post("/feedback", json={**pair, "verdict": None})
    assert log.labels() == []


def test_products_shown_after_tap_to_fix_can_be_rated(rated, env):
    client, log, pair = rated
    store = env[1]
    sid = next(iter(store.scans))
    res = client.post(f"/scans/{sid}/items/{pair['item_id']}/refine", json={"type": "shirt"}).json()
    shirt = res["matches"][0]["product"]["id"]
    assert client.post("/feedback", json={"item_id": pair["item_id"], "product_id": shirt, "verdict": "yes"}).status_code == 204


def test_only_real_suggestions_can_be_rated(rated):
    client, log, pair = rated
    assert client.post("/feedback", json={**pair, "product_id": "other", "verdict": "yes"}).status_code == 404
    assert client.post("/feedback", json={**pair, "item_id": "0" * 32, "verdict": "yes"}).status_code == 404
    assert client.post("/feedback", json={**pair, "item_id": "../../x", "verdict": "yes"}).status_code == 422
    assert log.labels() == []


def test_training_finds_a_real_pattern_and_ignores_noise():
    from backend.train_matcher import cross_validate, is_better
    rng = np.random.default_rng(1)
    unit = lambda v: v / np.linalg.norm(v, axis=1, keepdims=True)
    scans = np.repeat(np.arange(60), 5)
    q = unit(rng.standard_normal((300, 512)))
    p = unit(q + 1.2 * unit(rng.standard_normal((300, 512))))
    x = q * p
    part = x[:, :60].sum(1)                                                # viewers only care about some of the numbers
    plain, learned, wins = cross_validate(x, (part > np.median(part)).astype(float), scans)
    assert is_better(plain, learned, wins)
    plain, learned, wins = cross_validate(x, rng.integers(0, 2, 300).astype(float), scans)
    assert not is_better(plain, learned, wins)


# ---- what a scan looks for (wardrobe.py)

def _picked(*found, most=12):
    from backend.services.wardrobe import pick

    return [w.label for w, _, _ in pick(list(found), most)]


def test_unsure_clothes_count_when_worn():
    woman, blouse = ("woman", 0.6, [0.1, 0.1, 0.5, 1.0]), ("blouse", 0.25, [0.12, 0.4, 0.48, 1.0])
    assert _picked(woman, blouse) == ["Blouse"]
    assert _picked(blouse) == []                                    # nobody wears it: probably a cushion
    assert _picked(woman, ("necklace", 0.3, [0.25, 0.35, 0.35, 0.4])) == []          # weak jewellery is mostly wrong


def test_every_prominent_person_gets_a_garment():
    a, b = ("man", 0.6, [0.0, 0.1, 0.4, 1.0]), ("woman", 0.6, [0.6, 0.1, 1.0, 1.0])
    assert sorted(_picked(a, b, ("shirt", 0.5, [0.0, 0.4, 0.4, 1.0]), ("robe", 0.12, [0.6, 0.4, 1.0, 1.0]))) == ["Robe", "Shirt"]


def test_people_far_in_the_background_are_left_out():
    near, far = ("woman", 0.8, [0.0, 0.0, 0.6, 1.0]), ("man", 0.6, [0.8, 0.1, 0.9, 0.3])      # far: 1/30 of her size
    dress, shirt = ("dress", 0.5, [0.05, 0.3, 0.55, 1.0]), ("shirt", 0.5, [0.8, 0.15, 0.9, 0.3])
    assert _picked(near, far, dress, shirt) == ["Dress"]
    assert _picked(far, shirt) == ["Shirt"]                         # alone in the shot, he is the main person
    beside = ("man", 0.6, [0.6, 0.2, 0.95, 1.0])                   # half her size: still in the scene
    assert sorted(_picked(near, beside, dress, ("shirt", 0.5, [0.62, 0.3, 0.93, 0.7]))) == ["Dress", "Shirt"]
    poster = ("t-shirt", 0.5, [0.7, 0.05, 0.75, 0.1])               # nobody wears it and it is tiny
    assert _picked(near, dress, poster) == ["Dress"]


def test_one_garment_is_listed_once():
    man = ("man", 0.8, [0.0, 0.0, 0.6, 1.0])
    assert _picked(man, ("jacket", 0.5, [0.0, 0.2, 0.6, 0.8]), ("coat", 0.4, [0.0, 0.22, 0.6, 0.85])) == ["Jacket"]
    assert _picked(man, ("jacket", 0.5, [0.0, 0.2, 0.6, 0.8]), ("shirt", 0.35, [0.2, 0.25, 0.4, 0.75])) == ["Jacket", "Shirt"]
    assert _picked(man, ("shoes", 0.5, [0.1, 0.9, 0.2, 1.0]), ("shoes", 0.4, [0.25, 0.9, 0.35, 1.0])) == ["Shoes"]


def test_search_uses_supabase_and_falls_back_to_local_files():
    import httpx

    from backend.schemas import Box, DetectedItem, Product
    from backend.services.catalogue import Catalogue
    from backend.store import Store

    class Db:
        down = False

        def call(self, function, query, types, k):
            if self.down:
                raise httpx.ConnectError("no internet")
            row = {"image_url": "https://x/a.jpg", "colour_from_photo": False, "similarity": 0.7}
            return [{**row, "product_id": "blue", "colours": ["blue"], "score": 0.70},
                    {**row, "product_id": "red", "colours": ["red"], "score": 0.68},
                    {**row, "product_id": "added-later", "colours": [], "score": 0.60}]

    cat = Catalogue(Store())
    cat.store.products = {i: Product(id=i, brand_id="b", brand_name="B", title=i, category="dress", product_url="https://x") for i in ("blue", "red")}
    cat.store.db, cat.index.indices = Db(), {}
    dress = DetectedItem(category="dress", label="dress", confidence=0.5, box=Box(x=0, y=0, w=1, h=1), colour="red", colour_confidence=1)
    found = cat.search(np.ones(512, np.float32), dress, 5)
    assert [(p.id, p.image_url) for p, _ in found] == [("red", "https://x/a.jpg"), ("blue", "https://x/a.jpg")]
    Db.down = True
    assert cat.search(np.ones(512, np.float32), dress, 5) == []          # no local files here, but no crash either


def test_the_model_names_colours_and_only_shows_the_sure_ones():
    from backend.schemas import Box, DetectedItem
    from backend.services.detector import ModelColour

    def item(label):
        return DetectedItem(category="shirt", label=label, confidence=0.5, box=Box(x=0, y=0, w=1, h=1))

    class Reader:
        def read(self, vectors):
            return [("blue", float(v[0])) for v in vectors]

    colours = ModelColour.__new__(ModelColour)
    colours.reader = Reader()
    sure, unsure, watch = items = [item("Shirt"), item("T-shirt"), item("Watch")]
    colours.name(items, [np.array([p]) for p in (0.9, 0.3, 0.9)])
    assert (sure.label, sure.colour, sure.colour_confidence) == ("Blue shirt", "blue", 0.9)
    assert (unsure.label, unsure.colour, unsure.colour_confidence) == ("T-shirt", "blue", 0.3)
    assert (watch.label, watch.colour) == ("Watch", None)
    colours.name([], [])
