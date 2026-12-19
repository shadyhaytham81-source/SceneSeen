"""Phase 2A (commercial scene understanding) with a fake detector: no model download needed."""
import json
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image

from sceneseen.commercial import analysis as A
from sceneseen.commercial import taxonomy as T
from sceneseen.commercial.attributes import dominant_color
from sceneseen.commercial.dedup import frame_nms, max_instances, merge_shot_frames, scene_groups
from sceneseen.commercial.detector import DetectorUnavailable, get_detector
from sceneseen.commercial.frames import frame_name, frame_time
from sceneseen.commercial.models import Detection, iou
from sceneseen.commercial.relevance import commercial_relevance, hidden_reason, size_score
from sceneseen.commercial.review import ReviewStore, attach, summarize
from sceneseen.commercial.scene_context import classify_scenes
from sceneseen.config import CommercialConfig
from sceneseen.shots import Shot

CFG = CommercialConfig()
PROMPTS = [p for p, _ in T.detector_queries()]


def q(prompt: str) -> int:
    return PROMPTS.index(prompt)


class FakeDetector:
    """Returns scripted detections per frame colour (the red channel of pixel 0,0 = shot id)."""

    def __init__(self, script):
        self.script, self.calls, self.images = script, 0, 0

    def detect(self, images, prompts):
        assert prompts == PROMPTS
        self.calls += 1
        self.images += len(images)
        return [list(self.script.get(int(im[0, 0, 0]), [])) for im in images]

    def describe(self):
        return {"name": "fake", "version": "test", "device": "cpu", "load_seconds": 0.0}


def make_video(tmp_path, n_shots=6, groups=((0, 2, 4), (1, 3, 5)), scenes=None):
    """A fake analysed video: shots, scenes, unique-shot groups and pre-extracted frames."""
    shots = [Shot(i, i * 50, (i + 1) * 50, i * 2.0, (i + 1) * 2.0) for i in range(n_shots)]
    scenes = scenes or [{"scene_id": 1, "start_seconds": 0.0, "end_seconds": n_shots * 2.0, "shot_start": 0,
                         "shot_end": n_shots - 1}]
    uniq = []
    for gi, g in enumerate(groups):
        uniq.append({"unique_shot_id": f"S01-U{gi + 1:02d}", "representative_shot_id": g[0],
                     "occurrences": [{"shot_id": s, "start": shots[s].start, "end": shots[s].end} for s in g]})
    unique = {"scenes": [{"scene_id": 1, "unique": uniq}]}
    cache = tmp_path / "vid"
    fdir = cache / "commercial" / f"frames_{CFG.frame_long_side}"
    fdir.mkdir(parents=True)
    for g in groups:   # only representatives need a frame
        Image.new("RGB", (64, 36), (g[0], 120, 200)).save(fdir / frame_name(g[0], 0.5), quality=100, subsampling=0)
    info = SimpleNamespace(path=str(tmp_path / "missing video.mp4"), fps=25.0, duration=n_shots * 2.0)
    return cache, info, shots, scenes, unique


PHONE = (q("smartphone"), 0.80, [0.40, 0.40, 0.55, 0.70])
WATCH = (q("wristwatch"), 0.62, [0.20, 0.50, 0.27, 0.58])
SNEAK = (q("sneakers"), 0.70, [0.30, 0.80, 0.50, 0.95])
SHOES = (q("shoes"), 0.55, [0.31, 0.80, 0.50, 0.96])           # same box, competing label
CHAIR_SMALL = (q("chair"), 0.75, [0.00, 0.85, 0.07, 0.93])     # small background chair
WEAK = (q("handbag"), 0.15, [0.6, 0.5, 0.8, 0.8])


def run(tmp_path, script, cfg=CFG, video=None, **kw):
    cache, info, shots, scenes, unique = video or make_video(tmp_path)
    det = kw.pop("detector", None) or FakeDetector(script)
    return A.analyze(cache, info, shots, scenes, unique, cfg, detector=det, **kw), det


