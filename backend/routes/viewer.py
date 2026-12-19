"""Scanning a screen, saved products, recommendations."""
from __future__ import annotations

import logging
import os
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Header, Query, UploadFile
from pydantic import Field
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from .. import serializers as S
from ..auth import current_user, require_user, sha
from ..db import session as DB
from ..db.models import AnalyticsEvent, Product, SavedItem, Scan, Scene, User
from ..db.session import get_db
from ..errors import ApiError
from ..services import ai, analytics, imaging, recognition, scene_objects, similar
from ..services.common import limiter, page
from ..settings import get_settings
from .auth import Strict
from .public import VISIBLE_PRODUCT, live_episode

router = APIRouter(tags=["viewer"])
log = logging.getLogger("sceneseen.api")

# Path A (is this a known scene?) may use at most this long, counted from the start of the request; Path B (objects in the photo + live Similar)
# does not wait for it. The two run side by side (models are serialised by ai.lock, so this bounds the worst case rather than speeding up the typical one).
RECOGNITION_BUDGET_S = float(os.environ.get("SCENESEEN_RECOGNITION_BUDGET_S", "4"))
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="scan")


def _own(db: Session, scan_id: str, user: User | None, token: str | None) -> Scan:
    s = db.get(Scan, scan_id)
    if s is None or not ((user and s.user_id == user.id) or (token and s.owner_key == sha(token))):
        raise ApiError(404, "No such scan.")
    return s


def _similar_out(prods: dict, similar_: list[dict]) -> list[dict]:
    return [{"label": "Similar", "similarity": m["similarity"], "product": S.product(prods[m["product_id"]])} for m in similar_ if m["product_id"] in prods]


def _scan_out(db: Session, s: Scan) -> dict:
    """Exact results come from the recognised SCENE's verified placements; similar ones from what the photo shows."""
    scene = episode = None
    if s.episode_id:
        try:
            ep, pub, se, sh = live_episode(db, s.episode_id)
            episode = S.episode_line(ep, se.number) | {"show": S.show(sh)}
            if s.scene_id:
                scene = next(iter(S.snapshot_public(db, pub.snapshot, s.scene_id)), None)
        except ApiError:
            pass
    prods = S.products_by_id(db, [m["product_id"] for i in s.items for m in i["similar"]])
    items = [{k: i[k] for k in ("label", "category", "detection_confidence", "box", "message")} | {"similar": _similar_out(prods, i["similar"])} for i in s.items]
    cands = []
    for c in s.candidates:
        try:
            live_episode(db, c["episode_id"])
            cands.append(c)
        except ApiError:
            continue
    return {"id": s.id, "outcome": s.outcome, "reason": s.detail.get("reason"), "candidates": cands, "episode": episode, "scene": scene,
            "detected_items": items, "detection_note": s.detail.get("detection_note"), "discovery": _discovery(s), "processing_ms": s.processing_ms,
            "created_at": s.created_at}


def _discovery(s: Scan) -> dict:
    """Which path produced what. mode "known": the scene was recognised (Exact comes from its verified placements); "unknown": it was not,
    and everything shown comes from the objects in the photo and the live catalogue. Objects and Similar are found the same way in both modes."""
    d = s.detail.get("discovery") or {}
    mode = "known" if s.outcome == "recognised" else "unknown"
    return {"mode": mode, "recognition": d.get("recognition") or {"status": s.outcome}, "objects": {"source": "photo", "count": len(s.items)},
            "similar": {"source": "live_catalogue", "count": sum(len(i["similar"]) for i in s.items)}, "timings_ms": d.get("timings_ms") or {}}


def _read(f: UploadFile, mb: int) -> bytes:
    data = f.file.read(mb * 1024 * 1024 + 1)
    if len(data) > mb * 1024 * 1024:
        raise ApiError(413, f"The image is larger than {mb} MB.")
    return data


