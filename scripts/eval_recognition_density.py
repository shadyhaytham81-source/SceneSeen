"""How dense must the recognition index be?  Simulated phone photos of RANDOM moments of the two demo episodes, against indexes
of different density, plus frames of unrelated videos (never indexed, never published) to calibrate the reject rule.

Everything that decides (sampling, dedup, verification, decision) is the production code in backend/services/recognition.py;
only the vector search is an in-memory matrix product instead of pgvector.  Frames are graded against the scene boundaries stored
in the platform database for the two demo episodes.  Simulated photos are not real photos.

Usage:  python scripts/eval_recognition_density.py [queries_per_episode=120] [unknown_per_video=10]
Writes reports/platform/recognition_density.json"""
from __future__ import annotations

import io
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

R = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(R))
from backend.db.models import Episode, Scene, Shot  # noqa: E402
from backend.db.session import session_scope  # noqa: E402
from backend.services import ai, imaging  # noqa: E402
from backend.services import recognition as rec  # noqa: E402
from backend.services.storage import storage  # noqa: E402
from sqlalchemy import select  # noqa: E402

NQ = int(sys.argv[1]) if len(sys.argv) > 1 else 120
NU = int(sys.argv[2]) if len(sys.argv) > 2 else 10
rng = np.random.default_rng(11)
CONFIGS = [(0, -1), (4, 3), (2, 3), (1, 3), (0.5, 3), (1, -1), (1, 6), (1, 10)]       # (seconds between samples, dedup hamming; -1 none)
SWEEP = [(20, 2.0), (25, 2.0), (30, 2.0), (40, 2.0), (30, 1.5), (30, 3.0)]


def shoot(im: Image.Image, level: int) -> bytes:
    """level 0 clean screenshot, 1 normal phone photo, 2 hard phone photo (same simulation as scripts/recognition_eval.py). JPEG bytes."""
    if level == 0:
        a = np.asarray(im)[..., ::-1]
        return cv2.imencode(".jpg", np.ascontiguousarray(a), [1, 92])[1].tobytes()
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
    return cv2.imencode(".jpg", bg, [1, 70])[1].tobytes()


def duration(p: Path) -> float:
    c = cv2.VideoCapture(str(p))
    d = c.get(cv2.CAP_PROP_FRAME_COUNT) / max(c.get(cv2.CAP_PROP_FPS), 1)
    c.release()
    return d


# ---------------------------------------------------------------- the two demo episodes (ground truth from the platform database)
eps = []
with session_scope() as db:
    for e in db.scalars(select(Episode).where(Episode.video_key.is_not(None)).order_by(Episode.video_key)):
        sc = db.scalars(select(Scene).where(Scene.episode_id == e.id).order_by(Scene.number)).all()
        sh = db.scalars(select(Shot).where(Shot.episode_id == e.id).order_by(Shot.index)).all()
        if sc and sh:
            eps.append(dict(id=e.id, video=storage().local(e.video_key), scenes=[(s.id, s.number, s.start, s.end) for s in sc],
                            shots=[(s.index, s.start, s.end, s.scene_id) for s in sh], duration=e.duration))
print("episodes:", [(e["video"].name, len(e["scenes"]), len(e["shots"])) for e in eps])


def scene_at(e, t, guard=.25):
    for sid, n, a, b in e["scenes"]:
        if a + guard <= t < b - guard:
            return sid
    return None


# ---------------------------------------------------------------- index candidates: every frame any config wants, computed once
need: dict[tuple, dict] = {}                       # (episode idx, round(t,3)) -> features
cfg_frames: dict[tuple, list] = {}
for cfg in CONFIGS:
    cfg_frames[cfg] = []
    for ei, e in enumerate(eps):
        st = rec.sample_times([(a, b) for _, a, b, _ in e["shots"]], cfg[0])
        for si, t in st:
            need.setdefault((ei, t), {})
            cfg_frames[cfg].append((ei, si, t))
