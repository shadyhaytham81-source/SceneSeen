"""Which indexed scene is on the screen? (a) DINOv2 nearest frames, (b) ORB + RANSAC geometric check on the best ones,
(c) an explicit decision: recognised, ambiguous or unknown. Only PUBLISHED episodes are searched.

The decision rests on geometric inliers, not on cosine similarity: two different frames of one room can be very
similar vectors, but they do not share dozens of keypoints under one homography. Thresholds and their measured
behaviour: docs/EVALUATION_PLATFORM.md (scripts/eval_recognition_density.py).

Index: a phone photographs a random moment, so every shot is sampled every EVERY_SECONDS plus both of its edges, and
frames that are perceptually identical to one already kept in the same shot are dropped (`sample_times`, `dedup`).
Each frame records the model and the sampling scheme in `embedding_model` ("<model>|<INDEX_VERSION>@<seconds>")."""
from __future__ import annotations

import base64
import hashlib
import io
import math
import time
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Callable

import numpy as np
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import Episode, ReferenceFrame, Scene, Season, Shot, Show
from . import ai, imaging, publishing
from .storage import storage

TOP_FRAMES = 40
RERANK = 10
PER_SCENE = 3             # at most this many frames of one scene are verified geometrically, so a dense index cannot crowd out a rival scene
MIN_COSINE = 0.35         # below this nothing is even a candidate
ACCEPT_INLIERS = 30       # one scene clearly verified geometrically
MARGIN = 2.0              # best scene needs this many times the inliers of the next scene
WEAK_INLIERS = 18         # worth offering as a suggestion

# indexing scheme (chosen on scripts/eval_recognition_density.py, see docs/EVALUATION_PLATFORM.md)
INDEX_VERSION = "dense-v1"
EVERY_SECONDS = 1.0       # sampling interval inside a shot
EDGE_SECONDS = 0.12       # frames this far inside both cuts of a shot
DEDUP_HAMMING = 3         # frames of one shot whose 64-bit perceptual hashes differ by at most this many bits count as the same
FRAME_LONG_SIDE = 960
ORB_FEATURES = 900


def index_version(every: float = EVERY_SECONDS) -> str:
    """What is written to ReferenceFrame.embedding_model: embedding model, then the sampling scheme."""
    return f"{ai.FRAME_VERSION}|{INDEX_VERSION}@{every:g}s"


@dataclass
class Candidate:
    show_id: str
    show_title: str
    episode_id: str
    season: int
    episode: int
    scene_id: str | None
    scene_number: int | None
    time: float
    similarity: float
    inliers: int = 0

    def public(self) -> dict:
        return {k: getattr(self, k) for k in ("show_id", "show_title", "episode_id", "season", "episode", "scene_id", "scene_number")} | {
            "time": round(self.time, 2), "visual_similarity": round(self.similarity, 3), "matched_points": self.inliers}


@dataclass
class Hit:
    """One indexed frame found by vector search."""
    sim: float
    frame_id: str
    time: float
    scene_key: str
    cand: Candidate                                   # template: the scene this frame belongs to
    orb: Callable[[], tuple] | None = None            # loads its keypoints; None when the picture is gone
    inliers: int | None = None                        # set once verified
    view: int | None = None


# ---------------------------------------------------------------- features

def _orb(im: Image.Image, n: int = ORB_FEATURES):
    """(keypoint coordinates [N,2], descriptors [N,32]) of a picture; (None, None) when it has no texture."""
    import cv2
    im = im.convert("L")
    im.thumbnail((640, 640))
    kps, des = cv2.ORB_create(n, fastThreshold=8).detectAndCompute(np.asarray(im), None)
    if des is None or not kps:
        return None, None
    return np.float32([k.pt for k in kps]), des


def inliers(a, b) -> int:
    """Matched keypoints that agree on one plausible homography."""
    import cv2
    (pa, da), (pb, db_) = a, b
    if da is None or db_ is None or len(pa) < 8 or len(pb) < 8:
        return 0
    good = [m for m, *r in (p for p in cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da, db_, k=2) if len(p) == 2)
            if m.distance < .8 * r[0].distance]
    if len(good) < 8:
        return 0
    H, mask = cv2.findHomography(np.float32([pa[m.queryIdx] for m in good]), np.float32([pb[m.trainIdx] for m in good]), cv2.RANSAC, 6.0)
    if H is None:
        return 0
    det = H[0, 0] * H[1, 1] - H[0, 1] * H[1, 0]
    if not .05 < abs(det) < 20 or det < 0:             # collapsed, exploded or mirrored: not a screen photo
        return 0
    return int(mask.sum())