@router.post("/scans", status_code=201, dependencies=[Depends(limiter("scan", 20, 60))])
def create_scan(image: UploadFile = File(...), kind: Literal["camera", "screenshot", "upload"] = Form("camera"), episode_id: str | None = Form(None),
                surface: Literal["web", "mobile"] = Form("web"), session_id: str | None = Form(None, pattern=r"^[A-Za-z0-9_\-]{8,64}$"), user: User | None = Depends(current_user), db: Session = Depends(get_db)):
    """Recognise a photo of a screen. The photo is processed in memory and never stored."""
    t = time.perf_counter()
    im = imaging.decode(_read(image, get_settings().max_image_mb))
    im.thumbnail((1600, 1600))
    if episode_id:
        live_episode(db, episode_id)
    r, dets, note, timings = _analyse(im, episode_id, t)
    s = Scan(user_id=user.id if user else None, input_kind=kind, outcome=r["outcome"], candidates=r["candidates"], detail={"reason": r.get("reason")})
    if r["outcome"] == "recognised":
        s.episode_id, s.scene_id = r["candidates"][0]["episode_id"], r["candidates"][0]["scene_id"]
    elif episode_id:
        s.episode_id = episode_id
    t1 = time.perf_counter()
    try:
        s.items = _with_similar(db, dets)
    except ApiError:
        raise
    except Exception as e:
        log.warning("similar products failed: %s", e)
        s.items, note = [], "Similar products could not be searched for this photo."
    timings["similar"] = round((time.perf_counter() - t1) * 1000)
    if note:
        s.detail = s.detail | {"detection_note": note}
    s.detail = s.detail | {"discovery": {"recognition": {"status": r.get("status") or r["outcome"], "ms": timings["recognition"]}, "timings_ms": timings}}
    token = None
    if user is None:
        token = secrets.token_urlsafe(24)
        s.owner_key = sha(token)
    s.processing_ms = int((time.perf_counter() - t) * 1000)
    db.add(s)
    db.flush()
    found = s.outcome == "recognised"
    analytics.record(db, "scan", episode_id=s.episode_id if found else None, scene_id=s.scene_id if found else None, surface=surface)
    _scan_events(db, s, found, surface, session_id)
    db.commit()
    return _scan_out(db, s) | {"scan_token": token}


def _analyse(im, episode_id: str | None, t0: float) -> tuple[dict, list[dict], str | None, dict]:
    """Path A (recognition, within its time budget) and Path B (objects in the photo) side by side. Returns (recognition result, detections with
    vectors, note, timings). Raises the same ApiErrors the endpoint answers with."""
    det_f = _pool.submit(_detect, im)                                  # Path B models first: they never wait for Path A
    rec_f = _pool.submit(_recognise, im, episode_id)
    note, timings = None, {}
    try:
        dets, timings["detection"] = det_f.result()
    except ApiError:
        raise
    except Exception as e:             # recognition alone is still useful
        log.warning("object detection failed: %s", e)
        dets, note = [], "Objects could not be detected in this photo."
    try:
        r, timings["recognition"] = rec_f.result(timeout=max(.25, RECOGNITION_BUDGET_S - (time.perf_counter() - t0)))
    except FutureTimeout:
        r = {"outcome": "unknown", "candidates": [], "reason": "Scene recognition took too long, so only the objects in your photo were searched.", "status": "timeout"}
        timings["recognition"] = round(RECOGNITION_BUDGET_S * 1000)
    except ApiError:
        raise
    except (OSError, RuntimeError, ImportError) as e:          # weights missing / model cannot load: say so, do not crash
        log.error("recognition models unavailable: %s: %s", type(e).__name__, str(e)[:300])
        raise ApiError(503, "Image recognition is not available on this server right now. You can choose the show and episode yourself.", "ai_unavailable") from e
    return r, dets, note, timings


def _scan_events(db: Session, s: Scan, found: bool, surface: str, session_id: str | None) -> None:
    """Server-side events of one scan: completed, scene recognised, and one recommendation_generated per Similar product shown (rank, type).
    A detected object that got no relevant product records an `empty` event: that is the platform's unmet demand."""
    from ..db.models import Product
    ep, sc = (s.episode_id, s.scene_id) if found else (None, None)
    base = dict(scan_id=s.id, session_id=session_id)
    analytics.record(db, "scan_completed", episode_id=ep, scene_id=sc, surface=surface, detail={"outcome": s.outcome}, **base)
    if found:
        analytics.record(db, "scene_recognised", episode_id=ep, scene_id=sc, surface=surface, **base)
    for n, it in enumerate(s.items):
        _item_events(db, s, it, f"{s.id}:{n}", found, surface, session_id)


