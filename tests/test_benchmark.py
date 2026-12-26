"""The model benchmark (benchmark/). No model is loaded: parts are fakes, vectors are made up."""
import hashlib
from collections import Counter
from types import SimpleNamespace

import httpx
import numpy as np
import pytest

from benchmark import cache, fetch
from benchmark.data import CatalogueRows, Garment, groups_of
from benchmark.namers import FASHIONPEDIA, Agree, CropDetector
from benchmark.parts import KINDS, Bench, Name, Pipeline, part
from benchmark.score import difference, honest_best, outcomes, taste
from benchmark.typings import BrandAndDetector, BrandWords
from benchmark.searches import FirstName, TwoNames
from sceneseen.commercial.product_taxonomy import load_taxonomy


def garment(id="a", slot="top", true_type="shirt", colour="blue", label="Shirt", **k):
    return Garment(id, None, [0.1, 0.1, 0.9, 0.9], slot, label, "shirt", 0.5, true_type, colour, **k)


# ---------------------------------------------------------------- swapping parts

def test_the_config_builds_a_grid_of_known_parts_with_the_app_first():
    bench = Bench()
    grid = bench.grid()
    assert grid[0] == bench.app and len(grid) == len(set(grid))
    for p in grid:
        for kind, many in KINDS.items():
            assert getattr(p, kind) in bench.config[many]
    assert {p.namer for p in bench.grid(namer=["owlv2_crop"])} == {"app", "owlv2_crop"}


def test_a_new_model_is_one_class_and_one_entry():
    @part("namer", "always_dress")
    class AlwaysDress:
        def __init__(self, bench, name, sure):
            self.sure = sure

        def names(self, items):
            return [[Name("dress", self.sure, ("dress",))] for _ in items]

    bench = Bench({"namers": {"mine": {"use": "always_dress", "sure": 0.7}}})
    assert bench.get("namer", "mine").names([garment()])[0][0].score == 0.7
    assert bench.get("namer", "mine") is bench.get("namer", "mine")
    with pytest.raises(KeyError, match="there are: mine"):
        bench.get("namer", "other")


# ---------------------------------------------------------------- names

def test_fashionpedia_only_names_types_the_catalogue_has():
    types = load_taxonomy().types
    for strict, broad in FASHIONPEDIA.values():
        assert strict and set(strict + broad) <= set(types) and not set(strict) & set(broad)


def test_a_detector_is_asked_only_about_its_slots_and_judged_on_the_labelled_box(monkeypatch):
    class Fake(CropDetector):
        def as_name(self, label, score):
            return Name(label, score, (label,)) if label != "face" else None

    bench = Bench({"namers": {"app": {"use": "recorded"}}})
    d = Fake(bench, "fake", ["top"], "app")
    seen = [[["vest", 0.9, [0.0, 0.0, 0.2, 0.2]], ["jacket", 0.6, [0.1, 0.1, 0.9, 0.9]], ["face", 0.99, [0.1, 0.1, 0.9, 0.9]]],
            [["jacket", 0.9, [0.1, 0.1, 0.9, 0.9]]], []]
    monkeypatch.setattr(d, "found", lambda items: seen)
    top, bag, nothing = d.names([garment(), garment(slot="bag"), garment()])
    assert top[0].label == "jacket"                       # a sure box elsewhere loses to the box on the garment
    assert bag[0].label == "Shirt" and nothing[0].label == "Shirt" and d.missed == 1


def test_a_detector_can_be_kept_to_the_half_of_the_body_the_garment_is_on(monkeypatch):
    class Fake(CropDetector):
        def as_name(self, label, score):
            return Name(label, score, (label,))

    d = Fake(Bench({"namers": {"app": {"use": "recorded"}}}), "fake", ["top", "bottom"], "app", same_half=True)
    seen = [["dress", 0.9, [0.1, 0.1, 0.9, 0.9]], ["trousers", 0.5, [0.1, 0.1, 0.9, 0.9]], ["skirt", 0.4, [0.1, 0.1, 0.9, 0.9]]]
    monkeypatch.setattr(d, "found", lambda items: [seen] * 2)
    top, bottom = d.names([garment(), garment(slot="bottom")])
    assert [n.label for n in top] == ["dress"] and [n.label for n in bottom] == ["trousers", "skirt"]


