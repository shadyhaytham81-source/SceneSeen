"""Shared scan crops, ratings and labels (backend/services/shared_feedback.py), against a stand-in for Supabase that
follows backend/db/004_shared_feedback.sql and 006_rating_reasons.sql. Never touches the real project."""
import io
import json
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl

os.environ["SUPABASE_URL"] = ""          # tests never touch the real database, whatever .env says

import httpx
import pytest
from PIL import Image

from backend.database import Database
from backend.schemas import Box, DetectedItem, ItemResults, MatchLabel, MatchResult, Product, Verdict
from backend.services.shared_feedback import SharedFeedbackLog

DB = Path(__file__).parent.parent / "backend/db"
SQL = (DB / "004_shared_feedback.sql").read_text() + (DB / "006_rating_reasons.sql").read_text()
KEYS = {"feedback_items": ("id",), "feedback_ratings": ("item_id", "product_id", "contributor"),
        "feedback_truth": ("item_id", "contributor"), "feedback_checks": ("item_id", "product_id", "contributor")}


class FakeSupabase:
    def __init__(self):
        self.tables = {t: {} for t in KEYS}
        self.files: dict[str, bytes] = {}
        for t in KEYS:                                   # the SQL file really creates these tables
            assert re.search(rf"create table {t} \(", SQL)
        assert "'scan-crops', 'scan-crops', false" in SQL  # and the bucket is private

    def __call__(self, req: httpx.Request) -> httpx.Response:
        assert req.headers["apikey"] == "secret"
        path, q = req.url.path, dict(parse_qsl(req.url.query.decode()))
        if path.startswith("/storage/v1/object/"):
            return self.storage(req, path)
        if path == "/rest/v1/rpc/feedback_storage_bytes":
            return httpx.Response(200, json=sum(len(b) for b in self.files.values()))
        table = path.removeprefix("/rest/v1/")
        if table not in self.tables:
            return httpx.Response(404, json={"code": "PGRST205"})
        rows = self.tables[table]
        if req.method == "POST":
            assert q["on_conflict"] == ",".join(KEYS[table])
            for row in json.loads(req.content):
                key = tuple(row[k] for k in KEYS[table])
                if table != "feedback_items":            # foreign key to feedback_items
                    assert (row["item_id"],) in self.tables["feedback_items"], "rating before its garment"
                rows[key] = {**rows.get(key, {}), **row}
                rows[key].setdefault("created_at", datetime.now(timezone.utc).isoformat())
            return httpx.Response(201)
        found = [r for r in rows.values() if all(self.match(r, k, v) for k, v in q.items()
                                                 if k not in ("select", "order", "limit", "offset", "on_conflict"))]
        if req.method == "DELETE":
            for r in found:
                rows.pop(tuple(r[k] for k in KEYS[table]))
                for t in ("feedback_ratings", "feedback_truth", "feedback_checks"):      # on delete cascade
                    self.tables[t] = {k: v for k, v in self.tables[t].items() if v["item_id"] != r["id"]}
            return httpx.Response(204)
        field, _, desc = q.get("order", "id").split(",")[0].partition(".")
        found.sort(key=lambda r: str(r.get(field)), reverse=desc == "desc")
        return httpx.Response(200, json=found[int(q.get("offset", 0)):][:int(q.get("limit", 1000))])

    @staticmethod
    def match(row, k, v):
        if v == "not.is.null":
            return row.get(k) is not None
        op, _, val = v.partition(".")
        return {"eq": lambda: str(row.get(k)) == val, "lt": lambda: str(row.get(k)) < val,
                "in": lambda: str(row.get(k)) in val.strip("()").split(",")}[op]()

    def storage(self, req, path):
        if req.method == "POST":
            assert req.headers["content-type"] == "image/jpeg"
            self.files[path.rsplit("/", 1)[1]] = req.content
            return httpx.Response(200)
        if req.method == "GET":
            assert "/authenticated/scan-crops/" in path
            name = path.rsplit("/", 1)[1]
            return httpx.Response(200, content=self.files[name]) if name in self.files else httpx.Response(400)
        for name in json.loads(req.content)["prefixes"]:
            self.files.pop(name, None)
        return httpx.Response(200)