def shown(rec, scene=0):
    return {c["type_id"]: c for c in rec["scenes"][scene]["candidates"] if c["displayed"]}


# ---------------------------------------------------------------- taxonomy

def test_taxonomy_is_consistent_and_covers_required_categories():
    T.validate()
    assert {"fashion", "accessories", "electronics", "automotive", "food_beverage", "furniture", "beauty",
            "locations", "real_estate"} <= set(T.CATEGORIES)
    for required in ("shirt", "jacket", "dress", "trousers", "sneakers", "shoes", "watch", "sunglasses", "handbag",
                     "backpack", "jewelry", "smartphone", "laptop", "tablet", "headphones", "television", "car",
                     "motorcycle", "beverage_bottle", "soft_drink", "coffee", "food_packaging", "sofa", "chair",
                     "table", "lamp", "appliance", "cosmetics", "perfume", "skincare"):
        assert required in T.OBJECTS, required
    for venue in ("restaurant", "cafe", "hotel", "gym", "retail_store", "apartment", "villa", "office", "compound"):
        assert venue in T.VENUES and T.VENUES[venue].category in ("locations", "real_estate")


def test_scene_contexts_are_not_detector_objects():
    object_prompts = {p for p in PROMPTS}
    for c in T.VENUES.values():
        assert c.id not in T.OBJECTS and not (set(c.prompts) & object_prompts)
    assert any(c.category is None for c in T.VENUES.values())     # non-commercial distractors exist


def test_no_brand_names_in_taxonomy():
    text = " ".join([o.label for o in T.OBJECTS.values()] + PROMPTS).lower()
    for brand in ("nike", "adidas", "apple", "iphone", "samsung", "rolex", "pepsi", "coca", "gucci", "bmw"):
        assert brand not in text


# ---------------------------------------------------------------- relevance

def test_relevance_orders_by_commercial_value_and_presentation():
    box = [0.4, 0.4, 0.6, 0.6]
    watch, _ = commercial_relevance(T.OBJECTS["watch"], box, 3)
    chair, _ = commercial_relevance(T.OBJECTS["chair"], box, 3)
    assert watch > chair and 0 <= chair <= 1 and 0 <= watch <= 1
    tiny_edge, f = commercial_relevance(T.OBJECTS["chair"], [0.0, 0.9, 0.03, 0.95], 1)
    assert tiny_edge < chair and tiny_edge < CFG.min_relevance      # background furniture is hidden
    assert set(f) == {"base", "size", "centrality", "persistence"}
    once, _ = commercial_relevance(T.OBJECTS["watch"], box, 1)
    assert once < watch                                              # persistence matters
    assert once >= CFG.min_relevance                                 # ... but a visible watch is never hidden


def test_size_score_shape():
    assert size_score(0) == 0 and size_score(0.0025) == pytest.approx(0.5) and size_score(0.05) == 1.0
    assert size_score(0.95) < size_score(0.3)                        # fills the frame = probably background


# ---------------------------------------------------------------- de-duplication

def D(type_id, score, box, shot=0, pos=0.5):
    return Detection(type_id, type_id, score, box, shot, pos, f"h{shot}")


def test_iou():
    assert iou([0, 0, 1, 1], [0, 0, 1, 1]) == 1.0 and iou([0, 0, .5, .5], [.5, .5, 1, 1]) == 0.0


def test_frame_nms_merges_duplicates_and_competing_labels():
    dets = [D("smartphone", 0.8, [0.4, 0.4, 0.6, 0.7]), D("smartphone", 0.6, [0.41, 0.4, 0.6, 0.71]),   # same phone twice
            D("sneakers", 0.7, [0.3, 0.8, 0.5, 0.95]), D("shoes", 0.5, [0.31, 0.8, 0.5, 0.96]),          # one pair, two labels
            D("smartphone", 0.5, [0.05, 0.1, 0.15, 0.3])]                                                # a second phone elsewhere
    kept = frame_nms(dets)
    assert sorted((d.type_id, d.score) for d in kept) == [("smartphone", 0.5), ("smartphone", 0.8), ("sneakers", 0.7)]