def test_two_namers_search_what_they_share_or_keep_both():
    a, b = Name("sweater", 0.9, ("sweater",), ("cardigan",)), Name("knit", 0.4, ("sweater", "knit_top"))
    both = Agree.together([a], [b])
    assert [n.strict for n in both] == [("sweater",)] and both[0].broad == ("knit_top", "cardigan")
    c = Name("jacket", 0.4, ("jacket",))
    assert [n.strict for n in Agree.together([a], [c])] == [("sweater",), ("jacket",)]
    assert Agree.together([a], []) == [a]


# ---------------------------------------------------------------- search

def test_searches():
    shelf = {"shirt": [1, 2, 3, 4, 5, 6, 7], "jacket": [11, 12, 13], "coat": [21]}
    best = lambda types, k: [x for t in types for x in shelf[t]][:k]
    shirt, jacket = Name("shirt", 0.8, ("shirt",)), Name("jacket", 0.5, ("jacket",), ("coat",))
    assert FirstName(None, "").search([jacket, shirt], best, 6) == [11, 12, 13, 21]
    assert FirstName(None, "").search([], best, 6) == []
    two = TwoNames(None, "", nearly=0.5)
    assert two.search([shirt, jacket], best, 6) == [1, 11, 2, 12, 3, 13]
    assert two.search([shirt, Name("jacket", 0.3, ("jacket",))], best, 6) == [1, 2, 3, 4, 5, 6]


def test_a_product_scores_as_the_mean_of_its_two_closest_photos():
    rows = CatalogueRows.__new__(CatalogueRows)
    rows.products, rows.start, rows.row_product = np.array(["a", "b"]), np.array([0, 3]), np.array([0, 0, 0, 1])
    score, best = rows.similarity(np.array([[1.0, 0.0]]), np.array([[0.2, 0], [0.8, 0], [0.6, 0], [0.5, 0]]))
    assert score[0] == pytest.approx([0.7, 0.5]) and best.tolist() == [[1, 3]]


# ---------------------------------------------------------------- product types

def test_the_brand_fix_reads_t_shirts_and_leaves_the_rest():
    names = ["Basic T-Shirt", "Linen Shirt", "Polo T-Shirt", "Long Sleeve T-Shirt", "Oversized Tee"]
    rows = SimpleNamespace(types=np.array(["shirt", "shirt", "polo", "long_sleeve_tee", "tshirt"]), start=range(5),
                           _items=[SimpleNamespace(name=n, product_type="") for n in names])
    words = BrandWords(None, "", first=["tshirt"])
    words.prepare(rows)
    assert words.types.tolist() == ["tshirt", "shirt", "polo", "long_sleeve_tee", "tshirt"]


def test_brand_and_detector_are_weighed_and_no_votes_means_the_brand():
    b = Bench({"typings": {"brand": {"use": "brand"}}})
    mix = BrandAndDetector(b, "", "brand", share=0.75, strength=0.1)
    mix.words.types = np.array(["shirt", "shirt", "jacket"])
    mix.votes = [Counter(jacket=3, shirt=1), Counter(), Counter(jacket=2)]
    assert mix.belongs(("shirt",)) == pytest.approx([0.8125, 1, 0])
    assert mix.belongs(("jacket", "coat")) == pytest.approx([0.1875, 0, 1])


# ---------------------------------------------------------------- scores

def test_outcomes():
    items = [garment(), garment(true_type="jacket")]
    types, colours = np.array(["shirt", "shirt", "jacket"]), [{"red"}, {"blue"}, {"blue"}]
    names = [[Name("shirt", 1, ("shirt",))]] * 2
    r = outcomes(items, [[0, 1], [0, 1]], names, [("blue", 1.0), (None, 0.0)], types, colours)
    assert r["top3_both"].tolist() == [1, 0] and r["first_both"].tolist() == [0, 0]
    assert r["type"].tolist() == [1, 0] and r["colour"].tolist() == [1, 0]