print("distinct frames to prepare:", len(need), "(per config:", {c: len(v) for c, v in cfg_frames.items()}, ")")
unit = {"grab": 0.0, "phash": 0.0, "embed": 0.0, "orb": 0.0, "jpeg": 0.0}
for ei, e in enumerate(eps):
    keys = sorted(k for k in need if k[0] == ei)
    t = time.perf_counter()
    ims = rec.grab_frames(e["video"], [k[1] for k in keys])
    unit["grab"] += time.perf_counter() - t
    for k, im in zip(keys, ims):
        if im is None:
            need.pop(k)
            continue
        t = time.perf_counter()
        ph = imaging.phash64(im)
        unit["phash"] += time.perf_counter() - t
        t = time.perf_counter()
        orb = rec._orb(im)
        unit["orb"] += time.perf_counter() - t
        t = time.perf_counter()
        b = io.BytesIO()
        im.save(b, "JPEG", quality=84)
        unit["jpeg"] += time.perf_counter() - t
        need[k].update(phash=ph, orb=orb, bytes=len(b.getvalue()), im=im)
keys = sorted(need)
t = time.perf_counter()
V = ai.embed_frames([need[k].pop("im") for k in keys])
unit["embed"] = time.perf_counter() - t
for k, v in zip(keys, V):
    need[k]["vec"] = v
n = len(keys)
unit_ms = {k: round(v / n * 1000, 2) for k, v in unit.items()}
print("unit costs ms/frame:", unit_ms)

# ---------------------------------------------------------------- queries: random moments of the demo episodes; unknown: other videos
jobs = []                     # (kind, episode idx | None, frame)
Q = []
for ei, e in enumerate(eps):
    got = 0
    while got < NQ:
        t = float(rng.uniform(.3, e["duration"] - .3))
        sid = scene_at(eps[ei], t)
        if sid is None:
            continue
        Q.append((ei, t, sid))
        got += 1
unknown_files = sorted([p for p in list((R / "data/videos").iterdir()) + list((R / "data/uploads").iterdir()) if p.suffix.lower() in (".mp4", ".mov", ".mkv")])
demo_sig = [(round(duration(e["video"])), cv2.VideoCapture(str(e["video"])).get(3)) for e in eps]
# a re-encoded copy of a demo episode sits in data/uploads (same length and frame width): it is the SAME content, not an unknown one
unknown_files = [p for p in unknown_files if (round(duration(p)), cv2.VideoCapture(str(p)).get(3)) not in demo_sig]
U = []
for p in unknown_files:
    d = duration(p)
    if d < 20:
        continue
    for t in rng.uniform(.05 * d, .95 * d, NU):
        U.append((p, float(t)))
print(len(Q), "known queries,", len(U), "unknown frames from", len({p for p, _ in U}), "videos")


def frame_of(video, t):
    im = rec.grab_frames(video, [t], 1280)[0]
    return im


QS = [(q, frame_of(eps[q[0]]["video"], q[1])) for q in Q]
US = [((p, t), frame_of(p, t)) for p, t in U]
QS, US = [x for x in QS if x[1] is not None], [x for x in US if x[1] is not None]
E = np.stack([need[k]["vec"] for k in keys])
KIDX = {k: i for i, k in enumerate(keys)}
rep = {"note": __doc__, "hardware": "Apple M4 (MPS)", "episodes": [e["video"].name for e in eps], "queries": len(QS), "unknown_frames": len(US),
       "unknown_videos": len({p.name for (p, _), _ in US}), "unit_ms_per_frame": unit_ms, "configs": {}, "levels": {}}


_inl, _memo, _keep = rec.inliers, {}, []


def _memo_inliers(a, b):
    k = (id(a), id(b))
    if k not in _memo:
        _memo[k] = _inl(a, b)
    return _memo[k]


rec.inliers = _memo_inliers                       # the same pair is verified once, however many thresholds are swept


def prepare(im: Image.Image):
    """Query-side work that does not depend on the index: views, vectors, features."""
    im = im.copy()
    im.thumbnail((1600, 1600))
    views = [imaging.trim_bars(v) for v in imaging.find_screens(im) + [im]]
    t = time.perf_counter()
    vec = ai.embed_frames(views)
    te = time.perf_counter() - t
    t = time.perf_counter()
    feats = [rec._orb(v) for v in views]
    _keep.append(feats)
    return dict(vec=vec, feats=feats, embed_ms=te * 1000, orb_ms=(time.perf_counter() - t) * 1000)