@pytest.fixture
def team(tmp_path):
    fake = FakeSupabase()
    db = lambda: Database("https://x.supabase.co", "secret", transport=httpx.MockTransport(fake), retry_wait=0)
    return fake, (lambda name, cache: SharedFeedbackLog(db(), tmp_path / cache, name))


def scan(log, colour="red"):
    buf = io.BytesIO()
    Image.new("RGB", (2000, 1000), colour).save(buf, "PNG")
    item = DetectedItem(category="dress", label="Red dress", confidence=0.9, box=Box(x=0.1, y=0.1, w=0.8, h=0.8))
    product = Product(id="p1", brand_id="b", title="Dress", category="dress", product_url="https://shop/1")
    match = MatchResult(rank=1, similarity=0.7, label=MatchLabel.similar, product=product, link="/r/1")
    log.remember("scan1", buf.getvalue(), [ItemResults(item=item, matches=[match])])
    log.flush()
    return item.id


def test_one_persons_scan_is_rated_and_labelled_by_another(team):
    fake, make = team
    mona, omar = make("Mona", "a"), make("Omar", "b")
    iid = scan(mona)
    assert fake.tables["feedback_items"][(iid,)]["contributor"] == "Mona"
    assert Image.open(io.BytesIO(fake.files[f"{iid}.jpg"])).size[0] <= 384        # crops are kept small
    # Omar's backend never saw the scan: it finds it in Supabase, and downloads the crop
    assert [c["id"] for c in omar.crops()] == [iid]
    assert omar.crop_file(iid).read_bytes() == fake.files[f"{iid}.jpg"]
    assert omar.rate(iid, "p1", Verdict.yes) and omar.set_truth(iid, "dress", "red")
    assert mona.rate(iid, "p1", Verdict.no)
    omar.flush(); mona.flush()
    assert sorted((l.verdict.value, l.crop.parent.name) for l in mona.labels()) == [("no", "a"), ("yes", "a")]
    assert mona.truth()[iid]["type"] == "dress" and mona.truth()[iid]["contributor"] == "Omar"


def test_only_real_suggestions_can_be_rated(team):
    _, make = team
    log = make("Mona", "a")
    iid = scan(log)
    assert not log.rate(iid, "other", Verdict.yes)
    assert not log.rate("0" * 32, "p1", Verdict.yes)
    assert not log.rate("../../x", "p1", Verdict.yes) and log.crop_file("../../x") is None
    assert not log.set_truth("0" * 32, "dress", "red")


def test_taking_a_rating_back_and_changing_a_label(team):
    _, make = team
    log = make("Mona", "a")
    iid = scan(log)
    log.rate(iid, "p1", Verdict.yes); log.rate(iid, "p1", None); log.flush()
    assert log.labels() == []
    log.set_truth(iid, "dress", "red"); log.set_truth(iid, "skirt", "red")
    assert log.truth()[iid]["type"] == "skirt" and len(log.answers()) == 1


def test_old_crops_nobody_answered_are_deleted(team):
    fake, make = team
    log = make("Mona", "a")
    keep, drop = scan(log), scan(log, "blue")
    log.rate(keep, "p1", Verdict.mid); log.flush()
    old = (datetime.now(timezone.utc) - timedelta(days=40)).isoformat()
    for r in fake.tables["feedback_items"].values():
        r["created_at"] = old
    log._delete_unrated()
    assert set(fake.tables["feedback_items"]) == {(keep,)} and set(fake.files) == {f"{keep}.jpg"}
    assert log.storage_bytes() == len(fake.files[f"{keep}.jpg"])


