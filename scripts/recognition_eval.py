"""Evaluate scene recognition (backend/services/recognition.py) on the local development cache.

Index: one frame per unique shot of some videos (as the platform does). Queries: a DIFFERENT instant of an indexed shot,
photographed from a simulated screen (perspective, moire, glare, blur, JPEG). Unknowns: other videos, same simulation.
Simulated photos are not real ones: real-phone evaluation is still required (docs/EVALUATION_PLATFORM.md).
Writes reports/platform/recognition_sim.json.   Usage: python scripts/recognition_eval.py [queries] [unknowns]"""
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

R = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(R))
from backend.services import ai, imaging  # noqa: E402
from backend.services import recognition as rec  # noqa: E402
from sceneseen.commercial.frames import extract_frame  # noqa: E402

rng = np.random.default_rng(5)
NQ, NU = int(sys.argv[1]) if len(sys.argv) > 1 else 150, int(sys.argv[2]) if len(sys.argv) > 2 else 150


def shoot(im: Image.Image, level: int) -> Image.Image:
    """level 0 clean screenshot, 1 normal phone photo, 2 hard phone photo."""
    if level == 0:
        return im
    a = np.asarray(im)[..., ::-1].astype(np.float32)
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    a *= 1 + .05 * level * np.sin(xx * 2 * np.pi / rng.uniform(3, 7) + yy * .3)[..., None]
    g = np.exp(-((xx - rng.uniform(0, w)) ** 2 + (yy - rng.uniform(0, h)) ** 2) / (2 * (.12 * w) ** 2))[..., None]
    a = a * (1 - .35 * level * g) + 255 * .35 * level * g
    a = np.clip(a * rng.uniform(.6, 1.1) + rng.uniform(-9, 9, 3) * level, 0, 255).astype(np.uint8)
    H, W, m, s = 960, 1280, {1: .05, 2: .12}[level], rng.uniform(.6, .9)
    bg = np.full((H, W, 3), rng.integers(10, 90), np.uint8)
    x0, y0 = W * (1 - s) / 2, (H - W * s * h / w) / 2
    q = np.float32([[x0, y0], [W - x0, y0], [W - x0, H - y0], [x0, H - y0]]) + np.float32(rng.uniform(-m, m, (4, 2))) * np.float32([W * s, W * s * h / w])
    cv2.warpPerspective(a, cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), q), (W, H), bg, borderMode=cv2.BORDER_TRANSPARENT)
    bg = cv2.GaussianBlur(bg, (0, 0), .5 + level * .6)
    bg = np.clip(bg + rng.normal(0, 4 * level, bg.shape), 0, 255).astype(np.uint8)
    return Image.fromarray(cv2.imdecode(cv2.imencode(".jpg", bg, [1, 70])[1], 1)[..., ::-1])


vids = []
for d in sorted((R / "data/cache").iterdir()):
    f, v = d / "commercial" / "frames_1280", R / "data/uploads" / f"{d.name}.mp4"
    if f.exists() and (d / "result.json").exists() and v.exists() and len(list(f.glob("*.jpg"))) >= 15:
        vids.append((d.name, f, v, json.loads((d / "result.json").read_text())))
known, other = vids[:-3], vids[-3:]
idx = []
for name, f, v, r in known:
    shots = {s["index"]: s for s in r["debug"]["shots"]}
    for p in sorted(f.glob("*.jpg")):
        k = int(p.stem.split("_")[1])
        scene = next((s["scene_id"] for s in r["scenes"] if s["start_seconds"] <= (shots[k]["start"] + shots[k]["end"]) / 2 < s["end_seconds"]), None)
        idx.append(dict(path=p, video=name, file=v, shot=shots[k], scene=(name, scene)))
print(len(known), "indexed videos,", len(idx), "frames;", len(other), "unknown videos")
E = ai.embed_frames([Image.open(i["path"]).convert("RGB") for i in idx])
CLIP = ai.embed_products([Image.open(i["path"]).convert("RGB") for i in idx])
bits = lambda v: np.array([(int(v) >> k) & 1 for k in range(64)], np.int8)
PH = np.stack([bits(imaging.phash64(Image.open(i["path"]).convert("RGB"))) for i in idx])
ORB: dict[int, tuple] = {}


def methods(photo: Image.Image) -> dict:
    """Nearest indexed frame by each method alone, on the same views (screen straightened + whole photo)."""
    photo.thumbnail((1600, 1600))
    views = [imaging.trim_bars(x) for x in imaging.find_screens(photo) + [photo]]
    ham = np.min([np.abs(PH - bits(imaging.phash64(v))).sum(1) for v in views], axis=0)
    return {"phash": idx[int(ham.argmin())]["scene"], "openclip_b32": idx[int((ai.embed_products(views) @ CLIP.T).max(0).argmax())]["scene"],
            "dinov2_small": idx[int((ai.embed_frames(views) @ E.T).max(0).argmax())]["scene"]}


def grab(v: Path, t: float) -> Image.Image:
    out = R / "data/platform/eval_tmp.jpg"
    out.parent.mkdir(parents=True, exist_ok=True)
    extract_frame(v, t, 1280, out)
    return Image.open(out).convert("RGB")