def _orb_dir():
    from ..settings import get_settings
    d = get_settings().var_dir / "orb"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _orb_file(image_key: str):
    return _orb_dir() / (hashlib.sha1(f"{ORB_FEATURES}:{image_key}".encode()).hexdigest() + ".npz")


@lru_cache(maxsize=4096)
def ref_orb(image_key: str):
    """Keypoints of an indexed frame, computed once and kept on disk (frames never change under their key)."""
    f = _orb_file(image_key)
    if f.exists():
        try:
            z = np.load(f)
            return (z["pts"], z["des"]) if z["des"].size else (None, None)
        except (OSError, ValueError, KeyError):
            f.unlink(missing_ok=True)
    pts, des = _orb(Image.open(storage().local(image_key)))
    save_orb(image_key, (pts, des))
    return pts, des


def save_orb(image_key: str, feats) -> None:
    pts, des = feats
    tmp = _orb_file(image_key).with_suffix(".tmp.npz")
    np.savez(tmp, pts=pts if pts is not None else np.zeros((0, 2), np.float32), des=des if des is not None else np.zeros((0, 32), np.uint8))
    tmp.replace(_orb_file(image_key))


# ---------------------------------------------------------------- indexing (pure parts)

def sample_times(shots: list[tuple[float, float]], every: float = EVERY_SECONDS, edge: float = EDGE_SECONDS) -> list[tuple[int, float]]:
    """[(shot position, seconds)]: both edges of every shot (just inside the cuts), the exact middle (the frame object boxes are drawn on,
    see `mid`) and interior points so that no moment is further than every/2 from a sample. `every` <= 0 gives the old scheme:
    the middle of each shot only."""
    out = []
    for i, (a, b) in enumerate(shots):
        d = max(b - a, 0.0)
        if every <= 0:
            out.append((i, a + d / 2))
            continue
        e = min(edge, d / 4)
        ts = {round(a + e, 3), round(b - e, 3), round(a + d / 2, 3)}
        n = max(1, math.ceil(d / every))
        ts |= {round(a + d * (k + .5) / n, 3) for k in range(n)}
        out += [(i, t) for t in sorted(ts)]
    return out


class Deduper:
    """Drops a frame whose 64-bit perceptual hash is within `max_hamming` bits of one already kept in the same group (shot).
    Negative `max_hamming` keeps everything."""

    def __init__(self, max_hamming: int = DEDUP_HAMMING):
        self.max, self.kept = max_hamming, {}

    def keep(self, group, h: int, force: bool = False) -> bool:
        seen = self.kept.setdefault(group, [])
        if not force and self.max >= 0 and any(bin((h ^ k) & ((1 << 64) - 1)).count("1") <= self.max for k in seen):
            return False
        seen.append(h)
        return True


def mid(start: float, end: float) -> float:
    """The instant of a shot where objects are detected and boxes are drawn; the index always holds this frame."""
    return round(start + max(end - start, 0.0) / 2, 3)


def dedup(groups: list, hashes: list[int], max_hamming: int = DEDUP_HAMMING, force: list[bool] | None = None) -> list[int]:
    """Indices to keep, in order. `force[i]` keeps frame i whatever it looks like (the middle frame of a shot)."""
    d = Deduper(max_hamming)
    return [i for i, (g, h) in enumerate(zip(groups, hashes)) if d.keep(g, h, bool(force and force[i]))]


def grab_frames(video, times: list[float], long_side: int = FRAME_LONG_SIDE) -> list[Image.Image | None]:
    """Frames at the given seconds (None where the video has none)."""
    import cv2
    cap = cv2.VideoCapture(str(video))
    out: list[Image.Image | None] = []
    try:
        for t in times:
            cap.set(cv2.CAP_PROP_POS_MSEC, max(t, 0) * 1000)
            ok, bgr = cap.read()
            if not ok or bgr is None:
                out.append(None)
                continue
            h, w = bgr.shape[:2]
            s = long_side / max(h, w)
            if s < 1:
                bgr = cv2.resize(bgr, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
            out.append(Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)))
    finally:
        cap.release()
    return out


# ---------------------------------------------------------------- search and decision