def _item_events(db: Session, s: Scan, it: dict, rec: str, found: bool, surface: str, session_id: str | None) -> None:
    from ..db.models import Product
    ep, sc = (s.episode_id, s.scene_id) if found else (None, None)
    base = dict(scan_id=s.id, session_id=session_id)
    pids = {x["product_id"] for x in it["similar"]}
    brand_of = dict(db.execute(select(Product.id, Product.brand_id).where(Product.id.in_(pids))).all()) if pids else {}
    if not it["similar"]:
        analytics.record(db, "recommendation_generated", episode_id=ep, scene_id=sc, surface=surface, recommendation_id=rec,
                         detail={"empty": True, "category": it.get("category"), "label": it.get("label")}, **base)
    for rank, x in enumerate(it["similar"], 1):
        analytics.record(db, "recommendation_generated", product_id=x["product_id"], brand_id=brand_of.get(x["product_id"]), episode_id=ep, scene_id=sc,
                         label="similar", surface=surface, recommendation_id=rec, rank=rank, detail={"category": it.get("category")}, **base)


def _trim_rect(im) -> tuple[int, int, int, int]:
    """The rectangle imaging.trim_bars keeps, as (x0, y0, x1, y1) in the pixels of `im`."""
    t = imaging.trim_bars(im)
    if t is im:
        return 0, 0, im.width, im.height
    import numpy as np
    a = np.asarray(im.convert("L"))
    rows, cols = np.where(a.mean(1) > 14)[0], np.where(a.mean(0) > 14)[0]
    return int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1


def _to_photo(box: list[float], work_size: tuple[int, int], trim: tuple[int, int, int, int], quad: list | None, photo_size: tuple[int, int]) -> list[float]:
    """A box in fractions of the analysed picture (trimmed, and straightened when a screen was found) -> fractions of the UPLOADED photo."""
    import numpy as np
    x0, y0, x1, y1 = trim
    pts = np.float32([[x0 + box[0] * (x1 - x0), y0 + box[1] * (y1 - y0)], [x0 + box[2] * (x1 - x0), y0 + box[1] * (y1 - y0)],
                      [x0 + box[2] * (x1 - x0), y0 + box[3] * (y1 - y0)], [x0 + box[0] * (x1 - x0), y0 + box[3] * (y1 - y0)]])
    if quad is not None:                                              # undo the perspective straightening of find_screens
        import cv2
        tw, th = work_size
        h = cv2.getPerspectiveTransform(np.float32([[0, 0], [tw, 0], [tw, th], [0, th]]), np.float32(quad))
        pts = cv2.perspectiveTransform(pts[None], h)[0]
    w, hh = photo_size
    out = [pts[:, 0].min() / w, pts[:, 1].min() / hh, pts[:, 0].max() / w, pts[:, 1].max() / hh]
    return [round(float(min(max(v, 0.0), 1.0)), 4) for v in out]


def _detect(im) -> tuple[list[dict], int]:
    """Path B, models only (no database): the objects in the photo and the product-model vector of each crop.
    Boxes are returned as fractions of the UPLOADED photo (the analysis may run on a straightened, trimmed screen)."""
    t = time.perf_counter()
    photo_size, quads = im.size, []
    views = imaging.find_screens(im, 1, quads)
    work = views[0] if views else im
    trim = _trim_rect(work)
    work = imaging.trim_bars(work)
    dets = ai.detect_objects(work)[:10]
    if dets and any("vec" not in d for d in dets):
        vecs = ai.embed_products([ai.crop(work, d["box"]) for d in dets])
        dets = [d | {"vec": v} for d, v in zip(dets, vecs)]
    base = (views[0].size if views else photo_size)
    dets = [d | {"box": _to_photo(d["box"], base, trim, quads[0] if views else None, photo_size)} for d in dets]
    return dets, round((time.perf_counter() - t) * 1000)