def test_merge_shot_frames_keeps_one_object_seen_in_two_frames():
    a = [D("watch", 0.5, [0.2, 0.5, 0.3, 0.6], pos=0.15)]
    b = [D("watch", 0.7, [0.22, 0.5, 0.32, 0.6], pos=0.85), D("car", 0.6, [0.5, 0.2, 0.9, 0.6], pos=0.85)]
    merged = merge_shot_frames([a, b])
    assert sorted((d.type_id, d.score) for d in merged) == [("car", 0.6), ("watch", 0.7)]


def test_scene_groups_credit_repeated_camera_setups_once_each():
    uniq = [{"unique_shot_id": "S01-U01", "representative_shot_id": 0,
             "occurrences": [{"shot_id": s, "start": s * 2.0, "end": s * 2.0 + 2} for s in (0, 2, 4)]},
            {"unique_shot_id": "S01-U02", "representative_shot_id": 1,
             "occurrences": [{"shot_id": s, "start": s * 2.0, "end": s * 2.0 + 2} for s in (1, 3)]}]
    dets = {0: [D("smartphone", 0.8, [0.4, 0.4, 0.6, 0.7], shot=0)], 1: [D("smartphone", 0.6, [0.1, 0.1, 0.2, 0.3], shot=1)]}
    g = scene_groups(uniq, dets)
    assert list(g) == ["smartphone"]                                   # ONE candidate, not five phones
    occ = g["smartphone"]["occurrences"]
    assert [o["shot_id"] for o in occ] == [0, 1, 2, 3, 4]
    assert [o["detected"] for o in occ] == [True, True, False, False, False]
    assert g["smartphone"]["unique_shots"] == ["S01-U01", "S01-U02"]
    assert max_instances(g["smartphone"]["detections"]) == 1


# ---------------------------------------------------------------- analysis: unique shots, candidates

def test_repeated_unique_shots_are_analysed_once(tmp_path):
    rec, det = run(tmp_path, {0: [PHONE, WATCH], 1: [PHONE]})
    assert det.images == 2                       # 6 shots, 2 camera set-ups -> 2 inferences
    assert rec["status"] == "ready" and rec["summary"]["inference_avoided_by_unique_shots"] == 4
    c = shown(rec)
    assert set(c) == {"smartphone", "watch"}
    assert c["smartphone"]["seen_count"] == 6 and c["smartphone"]["detected_in_unique_shots"] == 2
    assert c["watch"]["seen_count"] == 3 and (c["watch"]["first_seen"], c["watch"]["last_seen"]) == (0.0, 10.0)
    assert c["smartphone"]["category"] == "electronics" and c["smartphone"]["category_name"] == "Electronics"
    for cand in c.values():
        assert {"detection_confidence", "commercial_relevance", "label", "best", "occurrences"} <= set(cand)
    json.dumps(rec)


def test_duplicate_and_competing_detections_become_one_candidate(tmp_path):
    rec, _ = run(tmp_path, {0: [SNEAK, SHOES, SNEAK], 1: []})
    c = shown(rec)
    assert list(c) == ["sneakers"] and c["sneakers"]["max_instances"] == 1


def test_low_confidence_and_low_relevance_are_hidden_not_dropped(tmp_path):
    rec, _ = run(tmp_path, {0: [PHONE, WEAK, CHAIR_SMALL], 1: []})
    cands = {c["type_id"]: c for c in rec["scenes"][0]["candidates"]}
    assert cands["smartphone"]["displayed"]
    assert not cands["handbag"]["displayed"] and cands["handbag"]["hidden_reason"] == "low detector confidence"
    assert not cands["chair"]["displayed"] and cands["chair"]["hidden_reason"] == "low commercial relevance"
    assert rec["summary"]["candidates_shown"] == 1 and rec["summary"]["candidates_hidden"] == 2
    assert cands["smartphone"]["debug"]["raw_label"] == "smartphone"          # developer details are kept


