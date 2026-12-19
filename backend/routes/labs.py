"""Operator labs: why did a photo (not) match, how healthy is the recognition index, which model ranks similar products best.
Operator tools only: they accept unpublished content and return internals, so none of this is exposed to viewers."""
from __future__ import annotations

import time

import numpy as np
from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import serializers as S
from ..auth import require_operator
from ..db.models import Episode, Job, ObjectInstance, ObjectOccurrence, Product, ProductImage, ReferenceFrame, Scene, Season, Shot, Show, User
from ..db.session import get_db
from ..errors import ApiError
from ..services import ai, imaging, jobs, recognition, similar, tasks
from ..services.common import audit, limiter
from ..services.storage import storage
from ..settings import get_settings

router = APIRouter(prefix="/labs", tags=["labs"])
OP = Depends(require_operator)


def _read(f: UploadFile, mb: int) -> bytes:
    data = f.file.read(mb * 1024 * 1024 + 1)
    if len(data) > mb * 1024 * 1024:
        raise ApiError(413, f"The image is larger than {mb} MB.")
    return data


# ---------------------------------------------------------------- objects in a scene photo (Path B)

@router.post("/scene-objects", dependencies=[Depends(limiter("labs-scene-objects", 30, 60))])
def scene_objects_lab(image: UploadFile = File(...), _: User = OP):
    """What the scanner finds in a photo before it looks for products: every clothing PROPOSAL (OWLv2 clothing boxes and per-person upper / lower body
    regions) with its detector score, its "is this clothing" margin and whether it was accepted, then the final objects. Nothing is stored."""
    from ..services import scene_objects
    ai.ensure_on()
    t = time.perf_counter()
    im = imaging.decode(_read(image, get_settings().max_image_mb))
    im.thumbnail((1600, 1600))
    views = imaging.find_screens(im, 1)
    im = imaging.trim_bars(views[0] if views else im)
    trace: dict = {}
    t1 = time.perf_counter()
    items = scene_objects.detect(im, trace=trace)
    return {"size": list(im.size), "proposals": trace.get("proposals", []),
            "objects": [{k: v for k, v in i.items() if k != "vec"} for i in items],
            "rule": {"propose_from_owl_score": scene_objects.PROPOSE, "trusted_owl_score": scene_objects.TRUST, "clothing_margin": scene_objects.CLOTHING_MARGIN,
                     "body_region_margin": scene_objects.BODY_MARGIN, "person_min_score": scene_objects.PERSON_MIN},
            "timings_ms": {"decode": round((t1 - t) * 1000, 1), "detect": round((time.perf_counter() - t1) * 1000, 1)}}


# ---------------------------------------------------------------- recognition

@router.post("/recognition", dependencies=[Depends(limiter("labs-recognition", 30, 60))])
def recognition_lab(image: UploadFile = File(...), episode_id: str | None = Form(None), published_only: bool = Form(False), _: User = OP, db: Session = Depends(get_db)):
    """Everything the scanner did with a photo, step by step: the screen it found, the rectified picture, the nearest indexed frames, the
    geometric check, the decision and why, and the time spent in every stage. The photo is processed in memory and not stored."""
    ai.ensure_on()
    t = time.perf_counter()
    im = imaging.decode(_read(image, get_settings().max_image_mb))
    im.thumbnail((1600, 1600))
    if episode_id and db.get(Episode, episode_id) is None:
        raise ApiError(404, "No such episode.")
    out = recognition.diagnose(db, im, episode_id, include_unpublished=not published_only)
    out["timings_ms"]["decode"] = round((time.perf_counter() - t) * 1000 - out["timings_ms"]["total"], 1)
    out["searched"] = "published episodes only" if published_only else "all episodes, including unpublished"
    return out