def _recognise(im, episode_id: str | None) -> tuple[dict, int]:
    """Path A, with its own database session (it runs beside Path B)."""
    t = time.perf_counter()
    db = DB.factory()()
    try:
        return recognition.recognise(db, im, episode_id), round((time.perf_counter() - t) * 1000)
    finally:
        db.close()


def _with_similar(db: Session, dets: list[dict]) -> list[dict]:
    out = []
    for d in dets:
        found, msg = similar.find(db, d["vec"], d["label"], d["type_id"], d["color"], 6, scene=True)
        out.append({"label": d["label"], "category": d["category"], "detection_confidence": round(d["score"], 3), "box": d["box"], "message": msg,
                    "similar": [{"product_id": m["product"].id, "similarity": m["similarity"]} for m in found]})
    return out


def _objects(db: Session, im) -> list[dict]:
    """Generic objects in the photo and similar catalogue products. Never identifies anything."""
    return _with_similar(db, _detect(im)[0])


@router.post("/scans/{scan_id}/region", dependencies=[Depends(limiter("scan_region", 40, 60))])
def scan_region(scan_id: str, image: UploadFile = File(...), label: str | None = Form(None, max_length=80), surface: Literal["web", "mobile"] = Form("mobile"),
                session_id: str | None = Form(None, pattern=r"^[A-Za-z0-9_\-]{8,64}$"), user: User | None = Depends(current_user),
                x_scan_token: str | None = Header(None), db: Session = Depends(get_db)):
    """Similar products for a region the viewer drew on a scan (the app crops on the device and sends only the crop). Never stored."""
    s = _own(db, scan_id, user, x_scan_token)
    im = imaging.decode(_read(image, get_settings().max_image_mb))
    im.thumbnail((800, 800))
    try:
        d = scene_objects.region(im, label)
    except ApiError:
        raise
    except (OSError, RuntimeError, ImportError) as e:
        log.error("region models unavailable: %s: %s", type(e).__name__, str(e)[:300])
        raise ApiError(503, "Image recognition is not available on this server right now.", "ai_unavailable") from e
    found, msg = (similar.find(db, d["vec"], d["label"], d["type_id"], d["color"], 6, scene=True) if d["searchable"] else
                  ([], "We could not tell what this is. Draw the box around one item."))
    item = {"label": d["label"], "category": d["category"], "message": msg,
            "similar": [{"product_id": m["product"].id, "similarity": m["similarity"]} for m in found]}
    n = sum(1 for e in db.scalars(select(AnalyticsEvent.recommendation_id).where(AnalyticsEvent.scan_id == s.id, AnalyticsEvent.recommendation_id.like(f"{s.id}:r%")).distinct()))
    _item_events(db, s, item, f"{s.id}:r{n}", s.outcome == "recognised", surface, session_id)
    db.commit()
    prods = S.products_by_id(db, [m["product_id"] for m in item["similar"]])
    return {"item": {"label": item["label"], "category": item["category"], "similar": _similar_out(prods, item["similar"]), "message": item["message"]}}


class Choose(Strict):
    episode_id: str
    scene_id: str | None = None


@router.patch("/scans/{scan_id}")
def choose_scene(scan_id: str, body: Choose, user: User | None = Depends(current_user), x_scan_token: str | None = Header(None),
                 db: Session = Depends(get_db)):
    """The viewer picked the episode (and scene): manual fallback, or one of several candidates."""
    s = _own(db, scan_id, user, x_scan_token)
    live_episode(db, body.episode_id)
    if body.scene_id:
        sc = db.get(Scene, body.scene_id)
        if sc is None or sc.episode_id != body.episode_id:
            raise ApiError(422, "That scene is not in that episode.")
    s.episode_id, s.scene_id, s.outcome = body.episode_id, body.scene_id, "manual"
    db.commit()
    return _scan_out(db, s)