def test_no_detections(tmp_path):
    rec, det = run(tmp_path, {})
    assert rec["status"] == "ready" and det.images == 2
    assert rec["scenes"][0]["candidates"] == [] and rec["summary"]["candidates_shown"] == 0


def test_empty_scene_and_scene_without_unique_shots(tmp_path):
    cache, info, shots, _, unique = make_video(tmp_path)
    scenes = [{"scene_id": 1, "start_seconds": 0.0, "end_seconds": 12.0, "shot_start": 0, "shot_end": 5},
              {"scene_id": 2, "start_seconds": 12.0, "end_seconds": 12.0, "shot_start": None, "shot_end": None}]
    rec, _ = run(tmp_path, {0: [PHONE]}, video=(cache, info, shots, scenes, unique))
    assert len(rec["scenes"]) == 2 and rec["scenes"][1]["candidates"] == []
    assert rec["scenes"][1]["unique_shots"] == 0


def test_never_names_a_brand_or_product(tmp_path):
    rec, _ = run(tmp_path, {0: [PHONE, SNEAK, WATCH]})
    for c in rec["scenes"][0]["candidates"]:
        assert c["label"].lower().split()[-1] in {o.label.lower().split()[-1] for o in T.OBJECTS.values()}


# ---------------------------------------------------------------- caching

def test_second_run_uses_cache_and_never_calls_the_model(tmp_path):
    video = make_video(tmp_path)
    first, d1 = run(tmp_path, {0: [PHONE], 1: [WATCH]}, video=video)
    second, d2 = run(tmp_path, {}, video=video)                    # different script: must not matter
    assert d1.images == 2 and d2.calls == 0
    assert second["summary"]["frames_from_cache"] == 2 and second["summary"]["frames_inferred_now"] == 0
    assert shown(second).keys() == shown(first).keys() == {"smartphone", "watch"}


def test_identical_frames_share_cold_inference_and_keep_shot_references(tmp_path):
    cache, info, shots, scenes, unique = make_video(tmp_path)
    frames = cache / "commercial" / f"frames_{CFG.frame_long_side}"
    (frames / frame_name(1, 0.5)).write_bytes((frames / frame_name(0, 0.5)).read_bytes())
    first, det = run(tmp_path, {0: [PHONE]}, video=(cache, info, shots, scenes, unique), include_detections=True)
    assert first["status"] == "ready"
    assert det.images == first["summary"]["frames_inferred_now"] == 1
    assert first["summary"]["frames_reused_now"] == 1 and first["summary"]["frames_from_cache"] == 0
    assert {shot: [d.shot_id for d in ds] for shot, ds in first["detections"].items()} == {0: [0], 1: [1]}


def test_thresholds_and_relevance_changes_do_not_invalidate_detections(tmp_path):
    video = make_video(tmp_path)
    run(tmp_path, {0: [PHONE, WATCH]}, video=video)
    strict = CommercialConfig(min_confidence=0.7, min_relevance=0.6)
    assert A.detector_key(strict) == A.detector_key(CFG)
    rec, det = run(tmp_path, {}, cfg=strict, video=video)
    assert det.calls == 0 and set(shown(rec)) == {"smartphone"}     # watch (0.62) now hidden, no re-inference