@router.get("/index-health")
def index_health(_: User = OP, db: Session = Depends(get_db)):
    """What can be recognised, how densely, with which model, and what failed."""
    eps = db.execute(select(Episode, Season.number, Show.title).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
                     .order_by(Show.title, Season.number, Episode.number)).all()
    counts = {r[0]: r[1:] for r in db.execute(select(ReferenceFrame.episode_id, func.count(), func.count(func.distinct(ReferenceFrame.shot_id)),
                                                   func.min(ReferenceFrame.time), func.max(ReferenceFrame.time)).group_by(ReferenceFrame.episode_id))}
    versions: dict[str, dict[str, int]] = {}
    for eid, v, n in db.execute(select(ReferenceFrame.episode_id, ReferenceFrame.embedding_model, func.count()).group_by(ReferenceFrame.episode_id, ReferenceFrame.embedding_model)):
        versions.setdefault(eid, {})[v or "unknown"] = n
    times: dict[str, list[float]] = {}
    for eid, t in db.execute(select(ReferenceFrame.episode_id, ReferenceFrame.time).order_by(ReferenceFrame.episode_id, ReferenceFrame.time)):
        times.setdefault(eid, []).append(t)
    shots = dict(db.execute(select(Shot.episode_id, func.count()).group_by(Shot.episode_id)).all())
    scenes = dict(db.execute(select(Scene.episode_id, func.count()).group_by(Scene.episode_id)).all())
    last = {}
    for j in db.scalars(select(Job).where(Job.kind.in_(("index_episode", "analyse_episode")), Job.status == "done", Job.finished_at.is_not(None)).order_by(Job.finished_at)):
        last[j.episode_id] = j                                       # the latest successful one wins
    failed = db.scalars(select(Job).where(Job.kind.in_(("index_episode", "analyse_episode")), Job.status == "failed").order_by(Job.created_at.desc()).limit(50)).all()
    current = recognition.index_version()
    out = []
    for e, season, title in eps:
        n, n_shots, t0, t1 = counts.get(e.id, (0, 0, None, None))
        ts = times.get(e.id, [])
        gaps = np.diff(ts) if len(ts) > 1 else np.array([])
        j = last.get(e.id)
        v = versions.get(e.id, {})
        out.append({
            "episode_id": e.id, "show": title, "season": season, "episode": e.number, "status": e.status, "published": e.status == "published",
            "duration_s": e.duration, "scenes": scenes.get(e.id, 0), "shots": shots.get(e.id, 0), "frames": n, "shots_with_frames": n_shots,
            "coverage_seconds_per_frame": round(e.duration / n, 2) if n and e.duration else None,
            "largest_gap_s": round(float(gaps.max()), 2) if len(gaps) else None,
            "model_versions": v, "up_to_date": bool(v) and set(v) == {current},
            "indexed_at": j.finished_at if j else None, "last_index": (j.result or {}).get("index") if j and j.kind == "analyse_episode" else (j.result if j else None),
            "problems": [p for p in (None if n else "no frames indexed: this episode cannot be recognised",
                                     "some shots have no frame" if n and shots.get(e.id, 0) > n_shots else None,
                                     "index built with an older scheme or model" if v and set(v) != {current} else None,
                                     "video is longer than the indexed range" if ts and e.duration and e.duration - ts[-1] > 10 else None) if p]})
    pv = dict(db.execute(select(ProductImage.embedding_model, func.count()).where(ProductImage.embedding.is_not(None)).group_by(ProductImage.embedding_model)).all())
    return {"index_version": current, "frame_model": ai.FRAME_VERSION, "sampling": {"every_seconds": recognition.EVERY_SECONDS, "dedup_hamming": recognition.DEDUP_HAMMING},
            "totals": {"episodes": len(out), "frames": sum(r["frames"] for r in out), "episodes_without_index": sum(1 for r in out if not r["frames"])},
            "episodes": out,
            "failed_jobs": [{"id": j.id, "kind": j.kind, "episode_id": j.episode_id, "error": j.error, "at": j.finished_at or j.created_at} for j in failed],
            "product_embeddings": {"active_model": ai.ACTIVE_PRODUCT_MODEL, "version": ai.product_version(), "by_version": {k or "none": v for k, v in pv.items()},
                                   "stale": sum(v for k, v in pv.items() if k != ai.product_version())},
            "episodes_with_stale_object_vectors": len(tasks.stale_episodes(db))}


@router.post("/index/{episode_id}", status_code=202)
def rebuild_index(episode_id: str, every_seconds: float | None = Query(None, ge=0.25, le=30), dedup_hamming: int | None = Query(None, ge=-1, le=16),
                  me: User = OP, db: Session = Depends(get_db)):
    """Queue a rebuild of this episode's recognition index (job kind "index_episode"). Defaults are the platform's sampling scheme."""
    ep = db.get(Episode, episode_id)
    if ep is None:
        raise ApiError(404, "No such episode.")
    if not ep.video_key:
        raise ApiError(409, "This episode has no video to index.")
    payload = {k: v for k, v in (("every_seconds", every_seconds), ("dedup_hamming", dedup_hamming)) if v is not None}
    j = jobs.enqueue(db, "index_episode", episode_id=ep.id, user=me, payload=payload)
    audit(db, me, "index.rebuild_requested", "episode", ep.id, job=j.id, **payload)
    db.commit()
    return {"job_id": j.id, "kind": j.kind, "status": j.status, "episode_id": ep.id, "payload": j.payload}


# ---------------------------------------------------------------- similarity

@router.get("/similarity/models")
def similarity_models(_: User = OP):
    have = set(ai.installed_product_models())
    return {"active": ai.ACTIVE_PRODUCT_MODEL, "models": [{"id": k, "dim": m["dim"], "license": m["license"], "installed": k in have, "active": k == ai.ACTIVE_PRODUCT_MODEL,
                                                           "stored_in_database": m["dim"] == 512 and k == ai.ACTIVE_PRODUCT_MODEL, "similarity_floor": similar.floor(k)}
                                                          for k, m in ai.PRODUCT_MODELS.items()]}