def test_a_piece_of_another_garment_is_kept_out_of_the_scores(team):
    from fastapi.testclient import TestClient

    from backend import deps
    from backend.eval_scans import labelled
    from backend.main import app

    _, make = team
    log = make("Mona", "a")
    iid = scan(log)
    app.dependency_overrides[deps.get_feedback] = lambda: log
    try:
        http = TestClient(app)
        assert http.post(f"/label/items/{iid}", json={"type": "part_of_other", "colour": "red"}).status_code == 400
        assert http.post(f"/label/items/{iid}", json={"type": "part_of_other", "skip": True}).status_code == 204
        said = log.truth()[iid]
        assert (said["type"], said["colour"], said["skip"]) == ("part_of_other", None, True) and labelled(log) == []
        http.post(f"/label/items/{iid}", json={"skip": True, "type": "skirt"})            # a plain skip keeps no type
        assert log.truth()[iid]["type"] is None
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------- ratings with reasons (/label/rate)

def test_the_rating_follows_from_what_is_different():
    from backend.services.rating_rules import CLOSE_TYPES, close_to, verdict
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    for reasons, want in [("", "yes"), ("sleeves", "yes"), ("sleeves fit", "mid"), ("pattern", "mid"), ("colour", "mid"),
                          ("colour sleeves", "mid"), ("close_type", "mid"), ("close_type colour", "no"), ("colour pattern", "no"),
                          ("wrong_type", "no")]:
        assert verdict(set(reasons.split())).value == want, reasons
    for bad in ({"close_type", "wrong_type"}, {"brand"}):
        with pytest.raises(ValueError):
            verdict(bad)
    assert {t for pair in CLOSE_TYPES for t in pair} <= set(load_taxonomy().types)
    assert close_to("overshirt") == ["shirt", "jacket"] and close_to("dress") == []


@pytest.fixture
def rating(team):
    from types import SimpleNamespace

    from fastapi.testclient import TestClient

    from backend import deps
    from backend.main import app

    fake, make = team
    logs = {n: make(n, n) for n in ("Mona", "Omar")}
    iid, who = scan(logs["Mona"]), {"now": "Mona"}
    product = SimpleNamespace(image_url="https://shop/1.jpg")
    app.dependency_overrides[deps.get_feedback] = lambda: logs[who["now"]]
    app.dependency_overrides[deps.get_catalogue] = lambda: SimpleNamespace(images={"p1": ["https://shop/1.jpg", "https://shop/2.jpg"]})
    app.dependency_overrides[deps.get_store] = lambda: SimpleNamespace(products={"p1": product})
    yield TestClient(app), fake, logs, iid, who
    app.dependency_overrides.clear()


def test_results_are_rated_with_reasons_beside_the_old_ratings(rating):
    http, fake, logs, iid, who = rating
    assert http.get("/label/rate/items").json()["garments"] == []                  # only labelled garments
    logs["Mona"].set_truth(iid, "shirt", "striped"); logs["Mona"].rate(iid, "p1", Verdict.no); logs["Mona"].flush()
    [g] = http.get("/label/rate/items").json()["garments"]
    assert (g["type"], g["colour"], g["close"]) == ("Shirt / blouse", "Stripes", ["Overshirt"])
    assert g["chosen"] == {"type": "shirt", "colour": "striped"}
    assert g["products"] == [{"id": "p1", "photos": ["https://shop/1.jpg", "https://shop/2.jpg"], "tapped": True, "answer": None, "ai": None}]

    pair = {"item_id": iid, "product_id": "p1"}
    assert http.post("/label/rate", json={**pair, "reasons": ["fit", "colour"]}).json() == {"reasons": ["colour", "fit"], "verdict": "mid"}
    who["now"] = "Omar"
    page = http.get("/label/rate/items").json()
    assert page["garments"][0]["products"][0]["answer"] is None                    # one person's answer does not sway the next
    http.post("/label/rate", json=pair)
    http.post("/label/rate", json={**pair, "reasons": ["colour"]})                 # changed: replaces the first
    page = http.get("/label/rate/items").json()
    assert page["garments"][0]["products"][0]["answer"]["verdict"] == "mid" and page["agreement"] == {"pairs": 1, "same": 1}
    http.post("/label/rate", json={**pair, "cannot_tell": True, "reasons": ["colour"]})
    assert http.get("/label/rate/items").json()["agreement"]["pairs"] == 0
    assert len(fake.tables["feedback_checks"]) == 2
    assert [r["verdict"] for r in fake.tables["feedback_ratings"].values()] == ["no"]      # the old rating is untouched

    assert http.post("/label/rate", json={**pair, "reasons": ["brand"]}).status_code == 400
    assert http.post("/label/rate", json={**pair, "product_id": "other"}).status_code == 404