def test_detector_or_prompt_change_invalidates_only_detections(tmp_path, monkeypatch):
    video = make_video(tmp_path)
    run(tmp_path, {0: [PHONE]}, video=video)
    assert A.detector_key(CommercialConfig(detector="grounding_dino")) != A.detector_key(CFG)
    before = A.detector_key(CFG)
    monkeypatch.setattr(T, "prompts_hash", lambda: "changed-prompts")
    assert A.detector_key(CFG) != before
    rec, det = run(tmp_path, {0: [WATCH]}, video=video)
    assert det.images == 2 and set(shown(rec)) == {"watch"}         # re-inferred with the new prompts
    frames = list((video[0] / "commercial" / f"frames_{CFG.frame_long_side}").glob("shot_*.jpg"))
    assert len(frames) == 2                                         # frames (and Phase 1) untouched


def test_new_unique_shot_only_costs_one_inference(tmp_path):
    cache, info, shots, scenes, unique = make_video(tmp_path)
    run(tmp_path, {0: [PHONE]}, video=(cache, info, shots, scenes, unique))
    # Phase 1 scenes were corrected: shot 5 is now its own camera set-up
    unique["scenes"][0]["unique"][1]["occurrences"] = [o for o in unique["scenes"][0]["unique"][1]["occurrences"] if o["shot_id"] != 5]
    unique["scenes"][0]["unique"].append({"unique_shot_id": "S01-U03", "representative_shot_id": 5,
                                          "occurrences": [{"shot_id": 5, "start": 10.0, "end": 12.0}]})
    fdir = cache / "commercial" / f"frames_{CFG.frame_long_side}"
    Image.new("RGB", (64, 36), (5, 120, 200)).save(fdir / frame_name(5, 0.5), quality=100, subsampling=0)
    rec, det = run(tmp_path, {5: [WATCH]}, video=(cache, info, shots, scenes, unique))
    assert det.images == 1 and set(shown(rec)) == {"smartphone", "watch"}


def test_corrupted_cache_is_rebuilt(tmp_path):
    video = make_video(tmp_path)
    run(tmp_path, {0: [PHONE]}, video=video)
    cache_file = video[0] / "commercial" / f"detections_{A.detector_key(CFG)}.json"
    cache_file.write_text("{ this is not json", encoding="utf-8")
    rec, det = run(tmp_path, {0: [PHONE]}, video=video)
    assert rec["status"] == "ready" and det.images == 2 and set(shown(rec)) == {"smartphone"}
    json.loads(cache_file.read_text(encoding="utf-8"))               # valid again


def test_cache_contains_no_absolute_paths(tmp_path):
    video = make_video(tmp_path)
    run(tmp_path, {0: [PHONE]}, video=video)
    for p in (video[0] / "commercial").rglob("*.json"):
        assert str(tmp_path) not in p.read_text(encoding="utf-8")


# ---------------------------------------------------------------- failure / fallback

class Broken:
    def detect(self, images, prompts):
        raise DetectorUnavailable("could not download model: no network")


def test_model_failure_degrades_instead_of_raising(tmp_path):
    rec, _ = run(tmp_path, {}, detector=Broken())
    assert rec["status"] == "unavailable" and "no network" in rec["reason"]
    assert rec["scenes"][0]["candidates"] == []                       # still a well-formed result


def test_model_failure_keeps_cached_results_as_partial(tmp_path):
    cache, info, shots, scenes, unique = make_video(tmp_path)
    one = {"scenes": [{"scene_id": 1, "unique": unique["scenes"][0]["unique"][:1]}]}
    run(tmp_path, {0: [PHONE]}, video=(cache, info, shots, scenes, one))
    rec, _ = run(tmp_path, {}, video=(cache, info, shots, scenes, unique), detector=Broken())
    assert rec["status"] == "partial" and set(shown(rec)) == {"smartphone"}


def test_not_run_when_inference_is_not_allowed(tmp_path):
    rec, det = run(tmp_path, {0: [PHONE]}, allow_inference=False)
    assert rec["status"] == "not_run" and det.calls == 0 and rec["summary"]["candidates_shown"] == 0


