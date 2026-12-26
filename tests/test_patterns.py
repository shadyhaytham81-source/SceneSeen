"""Stripes, checks and other patterns: naming them, ranking by them and choosing one."""
import os

os.environ["SUPABASE_URL"] = ""          # tests never touch the real database, whatever .env says

import re
from pathlib import Path

import numpy as np
import pytest

from backend.schemas import DetectedItem, Product
from backend.services.choices import patterns, wearable_types
from sceneseen.commercial.clip_pattern import PATTERNS, ClipPattern, named, unclear

from .test_backend_stubs import _fix, env, fixable, titles  # noqa: F401  (fixtures)
from .test_closest_colour import catalogue, look


@pytest.mark.parametrize("title, want", [
    ("Blue Striped Shirt", "striped"), ("Pinstripe Trousers", "striped"), ("Plaid Flannel", "checked"), ("Printed Floral Dress", "floral"),
    ("Leopard Print Skirt", "animal_print"), ("Basic Hoodie", None), ("Striped Floral Top", None), ("Checkout Tee", None)])
def test_the_name_says_the_pattern(title, want):
    assert named(title) == want


def test_a_vague_name_teaches_nothing():
    assert unclear("Geometric Shirt") and unclear("Striped Floral Top") and not unclear("Striped Shirt") and not unclear("Basic Hoodie")


class Words:
    """An encoder whose space has one direction per pattern."""
    model_name = "test"

    def embed_text(self, prompts):
        from sceneseen.commercial.clip_pattern import WORDS
        return np.stack([np.eye(len(PATTERNS))[next(i for i, p in enumerate(PATTERNS) if any(w in q for w in WORDS[p]))] for q in prompts])


def test_only_a_clear_pattern_is_told():
    reader = ClipPattern(Words())
    one = np.eye(len(PATTERNS))
    assert reader.sure(one[1]) == "striped" and reader.sure(one[0]) is None
    assert reader.sure(one[1] + one[0]) is None                        # as much plain as striped


class Pose:
    """In test_closest_colour the last number of a vector is the pose; here it says how striped the garment is."""
    families = ["plain", "striped"]

    def chances(self, vectors):
        s = np.clip(np.atleast_2d(vectors)[:, 4], 0, 1)
        return np.stack([1 - s, s], 1)


def test_the_photo_with_the_right_pattern_is_shown():
    c = catalogue({"yellow plain": look("yellow"), "yellow striped": look("yellow", 3), "black striped": look("black", 3)})
    c.pattern_reader, c._photo_patterns = Pose(), {}
    best = lambda v, colour=None, pattern=None: c._in_colour("p", v, c._wanted(v, colour, pattern), "x").image_url
    assert best(look("yellow", 3)) == "yellow striped" and best(look("yellow")) == "yellow plain"
    assert best(look("yellow"), None, "striped") == "yellow striped"   # the viewer's choice counts more than the scan
    assert c._pattern_fit("p", look("yellow", 3), c._wanted(look("yellow", 3), None)) > 0.7


def test_the_viewer_can_choose_a_pattern(fixable):
    client, store, sid, item = fixable
    first = next(p for p in store.products.values() if p.title == "Blue shirt")
    store.products["stripes"] = Product(**{**first.model_dump(), "id": "stripes", "title": "Striped blue shirt"})
    store.product_vectors["stripes"] = store.product_vectors[first.id]
    iid = item["item"]["id"]
    r = _fix(client, sid, iid, type="shirt", pattern="striped").json()
    assert titles(r) == ["Striped blue shirt"] and r["chosen"]["pattern"] == "striped" and not r["other_patterns"]
    r = _fix(client, sid, iid, type="shirt", colour="black", pattern="striped").json()        # none: the colour goes first
    assert titles(r) == ["Striped blue shirt"] and r["other_colours"] and not r["other_patterns"]
    r = _fix(client, sid, iid, type="shirt", colour="black", pattern="camo").json()
    assert titles(r) == ["Black shirt"] and r["other_patterns"] and not r["other_colours"]
    assert _fix(client, sid, iid, pattern="tartan-ish").status_code == 422
    asked = _fix(client, sid, iid, type="shirt", colour="blue", pattern="striped", asked=True).json()
    assert [m["product"]["title"] for m in asked["matches"]][:2] == ["Striped blue shirt", "Blue shirt"]      # filled up, nearest first
    assert [m["rank"] for m in asked["matches"]] == list(range(1, len(asked["matches"]) + 1))


def test_the_app_lists_every_type_and_pattern():
    copy = (Path(__file__).parents[1] / "mobile/src/copy/en.ts").read_text(encoding="utf-8")
    groups = copy[copy.index("typeGroups:"):copy.index("otherTypes:")]
    listed = [t for row in re.findall(r"types: \[([^\]]*)\]", groups) for t in re.findall(r"'(\w+)'", row)]
    assert sorted(listed) == sorted(wearable_types())
    assert re.findall(r"(\w+): '", copy[copy.index("  patterns: {"):copy.index("typeGroups:")]) == patterns()
