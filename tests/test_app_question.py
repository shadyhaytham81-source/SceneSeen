"""The quick question ("Pick the closest one") and the product cut-outs."""
import os

os.environ["SUPABASE_URL"] = ""          # tests never touch the real database, whatever .env says

import json
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image

from backend.services import options
from backend.services.cutouts import Cutouts, looks_good

from .test_backend_stubs import _fix, _scan, env, fixable, titles  # noqa: F401  (fixtures)


class SaysDressOrSkirt:
    def __init__(self, chances):
        self.said = chances

    def chances(self, item, vector):
        return self.said


def _service(client):
    from backend import deps
    from backend.main import app

    return app.dependency_overrides[deps.get_scan_service]()


def test_a_clear_garment_is_not_asked_about():
    assert options.to_ask({"dress": 0.9, "skirt": 0.1}) == []
    assert options.to_ask({"dress": 1.0}) == [] and options.to_ask({}) == []


def test_at_most_three_likely_types_are_offered():
    assert options.to_ask({"shirt": 0.4, "polo": 0.3, "tshirt": 0.2, "top": 0.1}) == ["shirt", "polo", "tshirt"]
    assert options.to_ask({"shirt": 0.6, "polo": 0.39, "tshirt": 0.01}) == ["shirt", "polo"]


def _cut(top, bottom, left, right, soft=0):
    a = np.zeros((100, 100), np.uint8)
    a[top:bottom, left:right] = 255
    if soft:
        a[top:bottom, left:left + soft] = 128
    return a


def test_only_clean_cutouts_are_used():
    assert looks_good(_cut(10, 100, 30, 70))                 # a person standing on the bottom edge
    assert not looks_good(_cut(0, 100, 0, 100))              # a close-up: nothing was removed
    assert not looks_good(_cut(45, 55, 45, 55))              # a scrap
    assert not looks_good(_cut(20, 100, 0, 50))              # cut off by the side of the photo
    assert not looks_good(_cut(10, 100, 30, 70, soft=20))    # the edge was not found


def test_a_computer_without_the_tool_has_no_cutouts(tmp_path, monkeypatch):
    monkeypatch.setattr("backend.services.cutouts.shutil.which", lambda name: None)
    photo = tmp_path / "p.jpg"
    Image.new("RGB", (20, 30), "red").save(photo)
    assert Cutouts(tmp_path / "out").get(photo) is None


def test_a_cutout_is_made_once_and_a_bad_one_remembered(tmp_path, monkeypatch):
    made = []

    def cut(self, photo, done):
        made.append(photo.name)
        if photo.name == "good.jpg":
            done.write_bytes(b"x")
            return True
        return False

    monkeypatch.setattr(Cutouts, "_compile", lambda self: tmp_path / "tool")
    monkeypatch.setattr(Cutouts, "_cut", cut)
    c = Cutouts(tmp_path)
    for name in ("good.jpg", "bad.jpg"):
        (tmp_path / name).write_bytes(b"photo")
    assert c.get(tmp_path / "good.jpg") == c.get(tmp_path / "good.jpg") != None      # noqa: E711
    assert c.get(tmp_path / "bad.jpg") is None and c.get(tmp_path / "bad.jpg") is None
    assert made == ["good.jpg", "bad.jpg"]


def test_no_question_without_an_opinion_and_none_for_strangers(fixable):  # noqa: F811
    client, _, sid, item = fixable
    iid = item["item"]["id"]
    assert client.get(f"/scans/{sid}/items/{iid}/options").json() == []
    assert client.get(f"/scans/{sid}/items/nope/options").status_code == 404


def test_the_question_offers_products_and_its_answer_is_kept_apart(fixable, tmp_path):  # noqa: F811
    client, _, sid, item = fixable
    iid = item["item"]["id"]
    svc = _service(client)
    svc.opinion, svc.question_log = SaysDressOrSkirt({"dress": 0.5, "shirt": 0.4, "watch": 0.1}), tmp_path / "taps.jsonl"
    found = client.get(f"/scans/{sid}/items/{iid}/options").json()
    assert [o["type"] for o in found] == ["dress", "shirt"]          # no watch is sold here, so it is not offered
    _fix(client, sid, iid, type="shirt")                             # a correction is not an answer
    assert not svc.question_log.exists()
    _fix(client, sid, iid, type="shirt", asked=True)
    kept = [json.loads(x) for x in svc.question_log.read_text().splitlines()]
    assert [(k["item_id"], k["type"]) for k in kept] == [(iid, "shirt")]
    assert client.get(f"/scans/{sid}/items/{iid}/options").json() == []     # answered: not asked again


def test_an_example_with_a_clear_photo_is_preferred(fixable):  # noqa: F811
    client, _, sid, item = fixable
    iid = item["item"]["id"]
    svc = _service(client)
    svc.opinion = SaysDressOrSkirt({"dress": 0.5, "shirt": 0.4})
    first = {o["type"]: o["product"]["id"] for o in client.get(f"/scans/{sid}/items/{iid}/options").json()}
    svc.clear_photo = lambda p: p.id not in first.values()
    again = {o["type"]: o["product"]["id"] for o in client.get(f"/scans/{sid}/items/{iid}/options").json()}
    assert set(again) == set(first) and again != first