def test_unsupported_frame_is_skipped(tmp_path):
    video = make_video(tmp_path)
    bad = video[0] / "commercial" / f"frames_{CFG.frame_long_side}" / frame_name(1, 0.5)
    bad.write_bytes(b"this is not an image")
    rec, det = run(tmp_path, {0: [PHONE]}, video=video)
    assert det.images == 1 and rec["summary"]["frames_skipped"] == 1
    assert set(shown(rec)) == {"smartphone"}


def test_missing_video_and_frames_is_reported_not_raised(tmp_path):
    cache, info, shots, scenes, unique = make_video(tmp_path)
    for f in (cache / "commercial").rglob("shot_*.jpg"):
        f.unlink()
    rec, det = run(tmp_path, {0: [PHONE]}, video=(cache, info, shots, scenes, unique))
    assert det.calls == 0 and rec["status"] == "unavailable"          # nothing could be analysed at all
    assert "not available" in rec["reason"] and rec["scenes"][0]["candidates"] == []


def test_unknown_detector_and_cpu_fallback_choice(monkeypatch):
    with pytest.raises(DetectorUnavailable):
        get_detector("does-not-exist")
    import torch

    from sceneseen.commercial.detector import pick_device

    monkeypatch.setattr(torch.backends.mps, "is_available", lambda: False)
    monkeypatch.setattr(torch.cuda, "is_available", lambda: False)
    assert pick_device("auto") == "cpu" and pick_device("mps") == "mps"


def test_detector_load_failure_is_detector_unavailable(monkeypatch):
    import transformers

    from sceneseen.commercial.detector import MODELS, HFDetector

    def boom(*a, **k):
        raise OSError("We couldn't connect to huggingface.co")

    monkeypatch.setattr(transformers.AutoProcessor, "from_pretrained", boom)
    with pytest.raises(DetectorUnavailable, match="could not load"):
        HFDetector(MODELS["owlv2"]).detect([np.zeros((8, 8, 3), np.uint8)], ["watch"])


class _Batch(dict):
    def to(self, device):
        return self


def _tiny_owl(monkeypatch):
    """A detector around a random, very small OWLv2 (48 px, 3 x 3 patches); no weights are downloaded."""
    import torch
    from transformers import Owlv2Config, Owlv2ForObjectDetection

    from sceneseen.commercial.detector import MODELS, HFDetector

    torch.manual_seed(0)
    small = dict(hidden_size=16, intermediate_size=16, num_hidden_layers=1, num_attention_heads=2)
    cfg = Owlv2Config(text_config={**small, "vocab_size": 20, "max_position_embeddings": 4}, vision_config={**small, "image_size": 48, "patch_size": 16}, projection_dim=16)
    det = HFDetector(MODELS["owlv2"], "cpu")
    det.store_threshold = 0.0
    det._model, det.device = Owlv2ForObjectDetection(cfg).eval(), "cpu"

    class Proc:
        def __call__(self, text, images, return_tensors):
            px = torch.zeros(len(images), 3, 48, 48)
            for i, im in enumerate(images):
                a = torch.from_numpy(np.asarray(im).copy()).permute(2, 0, 1) / 255
                px[i, :, :a.shape[1], :a.shape[2]] = a
            ids = torch.tensor([[1, 2 + q, 19, 0] for _ in text for q in range(len(text[0]))])
            return _Batch(input_ids=ids, attention_mask=(ids > 0).long(), pixel_values=px)

        def post_process_grounded_object_detection(self, out, threshold, target_sizes, text_labels):
            from transformers.image_transforms import center_to_corners_format

            res = []
            for lo, bx, (h, w), names in zip(out.logits, out.pred_boxes, target_sizes, text_labels):
                top = lo.max(-1)
                res.append({"scores": top.values.sigmoid(), "boxes": center_to_corners_format(bx) * max(h, w), "text_labels": [names[i] for i in top.indices]})
            return res

    det._proc = Proc()
    return det