@router.post("/similarity/reembed", status_code=202)
def similarity_reembed(me: User = OP, db: Session = Depends(get_db)):
    """After the active model changed: queue "embed_brand" for every brand that still has photos made by another model version, then
    "similar_episode" (which re-embeds the episode's object crops and refreshes its matches) for every stale episode. Jobs run in this order."""
    brands = similar.reembed_stale(db)
    eps = tasks.stale_episodes(db)
    queued = [jobs.enqueue(db, "embed_brand", brand_id=b, user=me) for b in brands] + [jobs.enqueue(db, "similar_episode", episode_id=e, user=me) for e in eps]
    audit(db, me, "similarity.reembed_requested", "system", None, brands=len(brands), episodes=len(eps), model=ai.product_version())
    db.commit()
    return {"model_version": ai.product_version(), "brands": len(brands), "episodes": len(eps), "jobs": [{"id": j.id, "kind": j.kind, "status": j.status} for j in queued]}


@router.post("/similarity", dependencies=[Depends(limiter("labs-similarity", 60, 60))])
def similarity_lab(image: UploadFile | None = File(None), occurrence_id: str | None = Form(None), brand_ids: str = Form(""), type: str = Form(""), umbrella: str = Form(""),
                   label: str = Form(""), color: str = Form(""), model: str = Form(""), k: int = Form(6, ge=1, le=50), min_similarity: float | None = Form(None, ge=-1, le=1),
                   unfiltered: bool = Form(False), include_hidden: bool = Form(False), scene: bool = Form(False), _: User = OP, db: Session = Depends(get_db)):
    """Rank catalogue products for one picture (an uploaded image or a detected object's crop) with any installed model.
    The type rule (strict types first, broader only when none) applies as in the product unless `unfiltered` is set. Scores are cosine
    similarity, never a probability; products under the model's floor are not shown unless `min_similarity` lowers it.
    `scene` ranks like a scan does for a crop of a photo or film frame (scene floor, colour gate, tailored-suit rule)."""
    ai.ensure_on()
    if (image is None) == (occurrence_id is None):
        raise ApiError(422, "Send either an image or an occurrence_id.")
    model = model or ai.ACTIVE_PRODUCT_MODEL
    if model not in ai.PRODUCT_MODELS:
        raise ApiError(422, f"Unknown model '{model}'.")
    if model not in ai.installed_product_models():
        raise ApiError(422, f"Model '{model}' is not installed on this server.")
    t0 = time.perf_counter()
    type_id, lbl, col, src = type or None, label, color or None, {"kind": "upload"}
    if image is not None:
        im = imaging.decode(_read(image, get_settings().max_image_mb))
    else:
        o = db.get(ObjectOccurrence, occurrence_id)
        if o is None or not o.crop_key or not storage().exists(o.crop_key):
            raise ApiError(404, "No such object crop.")
        inst = db.get(ObjectInstance, o.instance_id)
        type_id, lbl, col = type_id or inst.type_id, lbl or inst.label, col or inst.color
        im = imaging.decode(storage().get(o.crop_key), 20)
        src = {"kind": "occurrence", "occurrence_id": o.id, "instance_id": inst.id, "type_id": inst.type_id, "label": inst.label}
    t1 = time.perf_counter()
    vec = ai.embed_products([im], model)[0]
    t2 = time.perf_counter()
    stats: dict = {}
    brands = [b for b in (x.strip() for x in brand_ids.split(",")) if b]
    found, msg = similar.find(db, vec, lbl, type_id, col, k, brand_ids=brands or None, umbrella=umbrella or None, model=model, unfiltered=unfiltered,
                              min_similarity=min_similarity, include_hidden=include_hidden, stats=stats, scene=scene)
    t3 = time.perf_counter()
    return {"query": src | {"type": type_id, "label": lbl, "color": col, "umbrella": umbrella or None}, "model": model, "model_version": stats.get("model", ai.product_version(model)),
            "is_active_model": model == ai.ACTIVE_PRODUCT_MODEL, "similarity_floor": stats.get("floor"), "candidate_count": stats.get("candidates", 0), "message": msg,
            "results": [{"rank": n, "label": "Similar", "similarity": m["similarity"], "tier": m["tier"], "product": S.product(m["product"])} for n, m in enumerate(found, 1)],
            "latency_ms": {"decode": round((t1 - t0) * 1000, 1), "embed": round((t2 - t1) * 1000, 1), "search": round((t3 - t2) * 1000, 1), "total": round((t3 - t0) * 1000, 1)}}