def run(photo: Image.Image):
    t = time.perf_counter()
    photo.thumbnail((1600, 1600))
    views = [imaging.trim_bars(x) for x in imaging.find_screens(photo) + [photo]]
    S = (ai.embed_frames(views) @ E.T).max(0)
    order = np.argsort(-S)[:rec.TOP_FRAMES]
    feats = [rec._orb(x) for x in views]
    by: dict = {}
    for n, k in enumerate(order):
        if S[k] < rec.MIN_COSINE:
            continue
        c = 0
        if n < rec.RERANK:
            ORB.setdefault(k, rec._orb(Image.open(idx[k]["path"])))
            c = max(rec.inliers(f, ORB[k]) for f in feats)
        sc = idx[k]["scene"]
        if sc not in by or c > by[sc][0]:
            by[sc] = (c, float(S[k]), idx[k]["video"])
    ranked = sorted(by.items(), key=lambda x: (-x[1][0], -x[1][1]))
    return dict(scenes=[(list(s), c, round(sim, 3)) for s, (c, sim, _) in ranked[:5]], top_frame_scene=idx[order[0]]["scene"], ms=(time.perf_counter() - t) * 1000,
                screens=len(views) - 1)


long = [i for i in idx if i["shot"]["end"] - i["shot"]["start"] >= 1.2]
Q = [long[k] for k in rng.choice(len(long), min(NQ, len(long)), False)]
U = []
for name, f, v, r in other:
    U += [(v, s) for s in r["debug"]["shots"] if s["end"] - s["start"] >= 1.2]
U = [U[k] for k in rng.choice(len(U), min(NU, len(U)), False)]
at = lambda s: s["start"] + rng.choice([.2, .8]) * (s["end"] - s["start"])
QI = [(i, grab(i["file"], at(i["shot"]))) for i in Q]
UI = [grab(v, at(s)) for v, s in U]
rep = {"note": __doc__, "index_videos": len(known), "index_frames": len(idx), "queries": len(QI), "unknown": len(UI), "hardware": "Apple M4 (MPS)", "levels": {}}
raw = {}
for lv in (0, 1, 2):
    shots_ = [(i, shoot(im.copy(), lv)) for i, im in QI]
    K = [(i, run(p.copy())) for i, p in shots_]
    M = [(i, methods(p.copy())) for i, p in shots_]
    N = [run(shoot(im.copy(), lv)) for im in UI]
    raw[lv] = ([(list(i["scene"]), k) for i, k in K], N)
    out = {"methods_scene_top1": {m: float(np.mean([r[m] == i["scene"] for i, r in M])) for m in ("phash", "openclip_b32", "dinov2_small")},
           "scene_top1_embedding_only": np.mean([k["top_frame_scene"] == i["scene"] for i, k in K]),
           "scene_top1_reranked": np.mean([bool(k["scenes"]) and tuple(k["scenes"][0][0]) == i["scene"] for i, k in K]),
           "scene_top5": np.mean([any(tuple(s[0]) == i["scene"] for s in k["scenes"]) for i, k in K]),
           "screen_found_known": np.mean([k["screens"] > 0 for _, k in K]), "median_ms": np.median([k["ms"] for _, k in K]), "p95_ms": np.percentile([k["ms"] for _, k in K], 95)}

    def decide(k, acc, mar, weak):
        s = k["scenes"]
        if not s:
            return "unknown"
        second = s[1][1] if len(s) > 1 else 0
        return "recognised" if s[0][1] >= acc and s[0][1] >= mar * max(second, 1) else "ambiguous" if s[0][1] >= weak else "unknown"
    for acc, mar, weak in [(rec.ACCEPT_INLIERS, rec.MARGIN, rec.WEAK_INLIERS), (12, 1.5, 9), (15, 1.5, 10), (18, 1.5, 12), (22, 1.5, 14), (26, 1.5, 16), (30, 2, 18)]:
        dk = [decide(k, acc, mar, weak) for _, k in K]
        right = [bool(k["scenes"]) and tuple(k["scenes"][0][0]) == i["scene"] for i, k in K]
        dn = [decide(k, acc, mar, weak) for k in N]
        out[f"accept{acc}_margin{mar}_weak{weak}"] = {
            "recognised_correct": np.mean([d == "recognised" and r for d, r in zip(dk, right)]), "recognised_wrong_scene": np.mean([d == "recognised" and not r for d, r in zip(dk, right)]),
            "ambiguous_contains_right": np.mean([d == "ambiguous" and any(tuple(s[0]) == i["scene"] and s[1] >= weak for s in k["scenes"][:4]) for d, (i, k) in zip(dk, K)]),
            "unknown_rejected": np.mean([d == "unknown" for d in dn]), "unknown_falsely_recognised": np.mean([d == "recognised" for d in dn]),
            "unknown_shown_as_suggestion": np.mean([d == "ambiguous" for d in dn])}
    rep["levels"][lv] = json.loads(json.dumps(out, default=lambda x: round(float(x), 4)))
    print(lv, json.dumps(rep["levels"][lv], indent=1))
o = R / "reports/platform"
o.mkdir(parents=True, exist_ok=True)
(o / "recognition_sim.json").write_text(json.dumps(rep, indent=1))