def test_frames_without_padding_match_the_model_and_fall_back(monkeypatch, caplog):
    rng = np.random.default_rng(0)
    square = [rng.integers(0, 255, (48, 48, 3), np.uint8) for _ in range(2)]
    det = _tiny_owl(monkeypatch)
    full, fast = det.detect(square, ["watch", "bag"]), det.detect_frames(square, ["watch", "bag"])
    assert full[0] and [len(x) for x in full] == [len(x) for x in fast]                 # nothing to skip: the same model, the same answer
    for a, b in zip(full[0] + full[1], fast[0] + fast[1]):
        assert a[0] == b[0] and a[1] == pytest.approx(b[1], abs=1e-5) and a[2] == pytest.approx(b[2], abs=1e-5)
    # a transformers release with other internals costs speed, not the analysis
    monkeypatch.setattr(det, "_forward_unpadded", lambda *a: (_ for _ in ()).throw(AttributeError("moved")))
    again = det.detect_frames(square, ["watch", "bag"])
    assert [len(x) for x in again] == [len(x) for x in full] and "cannot skip padding" in caplog.text


def test_a_gpu_failure_without_padding_moves_to_the_cpu(monkeypatch):
    det = _tiny_owl(monkeypatch)
    inner, seen = det._forward_unpadded, []

    def forward(images, queries):
        seen.append(det.device)
        if det.device != "cpu":
            raise RuntimeError("MPS backend out of memory")
        return inner(images, queries)

    monkeypatch.setattr(det, "_forward_unpadded", forward)
    det.device = "mps"
    frame = np.random.default_rng(0).integers(0, 255, (48, 48, 3), np.uint8)
    assert det.detect_frames([frame], ["watch", "bag"])[0] and seen == ["mps", "cpu"] and det.device == "cpu"


# ---------------------------------------------------------------- attributes, frames, context

def test_dominant_color():
    img = np.zeros((40, 40, 3), np.uint8)
    img[:] = (250, 250, 250)
    assert dominant_color(img, [0, 0, 1, 1]) == "white"
    img[:] = (10, 10, 10)
    assert dominant_color(img, [0, 0, 1, 1]) == "black"
    img[:] = (200, 20, 20)
    assert dominant_color(img, [0, 0, 1, 1]) == "red"
    img[:, :20] = (20, 20, 200)
    assert dominant_color(img, [0, 0, 1, 1]) is None                  # no clear dominant colour -> say nothing
    assert dominant_color(img, [0.5, 0.5, 0.5, 0.5]) is None          # degenerate box


def test_frame_time_and_name():
    s = Shot(3, 75, 125, 3.0, 5.0)
    assert frame_time(s, 0.5, 25.0) == pytest.approx(4.0)
    assert 3.0 < frame_time(s, 0.0, 25.0) < frame_time(s, 1.0, 25.0) < 5.0
    assert frame_name(3, 0.5) == "shot_0003_p050.jpg"


def test_scene_context_reports_only_confident_venues():
    rng = np.random.default_rng(0)
    text = {}
    for c in [*T.VENUES.values(), *T.ENVIRONMENTS.values()]:
        for p in c.prompts:
            v = rng.normal(size=32)
            text[p] = v / np.linalg.norm(v)
    rest, off = text[T.VENUES["restaurant"].prompts[0]], text[T.VENUES["office"].prompts[0]]
    indoor = text[T.ENVIRONMENTS["indoor"].prompts[0]]
    clear = rest + 0.6 * indoor
    mixed = rest + off
    clip = np.stack([np.tile(clear, (3, 1)), np.tile(clear, (3, 1)), np.tile(mixed, (3, 1))]).astype(np.float32)
    shots = [Shot(i, i * 50, i * 50 + 50, i * 2.0, i * 2.0 + 2) for i in range(3)]
    scenes = [{"scene_id": 1, "shot_start": 0, "shot_end": 1}, {"scene_id": 2, "shot_start": 2, "shot_end": 2},
              {"scene_id": 3, "shot_start": None, "shot_end": None}]
    out = classify_scenes(clip, shots, scenes, text, 0.45, 0.10)
    assert out[0]["venue"]["id"] == "restaurant" and out[0]["venue"]["category"] == "locations"
    assert out[0]["environment"]["id"] == "indoor"
    assert out[1]["venue"] is None and {r["id"] for r in out[1]["ranked"][:2]} == {"restaurant", "office"}
    assert out[2] == {"venue": None, "environment": None, "ranked": []}
    assert "box" not in json.dumps(out)                                 # contexts never get bounding boxes