@router.get("/scans/{scan_id}")
def get_scan(scan_id: str, user: User | None = Depends(current_user), x_scan_token: str | None = Header(None), db: Session = Depends(get_db)):
    return _scan_out(db, _own(db, scan_id, user, x_scan_token))


@router.get("/me/scans")
def my_scans(limit: int = Query(20, ge=1, le=50), offset: int = Query(0, ge=0), user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows, total = page(db, select(Scan).where(Scan.user_id == user.id).order_by(desc(Scan.created_at)), limit, offset)
    out = []
    for s in rows:
        o = _scan_out(db, s)
        out.append({"id": s.id, "outcome": s.outcome, "created_at": s.created_at, "episode": o["episode"],
                    "scene": {"id": o["scene"]["id"], "number": o["scene"]["number"], "thumb_url": o["scene"]["thumb_url"]} if o["scene"] else None,
                    "items": len(s.items)})
    return {"items": out, "total": total}


@router.delete("/me/scans/{scan_id}", status_code=204)
def delete_scan(scan_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    db.delete(_own(db, scan_id, user, None))
    db.commit()


@router.get("/me/saved")
def saved(limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows, total = page(db, select(SavedItem).where(SavedItem.user_id == user.id).order_by(desc(SavedItem.created_at)), limit, offset)
    p = S.products_by_id(db, [r.product_id for r in rows])
    return {"items": [S.product(p[r.product_id]) for r in rows if r.product_id in p], "total": total}


class Save(Strict):
    surface: Literal["web", "mobile"] = "web"
    episode_id: str | None = None
    label: Literal["exact", "similar"] | None = None


@router.put("/me/saved/{product_id}", status_code=204)
def save(product_id: str, body: Save | None = None, user: User = Depends(require_user), db: Session = Depends(get_db)):
    p = S.products_by_id(db, [product_id]).get(product_id)
    if p is None:
        raise ApiError(404, "This product is not available on SceneSeen.")
    if not db.scalar(select(SavedItem.id).where(SavedItem.user_id == user.id, SavedItem.product_id == product_id)):
        b = body or Save()
        db.add(SavedItem(user_id=user.id, product_id=product_id))
        analytics.record(db, "save", product=p, label=b.label, surface=b.surface)
        db.commit()


@router.delete("/me/saved/{product_id}", status_code=204)
def unsave(product_id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    r = db.scalar(select(SavedItem).where(SavedItem.user_id == user.id, SavedItem.product_id == product_id))
    if r:
        db.delete(r)
        db.commit()


@router.get("/recommendations")
def recommendations(limit: int = Query(12, ge=1, le=40), user: User | None = Depends(current_user), db: Session = Depends(get_db)):
    """Simple and explainable: same kinds and colours as what you saved, then what is popular. No model, no profile."""
    mine = []
    if user:
        mine = db.scalars(select(Product).join(SavedItem).where(SavedItem.user_id == user.id).order_by(desc(SavedItem.created_at)).limit(20)).all()
    out, why = [], "Popular on SceneSeen"
    if mine:
        why = "Because of products you saved"
        types, colors = {p.product_type for p in mine if p.product_type}, {c for p in mine for c in p.colors}
        st = VISIBLE_PRODUCT.where(Product.product_type.in_(types), Product.id.not_in([p.id for p in mine]))
        out = sorted(db.scalars(st.limit(200)), key=lambda p: -len(colors & set(p.colors)))[:limit]
    if len(out) < limit:
        pop = (select(AnalyticsEvent.product_id, func.count().label("n")).where(AnalyticsEvent.kind.in_(("store_click", "save", "product_view")))
               .group_by(AnalyticsEvent.product_id).subquery())
        st = VISIBLE_PRODUCT.outerjoin(pop, pop.c.product_id == Product.id).where(Product.id.not_in([p.id for p in out] + [p.id for p in mine]))
        out += list(db.scalars(st.order_by(pop.c.n.desc().nulls_last(), desc(Product.created_at)).limit(limit - len(out))))
    return {"reason": why, "items": [S.product(p) for p in out]}