def test_a_gain_in_one_scene_is_not_certain_and_the_best_of_many_is_marked_down():
    groups = np.repeat(np.arange(10), 10)
    base, one_scene = np.zeros(100), (groups == 3).astype(float)
    d, lo, hi = difference(base, one_scene, groups)
    assert d == pytest.approx(10) and lo == 0 and hi > 10
    assert difference(base, base + 1, groups) == pytest.approx((100, 100, 100))
    luck = np.random.default_rng(0).integers(0, 2, (60, 100)).astype(float)
    assert honest_best(luck, groups) < 100 * luck.mean(1).max() - 3


def test_scenes_and_taste():
    v = np.array([[1, 0], [0.999, 0.045], [0, 1], [0.6, 0.8]])
    g = groups_of(["s1", "s2", "s3", "s3"], v)
    assert g[0] == g[1] and g[2] == g[3] and g[0] != g[2]
    items = [garment(ratings=[("p", 2), ("q", 0), ("r", 0)])]
    assert taste(items, np.array([[0.5, 0.4, 0.6]]), {"p": 0, "q": 1, "r": 2}) == (50.0, 2)


# ---------------------------------------------------------------- files

def test_vectors_carry_on_where_they_stopped(tmp_path, monkeypatch):
    monkeypatch.setattr(cache, "SHARD", 2)
    asked = []

    def embed(xs):
        if len(asked) == 1 and 4 not in asked:
            asked.append(4)
            raise RuntimeError("stopped")
        asked.append(xs[0])
        return np.array([[float(x)] for x in xs])
    with pytest.raises(RuntimeError):
        cache.vectors(tmp_path, "k", [0, 1, 2, 3, 4], embed)
    asked.append("again")
    assert cache.vectors(tmp_path, "k", [0, 1, 2, 3, 4], embed).ravel().tolist() == [0, 1, 2, 3, 4]
    assert asked[asked.index("again") + 1:] == [2, 4]            # the first part was not made twice


@pytest.mark.parametrize("damaged", [False, True])
def test_a_download_resumes_and_is_checked(tmp_path, monkeypatch, damaged):
    body, asked = b"0123456789", []
    monkeypatch.setattr(fetch, "CACHE", tmp_path)
    digest = "0" * 64 if damaged else hashlib.sha256(body).hexdigest()
    monkeypatch.setattr(fetch, "published", lambda *a: {"w.bin": {"size": 10, "sha256": digest}})
    part_file = fetch.folder("o/r", "abc") / "w.bin.part"
    part_file.parent.mkdir(parents=True)
    part_file.write_bytes(body[:4])

    def answer(request):
        asked.append(request.headers["range"])
        return httpx.Response(206, content=body[4:])
    client = httpx.Client(transport=httpx.MockTransport(answer))
    monkeypatch.setattr(fetch.httpx, "stream", client.stream)
    if damaged:
        with pytest.raises(OSError, match="damaged"):
            fetch.fetch("o/r", ["w.bin"], "abc", say=lambda m: None)
        assert not part_file.exists()
    else:
        assert (fetch.fetch("o/r", ["w.bin"], "abc", say=lambda m: None) / "w.bin").read_bytes() == body
    assert asked == ["bytes=4-"]


def test_pipeline_title():
    assert Pipeline("a", "b", "c", "d", "e").title == "a + b + c + d + e + none"


# ---------------------------------------------------------------- the tree, the plain model, product names

def test_the_tree_covers_real_types_once_and_its_chances_add_up():
    from benchmark.type_models import SAYS, TYPES, TypeModel

    assert len(TYPES) == len(set(TYPES)) and set(TYPES) <= set(load_taxonomy().types) and set(SAYS) == set(TYPES)
    rng = np.random.default_rng(0)
    centre = {t: v for t, v in zip(TYPES, np.eye(len(TYPES)))}
    types = np.array([t for t in TYPES for _ in range(8)], object)
    x = np.stack([centre[t] for t in types]) + rng.normal(0, 0.05, (len(types), len(TYPES)))
    for tree in (True, False):
        m = TypeModel(tree, "photos")
        m.learn(x, types, np.ones(len(x)))
        p = m.chances(x)
        assert p.sum(1) == pytest.approx(1) and (np.array(TYPES)[p.argmax(1)] == types).all()