def search(db: Session, vecs: np.ndarray, episode_id: str | None = None, include_unpublished: bool = False) -> list[tuple]:
    best: dict[str, tuple] = {}
    for v in vecs:
        d = ReferenceFrame.embedding.cosine_distance(v.tolist())
        st = (select(ReferenceFrame, d.label("d"), Shot.scene_id, Scene.number, Episode.number, Season.number, Show.id, Show.title)
              .join(Shot, Shot.id == ReferenceFrame.shot_id).outerjoin(Scene, Scene.id == Shot.scene_id)
              .join(Episode, Episode.id == ReferenceFrame.episode_id).join(Season, Season.id == Episode.season_id)
              .join(Show, Show.id == Season.show_id)
              .where(ReferenceFrame.embedding.is_not(None), ReferenceFrame.embedding_model.like(ai.FRAME_VERSION + "%"))
              .order_by(d).limit(TOP_FRAMES))
        if not include_unpublished:
            st = st.where(publishing.live_filter())
        if episode_id:
            st = st.where(Episode.id == episode_id)
        for row in db.execute(st):
            s = 1 - row[1]
            if s >= MIN_COSINE and (row[0].id not in best or s > best[row[0].id][0]):
                best[row[0].id] = (s, row)
    return sorted(best.values(), key=lambda x: -x[0])


def _hits(rows: list[tuple]) -> list[Hit]:
    out = []
    for s, (rf, _d, scene_id, sn, en, se, show_id, title) in rows:
        key = rf.image_key
        out.append(Hit(s, rf.id, rf.time, scene_id or rf.id, Candidate(show_id, title, rf.episode_id, se, en, scene_id, sn, rf.time, s),
                       (lambda k=key: ref_orb(k)) if storage().exists(key) else None))
    return out


def verify(hits: list[Hit], feats: list, rerank: int = RERANK, per_scene: int = PER_SCENE) -> list[Candidate]:
    """Verify the best frames geometrically and fold them into scenes, best first. `hits` are sorted by cosine, best first.
    Sets Hit.inliers / Hit.view on the frames that were verified."""
    seen: dict[str, int] = {}
    todo = []
    for h in hits:
        if len(todo) < rerank and seen.get(h.scene_key, 0) < per_scene:
            seen[h.scene_key] = seen.get(h.scene_key, 0) + 1
            todo.append(h)
    for h in todo:
        if h.orb is not None:
            ref = h.orb()
            ks = [inliers(f, ref) for f in feats]
            h.inliers, h.view = max(ks), int(np.argmax(ks))
        else:
            h.inliers = 0
    cands: dict[str, Candidate] = {}
    for h in hits:
        c, k = cands.get(h.scene_key), h.inliers or 0
        if c is None:
            cands[h.scene_key] = Candidate(**{**h.cand.__dict__, "time": h.time, "similarity": h.sim, "inliers": k})
        elif k > c.inliers:
            c.inliers, c.time, c.similarity = k, h.time, max(h.sim, c.similarity)
    return sorted(cands.values(), key=lambda c: (-c.inliers, -c.similarity))


def estimate_time(hits: list[Hit], top: Candidate, window: float = 3.0) -> float:
    """Seconds into the episode: inlier-weighted mean of the verified frames of the winning scene that are about as good as the
    best one and lie within `window` seconds of it."""
    mine = [h for h in hits if h.inliers and h.cand.scene_id == top.scene_id and h.cand.episode_id == top.episode_id]
    if not mine:
        return top.time
    best = max(mine, key=lambda h: h.inliers)
    near = [h for h in mine if h.inliers >= .6 * best.inliers and abs(h.time - best.time) <= window]
    w = np.array([h.inliers for h in near], float)
    return float(np.dot(w, [h.time for h in near]) / w.sum())


def decide(ranked: list[Candidate], accept: int = ACCEPT_INLIERS, margin: float = MARGIN, weak: int = WEAK_INLIERS) -> tuple[str, list[Candidate], str | None]:
    """(outcome, candidates to show, reason). The one place where the thresholds are applied."""
    if not ranked:
        return "unknown", [], "Nothing indexed looks like this."
    top, second = ranked[0], ranked[1].inliers if len(ranked) > 1 else 0
    if top.inliers >= accept and top.inliers >= margin * max(second, 1):
        return "recognised", [c for c in ranked[:3] if c is top or c.inliers >= weak], None
    ws = [c for c in ranked if c.inliers >= weak][:4]
    if ws:
        why = ("The best scene is not clearly ahead of the next one." if top.inliers >= accept
               else "The best scene is only weakly confirmed.")
        return "ambiguous", ws, why
    return "unknown", [], "No indexed scene could be confirmed."