def judge(cfg, kept, hits_for, p, truth_scene, t_true=None, acc=rec.ACCEPT_INLIERS, mar=rec.MARGIN, per_scene=rec.PER_SCENE):
    S = (p["vec"] @ E[kept].T).max(0)
    order = np.argsort(-S)[:rec.TOP_FRAMES]
    hits = []
    for o in order:
        if S[o] < rec.MIN_COSINE:
            continue
        k = keys[kept[o]]
        sid = frame_scene[k]
        cand = rec.Candidate("s", "s", str(k[0]), 1, 1, sid, 0, k[1], float(S[o]))
        hits.append(rec.Hit(float(S[o]), str(k), k[1], sid, cand, (lambda k=k: need[k]["orb"])))
    t = time.perf_counter()
    ranked = rec.verify(hits, p["feats"], per_scene=per_scene)
    ms = (time.perf_counter() - t) * 1000
    outcome, cands, _ = rec.decide(ranked, acc, mar, rec.WEAK_INLIERS if acc >= 25 else max(9, int(acc * .6)))
    top = ranked[0] if ranked else None
    r = dict(outcome=outcome, right=bool(top and top.scene_id == truth_scene), verify_ms=ms, hits=len(hits), top_inl=top.inliers if top else 0,
             second_inl=ranked[1].inliers if len(ranked) > 1 else 0, top5=any(c.scene_id == truth_scene for c in ranked[:5] if c.inliers >= rec.WEAK_INLIERS))
    if top is not None and t_true is not None:
        r["err_best"] = abs(top.time - t_true)
        r["err_weighted"] = abs(rec.estimate_time(hits, top) - t_true)
    return r


frame_scene = {}
# shot position -> scene id (sample_times indexes shots by position in the list, same order as e["shots"])
for cfg, frs in cfg_frames.items():
    for ei, si, t in frs:
        frame_scene[(ei, t)] = eps[ei]["shots"][si][3]

