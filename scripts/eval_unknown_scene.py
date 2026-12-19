"""Path B on scenes SceneSeen has never seen: garment / object detection and live Similar, before and after the 4 Dec scene-object work.

Frames: 2 (dev, seed 11) and 3 (held-out, seed 22) random instants of each video in data/videos (EVALUATION ONLY: never indexed, never published,
never written anywhere).  BEFORE = the detector and the catalogue floor as they were (ai.detect_objects_legacy, similar.find with the 0.60 floor);
AFTER = what POST /scans runs now (viewer._detect + viewer._with_similar, recognition side by side).  Models run on the CPU like the API
(SCENESEEN_DEVICE=cpu).  The database is only read (use a read-only connection when pointing at the dev database).

Ground truth: `VISIBLE` below says whether a person wears a shoppable garment that is clearly visible in the frame.  It was written by the agent
looking at the frames; it is NOT human-verified.  Per-detection correctness and the labelled Similar pairs (reports/platform/unknown_scene_pairs.json)
are agent judgements as well.

Usage: python scripts/eval_unknown_scene.py            Writes reports/platform/unknown_scene_eval.json"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

R = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(R))
os.environ.setdefault("SCENESEEN_DEVICE", "cpu")
os.environ.setdefault("HF_HOME", str(Path.home() / ".cache/sceneseen-hf"))

from backend.db.session import session_scope  # noqa: E402
from backend.routes import viewer  # noqa: E402
from backend.services import ai, imaging, recognition, similar  # noqa: E402

# frames in which a person wears a clearly visible, shoppable garment (agent-inspected, not human-verified); key = set/video index_frame index
VISIBLE_DEV = {"v00_0", "v00_1", "v01_0", "v01_1", "v03_0", "v03_1", "v04_0", "v04_1", "v05_0", "v05_1", "v06_0", "v06_1", "v07_0", "v07_1", "v08_0", "v08_1", "v09_0", "v09_1"}
VISIBLE_HELD = {"v00_0", "v01_1", "v03_0", "v03_1", "v04_0", "v04_1", "v05_0", "v05_1", "v05_2", "v06_0", "v06_1", "v06_2", "v07_1", "v07_2", "v08_0", "v08_1", "v08_2",
                "v09_0", "v09_1", "v09_2"}
SETS = {"dev": (11, 2, VISIBLE_DEV), "held_out": (22, 3, VISIBLE_HELD)}
CLOTHES = {"shirt", "tshirt", "polo", "hoodie", "sweater", "jacket", "suit", "coat", "dress", "skirt", "trousers", "shorts", "sneakers", "shoes"}


def frames(seed: int, n: int):
    files = sorted(p for p in (R / "data/videos").iterdir() if p.suffix == ".mp4")
    rng = np.random.default_rng(seed)
    for vi, p in enumerate(files):
        c = cv2.VideoCapture(str(p))
        d = c.get(7) / max(c.get(5), 1)
        for k, t in enumerate(sorted(rng.uniform(.05, .95, n))):
            c.set(cv2.CAP_PROP_POS_MSEC, float(t) * d * 1000)
            ok, fr = c.read()
            if not ok:
                continue
            h, w = fr.shape[:2]
            if max(h, w) > 1600:
                fr = cv2.resize(fr, None, fx=1600 / max(h, w), fy=1600 / max(h, w), interpolation=cv2.INTER_AREA)
            yield f"v{vi:02d}_{k}", Image.fromarray(fr[..., ::-1])
        c.release()


def before(db, im):
    """The scan as it was: legacy detector, embeds every crop, similar.find with the catalogue floor."""
    views = imaging.find_screens(im, 1)
    im = imaging.trim_bars(views[0] if views else im)
    dets = ai.detect_objects_legacy(im)[:8]
    vecs = ai.embed_products([ai.crop(im, d["box"]) for d in dets]) if dets else []
    return [dict(type_id=d["type_id"], label=d["label"], category=d["category"], n=len(similar.find(db, v, d["label"], d["type_id"], d["color"], 6)[0]))
            for d, v in zip(dets, vecs)]


def after(db, im):
    t0 = time.perf_counter()
    r, dets, _, timings = viewer._analyse(im, None, t0)
    out = viewer._with_similar(db, dets)
    return [dict(type_id=d["type_id"], label=d["label"], category=d["category"], n=len(o["similar"])) for d, o in zip(dets, out)], r["outcome"]


def summarise(rows: list[dict], visible: set[str]) -> dict:
    fr = len(rows)
    garm = [[o for o in r["objs"] if o["type_id"] in CLOTHES] for r in rows]
    vis = [r["name"] in visible for r in rows]
    n_obj = sum(len(r["objs"]) for r in rows)
    ms = np.array([r["ms"] for r in rows])
    return dict(frames=fr, frames_with_a_visible_garment=sum(vis),
                frames_with_a_garment_detected=sum(bool(g) for g in garm),
                visible_frames_with_a_garment_detected=sum(bool(g) for g, v in zip(garm, vis) if v),
                detected_garments=sum(map(len, garm)), objects=n_obj, objects_per_frame=round(n_obj / fr, 2), garments_per_visible_frame=round(sum(len(g) for g, v in zip(garm, vis) if v) / max(sum(vis), 1), 2),
                objects_with_a_similar=sum(o["n"] > 0 for r in rows for o in r["objs"]), garments_with_a_similar=sum(o["n"] > 0 for g in garm for o in g),
                frames_with_a_similar=sum(any(o["n"] > 0 for o in r["objs"]) for r in rows),
                latency_ms=dict(p50=round(float(np.percentile(ms, 50))), p95=round(float(np.percentile(ms, 95))), mean=round(float(ms.mean()))))


def floors_table() -> list[dict]:
    """Coverage / precision of agent-labelled pairs under each rule (in-sample: the rules were designed on these pairs)."""
    from backend.services.similar import TAILORABLE, TAILORED
    from sceneseen.commercial.product_taxonomy import ProductInfo, load_taxonomy
    tax = load_taxonomy()
    pairs = json.loads((R / "reports/platform/unknown_scene_pairs.json").read_text())["pairs"]

    def run(name, floor, gate, suit):
        shown, items = [], 0
        for p in pairs:
            kept = []
            for c in p["candidates"]:
                if c["similarity"] < floor:
                    continue
                rel = tax.color_relation(p["color"], ProductInfo(c["product_type"], None, tuple(c["colors"])))
                if gate and rel == "different" and len(c["colors"]) == 1:
                    continue
                if suit and p["type_id"] == "suit" and c["product_type"] in TAILORABLE and not TAILORED.search(c["title"]):
                    continue
                kept.append(c["judgement"])
            items += bool(kept)
            shown += kept
        n = len(shown)
        return dict(rule=name, pairs_shown=n, objects_with_a_similar=items, objects=len(pairs), share_good=round(shown.count("G") / n, 3) if n else None,
                    share_wrong=round(shown.count("X") / n, 3) if n else None)
    return [run("catalogue floor 0.60 (before)", .60, False, False), run("scene floor 0.40", .40, False, False), run("0.40 + colour gate", .40, True, False),
            run("0.40 + colour gate + tailored-suit rule (after)", .40, True, True), run("0.35 + gate + suit", .35, True, True), run("0.45 + gate + suit", .45, True, True),
            run("no floor + gate + suit", 0.0, True, True)]


def main() -> None:
    import psutil
    proc = psutil.Process()
    rep: dict = dict(note=__doc__, model=ai.product_version(), catalogue_floor=similar.MIN_SIMILARITY, scene_floor=similar.floor(scene=True), device=os.environ["SCENESEEN_DEVICE"])
    with session_scope() as db:
        from sqlalchemy import func, select
        from backend.db.models import Product
        rep["catalogue_products"] = db.scalar(select(func.count()).select_from(Product))
        ai.embed_products([Image.new("RGB", (64, 64))])
        ai.detect_objects(Image.new("RGB", (320, 240)))
        ai.embed_frames([Image.new("RGB", (64, 64))])
        rep["rss_mb_after_warmup"] = round(proc.memory_info().rss / 1e6)
        for name, (seed, n, visible) in SETS.items():
            b, a = [], []
            for fname, im in frames(seed, n):
                im.thumbnail((1600, 1600))
                t = time.perf_counter()
                recognition.recognise(db, im)                      # the old scan ran recognition, then the objects
                ob = before(db, im)
                tb = (time.perf_counter() - t) * 1000
                t = time.perf_counter()
                oa, outcome = after(db, im)
                ta = (time.perf_counter() - t) * 1000
                b.append(dict(name=fname, objs=ob, ms=tb))
                a.append(dict(name=fname, objs=oa, ms=ta, outcome=outcome))
                print(name, fname, "before", len(ob), "after", len(oa), round(tb), round(ta), flush=True)
            rep[name] = dict(before=summarise(b, visible), after=summarise(a, visible), after_outcomes={o: sum(r["outcome"] == o for r in a) for o in {r["outcome"] for r in a}})
            rep[name]["note"] = "latency: the whole scan analysis in both cases (recognition + objects + Similar); before = one after the other, after = side by side"
    rep["rss_mb_after_run"] = round(proc.memory_info().rss / 1e6)
    rep["similar_rules_on_agent_labelled_pairs"] = floors_table()
    out = R / "reports/platform/unknown_scene_eval.json"
    out.write_text(json.dumps(rep, indent=1, default=str))
    print(json.dumps({k: v for k, v in rep.items() if k not in ("note",)}, indent=1, default=str)[:4000])


if __name__ == "__main__":
    main()