def test_how_far_the_type_search_goes():
    from benchmark.type_models import TYPES, until_sure, walk_down

    p = np.zeros(len(TYPES))
    p[TYPES.index("jacket")], p[TYPES.index("coat")], p[TYPES.index("tshirt")] = 0.5, 0.3, 0.2
    assert until_sure(p, 0.6, 4) == ["jacket", "coat"] and until_sure(p, 0.9, 2) == ["jacket", "coat"]
    assert walk_down(p, 0.6) == ["jacket"]
    assert set(walk_down(p, 0.7)) == {"jacket", "coat", "blazer"}                  # stops at the split that is not clear


def test_a_scene_is_never_learned_from_and_scored():
    from benchmark.type_models import grouped_folds

    groups = np.array([1, 1, 2, 3, 3, 3, 4, 5, 6, 6])
    fold = grouped_folds(groups)
    assert all(len(set(fold[groups == g])) == 1 for g in groups) and len(set(fold)) == 5


def test_name_points_get_the_spread_of_the_look_scores():
    from benchmark.words import level

    looks = np.array([[0.1, 0.5, 0.9], [0.4, 0.5, 0.6]])
    out = level(np.array([[1.0, 2.0, 3.0], [5.0, 5.0, 5.0]]), looks)
    assert out[0].std() == pytest.approx(looks[0].std()) and out[0].mean() == pytest.approx(0) and (out[1] == 0).all()


def test_the_adjustment_turns_down_what_differs_between_photos_of_one_product():
    from benchmark.embedders import adjustment

    rng = np.random.default_rng(0)
    look, pose = rng.normal(size=(40, 1)), rng.normal(size=(120, 1))
    same = np.repeat(np.arange(40), 3)
    photos = np.hstack([look[same], pose, rng.normal(scale=0.01, size=(120, 2))])      # column 0: the product, 1: the pose
    w = adjustment(photos, same, softness=0.1)
    assert w[1, 1] < 0.5 * w[0, 0]
    assert np.allclose(w, w.T)


def _combined(rows_of_product, points):
    """A Combined with only what choosing photos needs."""
    from benchmark.combined import Combined

    c = Combined.__new__(Combined)
    start = np.concatenate([[0], np.cumsum(rows_of_product)[:-1]])
    c.rows = SimpleNamespace(start=start, row_product=np.repeat(np.arange(len(rows_of_product)), rows_of_product))
    return c, np.array([points], float)


def test_a_product_counts_as_its_best_photo_and_shows_that_one():
    c, points = _combined([2, 1, 3], [1, 5, 4, 0, 2, 9])
    top, photo = c.best(points)
    assert top.tolist() == [[5, 4, 9]] and photo.tolist() == [[1, 2, 5]]
    assert c.six(points).tolist() == [[5, 1, 2]]                                    # one photo per product, best first


def test_combined_never_learns_from_a_scene_it_is_scored_on():
    c, _ = _combined([1], [0])
    c.groups = np.array([0, 0, 1])
    with pytest.raises(AssertionError, match="both training and validation"):
        c.chances(np.array([0]), np.array([1, 2]))


def test_the_raters_order_is_read_from_pairs_of_one_garment():
    from benchmark.combined import pairs_right

    ratings = [(0, 10, 2), (0, 11, 0), (0, 12, 0), (1, 13, 1)]
    assert pairs_right(ratings, np.array([0.9, 0.1, 0.95, 5.0])) == (50.0, 2)       # garment 1 has nothing to compare


def test_averaging_opinions_keeps_chances():
    from benchmark.combined import together

    p = together([np.array([[0.8, 0.2]]), np.array([[0.2, 0.8]]), np.array([[0.8, 0.2]])])
    assert p.sum() == pytest.approx(1) and p[0, 0] > 0.5