# ---------------------------------------------------------------- review (precision)

def test_review_store_precision_and_unicode(tmp_path):
    rec, _ = run(tmp_path, {0: [PHONE, WATCH, SNEAK], 1: []})
    name = "أنا بحب بيتكم ❤️ مشهد.mp4"
    store = ReviewStore(tmp_path / "gt", name)
    cands = {c["type_id"]: c for c in rec["scenes"][0]["candidates"]}
    model = {"name": "fake", "detector_key": "k1"}
    store.set_verdict(cands["smartphone"], "correct", "shady", model, T.TAXONOMY_VERSION)
    store.set_verdict(cands["watch"], "correct", "shady", model, T.TAXONOMY_VERSION)
    store.set_verdict(cands["sneakers"], "wrong", "shady", model, T.TAXONOMY_VERSION)
    store.add_missed(1, "handbag", "shady")
    assert store.path.name == "أنا بحب بيتكم ❤️ مشهد.json" and store.path.exists()
    s = summarize(tmp_path / "gt")
    assert s["displayed"] == {"reviewed": 3, "correct": 2, "wrong": 1, "precision": pytest.approx(0.6667, abs=1e-4)}
    assert s["missed_reported"] == 1 and s["by_category"]["electronics"]["precision"] == 1.0
    # re-evaluate the same reviews at a stricter threshold: the wrong sneakers (0.70) and the watch (0.62) drop out
    assert summarize(tmp_path / "gt", min_confidence=0.75)["displayed"]["reviewed"] == 1
    with pytest.raises(ValueError):
        store.set_verdict(cands["watch"], "maybe", "shady", model, T.TAXONOMY_VERSION)
    store.set_verdict(cands["sneakers"], None, "shady", model, T.TAXONOMY_VERSION)       # clear a verdict
    assert summarize(tmp_path / "gt")["displayed"]["precision"] == 1.0
    attached = attach(rec, store.load())
    assert {c["type_id"]: c["review"] for c in attached["scenes"][0]["candidates"]}["smartphone"] == "correct"
    assert attached["scenes"][0]["missed"][0]["label"] == "handbag"


def test_episode_review_shows_more_than_a_photo_scan():
    cfg, box = CommercialConfig(), [0.3, 0.3, 0.6, 0.6]
    why = lambda t, score, b=box: hidden_reason(T.OBJECTS[t], score, b, 1.0, cfg)
    assert why("jacket", 0.31) is None and why("jacket", 0.29)              # 0.40 -> 0.30
    assert why("handbag", 0.41) is None and why("handbag", 0.39)            # 0.50 -> 0.40
    assert why("watch", 0.54) and why("headphones", 0.64)                   # small and rare types did not change
    tiny = [0.5, 0.5, 0.57, 0.57]                                           # 0.49 % of the picture
    assert why("handbag", 0.45, tiny) == "too small in the frame"           # only the lower tier lets it in
    assert why("handbag", 0.45, [0.5, 0.5, 0.58, 0.58]) is None
    assert all(why(t, 0.56, tiny) is None for t in ("watch", "jewelry", "eyeglasses", "sunglasses", "handbag"))      # shown before: still shown
    # nobody reviews a photo scan: its own thresholds stay, and the lower floor does not reach them
    assert all(o.min_confidence >= 0.40 for o in T.OBJECTS.values())