summary = {}
for lv in (0, 1, 2):
    t = time.perf_counter()
    qp = [(q, prepare(Image.open(io.BytesIO(shoot(im, lv))).convert("RGB"))) for q, im in QS]
    up = [(u, prepare(Image.open(io.BytesIO(shoot(im, lv))).convert("RGB"))) for u, im in US]
    print(f"level {lv}: prepared {len(qp) + len(up)} photos in {time.perf_counter() - t:.0f}s", flush=True)
    rep["levels"][lv] = {"query_embed_ms_median": float(np.median([p["embed_ms"] for _, p in qp])), "query_orb_ms_median": float(np.median([p["orb_ms"] for _, p in qp]))}
    for cfg in CONFIGS:
        frs = cfg_frames[cfg]
        allk = [(ei, t) for ei, si, t in frs if (ei, t) in need]
        gi = [(ei, si) for ei, si, t in frs if (ei, t) in need]
        force = [abs(t - rec.mid(*eps[ei]["shots"][si][1:3])) < 1e-3 for ei, si, t in frs if (ei, t) in need]       # the middle frame is always kept, as in production
        keep = rec.dedup([ei * 10000 + si for ei, si in gi], [need[k]["phash"] for k in allk], cfg[1], force)
        kept = [KIDX[allk[i]] for i in keep]
        if lv == 0:
            nb = sum(need[allk[i]]["bytes"] for i in keep)
            rep["configs"][str(cfg)] = dict(every_seconds=cfg[0], dedup_hamming=cfg[1], sampled=len(allk), kept=len(keep), jpeg_mb=round(nb / 1e6, 2),
                                            kb_per_frame=round(nb / max(len(keep), 1) / 1000, 1), seconds_per_frame=round(sum(e["duration"] for e in eps) / len(keep), 2),
                                            build_s_estimate=round((len(allk) * (unit_ms["grab"] + unit_ms["phash"]) + len(keep) * (unit_ms["embed"] + unit_ms["orb"] + unit_ms["jpeg"])) / 1000, 1),
                                            embeddings_kb=round(len(keep) * 384 * 4 / 1000, 1), orb_cache_kb=round(len(keep) * 900 * (32 + 8) / 1000, 1))
        K = [judge(cfg, kept, None, p, q[2], q[1]) for q, p in qp]
        N = [judge(cfg, kept, None, p, None) for u, p in up]
        out = dict(known_recognised_right=np.mean([r["outcome"] == "recognised" and r["right"] for r in K]),
                   known_recognised_wrong=np.mean([r["outcome"] == "recognised" and not r["right"] for r in K]),
                   known_ambiguous=np.mean([r["outcome"] == "ambiguous" for r in K]),
                   known_unknown=np.mean([r["outcome"] == "unknown" for r in K]),
                   right_scene_first=np.mean([r["right"] for r in K]), right_scene_in_top5=np.mean([r["top5"] for r in K]),
                   unknown_rejected=np.mean([r["outcome"] == "unknown" for r in N]), unknown_false_accept=np.mean([r["outcome"] == "recognised" for r in N]),
                   unknown_false_accept_count=int(sum(r["outcome"] == "recognised" for r in N)), unknown_suggested=np.mean([r["outcome"] == "ambiguous" for r in N]),
                   time_err_best_median=float(np.median([r["err_best"] for r in K if r["outcome"] == "recognised" and r["right"]] or [np.nan])),
                   time_err_weighted_median=float(np.median([r["err_weighted"] for r in K if r["outcome"] == "recognised" and r["right"]] or [np.nan])),
                   time_err_best_p90=float(np.percentile([r["err_best"] for r in K if r["outcome"] == "recognised" and r["right"]] or [np.nan], 90)),
                   time_err_weighted_p90=float(np.percentile([r["err_weighted"] for r in K if r["outcome"] == "recognised" and r["right"]] or [np.nan], 90)),
                   verify_ms_median=float(np.median([r["verify_ms"] for r in K])), verify_ms_p95=float(np.percentile([r["verify_ms"] for r in K], 95)))
        if cfg in ((1, 3), (0.5, 3), (0, -1), (2, 3)):
            sw = {}
            for acc, mar in SWEEP:
                Ks = [judge(cfg, kept, None, p, q[2], None, acc, mar) for q, p in qp]
                Ns = [judge(cfg, kept, None, p, None, None, acc, mar) for u, p in up]
                sw[f"accept{acc}_margin{mar}"] = dict(known_recognised_right=float(np.mean([r["outcome"] == "recognised" and r["right"] for r in Ks])),
                                                      known_recognised_wrong=float(np.mean([r["outcome"] == "recognised" and not r["right"] for r in Ks])),
                                                      unknown_false_accept=float(np.mean([r["outcome"] == "recognised" for r in Ns])),
                                                      false_accept_count=int(sum(r["outcome"] == "recognised" for r in Ns)))
            out["threshold_sweep"] = sw
        # who fooled the reject rule (for manual inspection)
        out["false_accepts"] = [dict(video=u[0].name, t=round(u[1], 1), top_inliers=r["top_inl"]) for (u, _), r in zip(up, N) if r["outcome"] == "recognised"]
        out["unknown_top_inliers_p50_p95_max"] = [float(np.percentile([r["top_inl"] for r in N], x)) for x in (50, 95, 100)]
        out["known_wrong_top_inliers"] = [r["top_inl"] for r in K if r["outcome"] == "recognised" and not r["right"]]
        summary[(lv, str(cfg))] = out
        print(lv, cfg, {k: round(v, 3) for k, v in out.items() if isinstance(v, float)}, out["false_accepts"][:3], flush=True)
rep["results"] = {f"level{lv}|{c}": v for (lv, c), v in summary.items()}
o = R / "reports/platform"
o.mkdir(parents=True, exist_ok=True)
(o / "recognition_density.json").write_text(json.dumps(rep, indent=1, default=lambda x: round(float(x), 4)))
print("written", o / "recognition_density.json")