def _views(im: Image.Image, trace: dict | None = None) -> list[Image.Image]:
    quads: list = []
    screens = imaging.find_screens(im, quads_out=quads)
    raw = screens + [im]
    views = [imaging.trim_bars(v) for v in raw]
    if trace is not None:
        trace["preprocess"] = {
            "input_size": list(im.size),
            "screens": [{"quad": q, "rectified_size": list(s.size), "rectified_jpeg": _data_url(s)} for q, s in zip(quads, screens)],
            "views": [{"kind": "screen" if i < len(screens) else "whole", "size": list(v.size), "letterbox_trim": _trim_box(r)}
                      for i, (r, v) in enumerate(zip(raw, views))]}
    return views


def _trim_box(im: Image.Image, thr: int = 14) -> list[int] | None:
    """[left, top, right, bottom] kept by imaging.trim_bars, or None when nothing is trimmed."""
    a = np.asarray(im.convert("L"))
    rows, cols = np.where(a.mean(1) > thr)[0], np.where(a.mean(0) > thr)[0]
    if len(rows) < a.shape[0] * .4 or len(cols) < a.shape[1] * .4:
        return None
    box = [int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1]
    return None if box == [0, 0, a.shape[1], a.shape[0]] else box


def _data_url(im: Image.Image, side: int = 480) -> str:
    im = im.copy()
    im.thumbnail((side, side))
    b = io.BytesIO()
    im.save(b, "JPEG", quality=75)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()


def _run(db: Session, im: Image.Image, episode_id: str | None, include_unpublished: bool, trace: dict | None):
    ms: dict[str, float] = {}
    t = time.perf_counter()

    def lap(name):
        nonlocal t
        n = time.perf_counter()
        ms[name] = round((n - t) * 1000, 1)
        t = n
    views = _views(im, trace)
    lap("preprocess")
    vecs = ai.embed_frames(views)
    lap("embed")
    rows = search(db, vecs, episode_id, include_unpublished)
    lap("search")
    if not rows:
        return {"outcome": "unknown", "candidates": [], "reason": "Nothing indexed looks like this."}, [], [], ms
    hits = _hits(rows)
    feats = [_orb(v) for v in views]
    lap("query_features")
    ranked = verify(hits, feats)
    lap("verify")
    outcome, cands, why = decide(ranked)
    res = {"outcome": outcome, "candidates": [c.public() for c in cands]}
    if outcome == "unknown":
        res["reason"] = why
    return res, hits, ranked, ms


def recognise(db: Session, im: Image.Image, episode_id: str | None = None, include_unpublished: bool = False) -> dict:
    return _run(db, im, episode_id, include_unpublished, None)[0]


def diagnose(db: Session, im: Image.Image, episode_id: str | None = None, include_unpublished: bool = True) -> dict:
    """Everything recognise() did, step by step, for the Recognition Lab. Operator tool: unpublished episodes are searched by default
    and the response carries rectified pictures, so it is never exposed on a public route."""
    t0 = time.perf_counter()
    trace: dict = {}
    res, hits, ranked, ms = _run(db, im, episode_id, include_unpublished, trace)
    ms["total"] = round((time.perf_counter() - t0) * 1000, 1)
    decision = decide(ranked)
    top = ranked[0] if ranked else None
    why = decision[2]
    return {
        "outcome": res["outcome"], "reason": why,
        "decision": {"outcome": res["outcome"], "reason": why or "One scene is verified and clearly ahead of the next one.",
                     "top_matched_points": top.inliers if top else 0, "second_matched_points": ranked[1].inliers if len(ranked) > 1 else 0,
                     "rule": {"accept_matched_points": ACCEPT_INLIERS, "margin": MARGIN, "suggest_matched_points": WEAK_INLIERS, "min_cosine": MIN_COSINE}},
        "candidates": res["candidates"],
        "estimated_time": round(estimate_time(hits, top), 2) if top and res["outcome"] != "unknown" else None,
        "scenes": [c.public() for c in ranked[:8]],
        "top_frames": [{"frame_id": h.frame_id, "episode_id": h.cand.episode_id, "show_title": h.cand.show_title, "scene_id": h.cand.scene_id,
                        "scene_number": h.cand.scene_number, "time": round(h.time, 2), "cosine": round(h.sim, 4), "matched_points": h.inliers,
                        "view": trace.get("preprocess", {}).get("views", [{}] * 9)[h.view]["kind"] if h.view is not None else None}
                       for h in hits[:15]],
        "frames_searched": len(hits),
        "timings_ms": ms,
        **trace,
    }