def test_the_photo_the_app_shows_comes_first(rating):
    from types import SimpleNamespace

    import numpy as np

    from backend import deps
    from backend.main import app
    from backend.services.catalogue import Catalogue

    http, fake, logs, iid, who = rating
    c = Catalogue.__new__(Catalogue)                                               # two photos: a red one, then a blue one
    c.index = SimpleNamespace(indices={"b": SimpleNamespace(embeddings=np.eye(2))})
    c.colour_reader = None
    c.rows, c.images = {"p1": [("b", 0), ("b", 1)]}, {"p1": ["red.jpg", "blue.jpg"]}
    app.dependency_overrides[deps.get_catalogue] = lambda: c
    app.dependency_overrides[deps.get_scan_service] = lambda: SimpleNamespace(embedder=SimpleNamespace(embed=lambda image: np.array([0.1, 0.9])))
    assert http.get(f"/label/rate/photos/{iid}").json()["p1"] == ["blue.jpg", "red.jpg"]
    assert http.get(f"/label/rate/photos/{'0' * 32}").json() == {}


def test_claudes_ratings_are_shown_apart_and_count_for_no_agreement(rating, team):
    http, fake, logs, iid, who = rating
    logs["Mona"].set_truth(iid, "shirt", "red"); logs["Mona"].flush()
    http.post("/label/rate", json={"item_id": iid, "product_id": "p1"})
    team[1]("Claude", "Claude").check(iid, "p1", ["colour"], Verdict.mid)
    page = http.get("/label/rate/items").json()
    [p] = page["garments"][0]["products"]
    assert p["answer"]["verdict"] == "yes" and p["ai"] == {"reasons": ["colour"], "verdict": "mid"}
    assert page["agreement"]["pairs"] == 0
    who["now"] = "Omar"
    assert http.get("/label/rate/items").json()["garments"][0]["products"][0]["answer"] is None      # not taken for a person's


def test_a_label_is_fixed_on_the_rating_page(rating):
    http, fake, logs, iid, who = rating
    logs["Mona"].set_truth(iid, "dress", "red")
    fix = lambda body: http.post(f"/label/rate/label/{iid}", json=body)
    assert fix({"type": "overshirt", "colour": "blue"}).json()["label"] == {
        "type": "Overshirt", "colour": "blue", "chosen": {"type": "overshirt", "colour": "blue"}, "close": ["Shirt / blouse", "Jacket"]}
    assert logs["Mona"].truth()[iid]["type"] == "overshirt"
    assert fix({"type": "shirt"}).status_code == 400
    assert fix({"skip": True, "type": "part_of_other"}).json() == {"label": None}
    assert http.get("/label/rate/items").json()["garments"] == []                  # left out from now on
    assert http.post(f"/label/rate/label/{'0' * 32}", json={"skip": True}).status_code == 404

    def refuse(*a, **k):
        raise ValueError("no")
    logs["Mona"].db.write = refuse                                                 # a label that is not saved is reported
    assert fix({"type": "dress", "colour": "red"}).status_code == 502


def test_without_its_table_the_page_says_what_to_run(rating):
    http, fake, logs, iid, who = rating
    del fake.tables["feedback_checks"]
    r = http.get("/label/rate/items")
    assert r.status_code == 503 and "006_rating_reasons.sql" in r.json()["detail"]
    assert http.post("/label/rate", json={"item_id": iid, "product_id": "p1"}).status_code == 502


def test_ratings_with_reasons_on_one_computer(tmp_path):
    from backend.services.feedback import FeedbackLog

    log = FeedbackLog(tmp_path)
    log.flush = lambda: None
    iid = scan(log)
    assert log.check(iid, "p1", ["colour"], Verdict.mid) and log.check(iid, "p1", [], None)
    assert [(c["reasons"], c["verdict"]) for c in log.checks()] == [([], None)]
    assert not log.check(iid, "other", [], Verdict.yes) and not log.check("../../x", "p1", [], Verdict.yes)
