"""The job handlers. They reuse the existing sceneseen pipeline and its cache; nothing is recomputed that is cached."""
from __future__ import annotations

import hashlib
import io
import logging
import time
from pathlib import Path

import numpy as np
from PIL import Image
from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from ..db.models import Episode, Job, ObjectInstance, ObjectOccurrence, ReferenceFrame, Scene, Shot, SimilarMatch
from ..db.session import session_scope
from ..errors import ApiError
from . import ai, catalogue, imaging, instances, publishing, similar
from . import recognition as recog
from .storage import storage

log = logging.getLogger("sceneseen.tasks")
WEIGHTS = {"reading": (0, .02), "shots": (.02, .30), "scenes": (.30, .45), "frames": (.45, .52), "detect": (.52, .80)}


def analyse_episode(job: Job, ctx) -> dict:
    from sceneseen.commercial import analysis as commercial
    from sceneseen.commercial import taxonomy as T
    from sceneseen.commercial.frames import frame_name
    from sceneseen.commercial.relevance import commercial_relevance, hidden_reason
    from sceneseen.config import config_hash, load_config
    from sceneseen.media import probe
    from sceneseen.pipeline import analyze, load_stage_outputs, unique_shots_for

    started = tick = time.perf_counter()
    stage_seconds: dict[str, float] = {}

    def record_stage(name: str) -> None:
        nonlocal tick
        now = time.perf_counter()
        stage_seconds[name] = round(now - tick, 3)
        tick = now

    ai.ensure_on()
    cfg = load_config()
    with session_scope() as db:
        ep = db.get(Episode, job.episode_id)
        publishing.need_grant(db, ep, "analyse")
        if not ep.video_key:
            raise ApiError(409, "Upload the episode video first.")
        video = storage().local(ep.video_key)
        corrected = bool(db.scalar(select(Scene.id).where(Scene.episode_id == ep.id, Scene.corrected.is_(True)).limit(1)))
        cuts_then = _cuts(db, ep.id) if corrected else None
        kept_scenes = [dict(start_seconds=s.start, end_seconds=s.end) for s in db.scalars(
            select(Scene).where(Scene.episode_id == ep.id).order_by(Scene.number))] if corrected else None

    record_stage("setup")

    def prog(stage, frac):
        a, b = WEIGHTS.get(stage, (.8, .8))
        ctx.progress(stage, a + (b - a) * frac)

    result = analyze(video, cfg, prog)
    info = probe(video)
    stage = load_stage_outputs(cfg, info, prog)
    shots = stage["shots"]
    scenes = result["scenes"]
    if corrected:
        from sceneseen import grouping
        scenes = grouping.boundaries_to_scenes([s["end_seconds"] for s in kept_scenes[:-1]], result["duration"], shots)
    unique = unique_shots_for(cfg, info, stage, scenes)
    record_stage("segmentation")
    rec = commercial.analyze(stage["cache"].dir, info, shots, scenes, unique, cfg.commercial, clip=stage["features"]["clip"],
                             clip_model=(cfg.features.model, cfg.features.pretrained), cache_root=cfg.paths.cache_dir, progress=prog,
                             include_detections=True)
    if rec["status"] == "unavailable":
        raise RuntimeError(rec["reason"] or "object detection is not available")
    record_stage("commercial")
    frames_dir = stage["cache"].dir / "commercial" / f"frames_{cfg.commercial.frame_long_side}"
    reps = {}
    for sc in unique["scenes"]:
        for g in sc["unique"]:
            reps[g["representative_shot_id"]] = [o["shot_id"] for o in g["occurrences"] if o["shot_id"] != g["representative_shot_id"]]
    group_of = {s: g["unique_shot_id"] for sc in unique["scenes"] for g in sc["unique"] for s in g["shot_ids"]}

    # files first (content-addressed, harmless to repeat), database last in one transaction
    ctx.progress("preparing images", .82, force=True)
    thumbs = {}
    for s in shots:
        f = Path(stage["thumbs_dir"]) / f"shot_{s.index:04d}.jpg"
        if f.exists():
            thumbs[s.index] = _private(f.read_bytes())
    frames = {}
    for sid in reps:
        f = frames_dir / frame_name(sid, cfg.commercial.frame_positions[0])
        if f.exists():
            frames[sid] = (_private(f.read_bytes()), f)
    dets, crops = [], []
    for sid, ds in rec["detections"].items():
        if sid not in frames:
            continue
        im = Image.open(frames[sid][1]).convert("RGB")
        for d in ds:
            obj = T.OBJECTS[d.type_id]
            rel, _ = commercial_relevance(obj, d.box, 1 + len(reps[sid]))
            if hidden_reason(obj, d.score, d.box, rel, cfg.commercial):
                continue
            c = ai.crop(im, d.box)
            color = None
            if cfg.commercial.describe_colors and obj.describe_color:
                from sceneseen.commercial.attributes import dominant_color_share
                name, share = dominant_color_share(np.asarray(im), d.box)
                color = name if share >= .55 else None
            b = io.BytesIO()
            c.save(b, "JPEG", quality=88)
            dets.append(dict(key=instances.machine_key(info.video_id, sid, d.type_id, d.box), shot=sid, type_id=d.type_id, category=obj.category,
                             label=f"{color.capitalize()} {obj.label.lower()}" if color else obj.label, color=color, relevance=round(rel, 4),
                             score=float(d.score), box=[float(v) for v in d.box], crop_key=_private(b.getvalue(), "crop"), repeats=reps[sid]))
            crops.append(c)
    record_stage("prepare_images")
    vecs = []
    for i in range(0, len(crops), 64):
        ctx.progress("describing objects", .84 + .06 * i / max(1, len(crops)))
        vecs.append(ai.embed_products(crops[i:i + 64]))
    vecs = np.concatenate(vecs) if vecs else np.zeros((0, 512), np.float32)
    looks = ai.embed_frames(crops) if instances.ACTIVE_IDENTITY == "dinov2" else vecs      # which detections are the same object
    record_stage("object_embeddings")
    preview = _preview(video, info, stage["cache"].dir)
    record_stage("video_preview")
    ctx.progress("saving", .97, force=True)

    with session_scope() as db:
        ep = db.scalar(select(Episode).where(Episode.id == job.episode_id).with_for_update())
        if _cuts(db, ep.id) != (cuts_then or []):
            raise RuntimeError("the scene boundaries were corrected during the analysis; trying again with them")    # retried, everything is cached
        ctxs = {s["scene_id"]: s.get("context") or {} for s in rec["scenes"]}
        rows = {s.number: s for s in db.scalars(select(Scene).where(Scene.episode_id == ep.id))}
        smap = {}
        for n, sc in enumerate(scenes, 1):                      # scenes keep their ids by number: QR codes stay valid
            row = rows.pop(n, None)
            if row is None:
                row = Scene(episode_id=ep.id, number=n, start=0, end=0)
                db.add(row)
            row.start, row.end = sc["start_seconds"], sc["end_seconds"]
            v = (ctxs.get(sc["scene_id"]) or {}).get("venue")
            row.venue = v["name"] if isinstance(v, dict) and v.get("name") else None
            mid = (sc["shot_start"] + sc["shot_end"]) // 2 if sc.get("shot_start") is not None else None
            row.thumb_key = thumbs.get(mid)
            smap[n] = row
        for row in rows.values():
            db.delete(row)
        db.flush()
        srows = {s.index: s for s in db.scalars(select(Shot).where(Shot.episode_id == ep.id))}
        for s in shots:
            r = srows.pop(s.index, None)
            if r is None:
                r = Shot(episode_id=ep.id, index=s.index, start=0, end=0)
                db.add(r)
            mid = (s.start + s.end) / 2
            r.start, r.end, r.thumb_key = s.start, s.end, thumbs.get(s.index)
            r.scene_id = next((sc.id for sc in smap.values() if sc.start <= mid < sc.end), None)
            r.unique_group, r.is_representative = group_of.get(s.index), s.index in reps
        for r in srows.values():
            db.delete(r)
        db.flush()
        by_index = {s.index: s for s in db.scalars(select(Shot).where(Shot.episode_id == ep.id))}
        db.execute(delete(ReferenceFrame).where(ReferenceFrame.episode_id == ep.id))      # rebuilt below, from the new shots
        summary = instances.reconcile(db, ep, dets, vecs, by_index, looks)
        ep.duration, ep.video_id, ep.preview_key = result["duration"], info.video_id, preview
        ep.analysis_version = config_hash(cfg.commercial) + ":" + ai.product_version()[:40]
    record_stage("persist_analysis")
    try:
        idx = index_frames(job.episode_id, ctx, span=(.965, .98))
    except Exception as e:                  # the analysis itself is saved; an operator can rebuild the index (job "index_episode")
        from .jobs import Cancelled
        if isinstance(e, Cancelled):
            raise
        log.exception("indexing %s failed", job.episode_id)
        idx = {"frames": 0, "error": str(e)[:300]}
    record_stage("recognition_index")
    n = match_episode(job.episode_id, ctx)
    record_stage("match_catalogue")
    # only now is the episode ready: reviewing and publishing before the recognition index exists would publish something no scan can find
    with session_scope() as db:
        ep = db.get(Episode, job.episode_id)
        if ep.status == "processing":
            ep.status = "review"
    record_stage("mark_ready")
    log.info("analysis job %s took %.3fs; stages=%s segmentation=%s commercial=%s frames=%s",
             job.id, time.perf_counter() - started, stage_seconds, result["debug"]["timings"],
             rec["timings"], rec["summary"]["frames_analysed"])
    return {**summary, "scenes": len(scenes), "shots": len(shots), "reference_frames": idx["frames"], "index": idx, "similar": n}


def _cuts(db, episode_id: str) -> list[float]:
    """Scene starts a person has set; empty while the machine's own scenes are untouched."""
    rows = db.scalars(select(Scene).where(Scene.episode_id == episode_id).order_by(Scene.number)).all()
    return [round(s.start, 2) for s in rows] if any(s.corrected for s in rows) else []


def _private(data: bytes, folder: str = "frame") -> str:
    h = hashlib.sha256(data).hexdigest()
    key = f"private/{folder}/{h[:2]}/{h[:40]}.jpg"
    if not storage().exists(key):
        storage().put(key, data)
    return key


def _preview(video: Path, info, cache_dir: Path) -> str:
    """A browser-playable copy for the Studio player; the original is used as is when browsers can play it."""
    import subprocess
    from sceneseen.media import ffmpeg_exe

    key = f"private/preview/{info.video_id}.mp4"
    if storage().exists(key):
        return key
    tmp = cache_dir / "platform_preview.mp4"
    subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-i", str(video), "-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-preset", "veryfast",
                    "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", str(tmp)], check=True, timeout=7200)
    return storage().put_file(key, tmp, move=True)


def match_episode(episode_id: str, ctx=None, only: list[str] | None = None) -> int:
    """Refresh similar products for an episode's objects. Commits per object; safe to repeat."""
    with session_scope() as db:
        q = select(ObjectInstance.id).where(ObjectInstance.episode_id == episode_id, ObjectInstance.review.in_(("suggested", "confirmed")))
        ids = [i for i in db.scalars(q) if only is None or i in only]
    total = 0
    for n, iid in enumerate(ids):
        if ctx:
            ctx.progress("finding similar products", .98 + .02 * n / len(ids))
        with session_scope() as db:
            inst = db.scalar(select(ObjectInstance).where(ObjectInstance.id == iid).options(selectinload(ObjectInstance.occurrences)))
            vs = [np.asarray(o.embedding) for o in inst.occurrences if o.embedding is not None]
            db.execute(delete(SimilarMatch).where(SimilarMatch.instance_id == iid))
            if not vs:
                continue
            v = np.mean(vs, 0)
            found, _ = similar.find(db, v / np.linalg.norm(v), inst.label, inst.type_id, inst.color, scene=True)      # the rules viewers get (similar.live)
            for r, m in enumerate(found, 1):
                db.add(SimilarMatch(instance_id=iid, product_id=m["product"].id, rank=r, similarity=m["similarity"], tier=m["tier"], model=ai.product_version()))
            total += len(found)
    return total


def embed_human_boxes(episode_id: str) -> None:
    """Crops and vectors for boxes a person drew (on the frame in the middle of the shot, which the index always holds)."""
    with session_scope() as db:
        rows = db.execute(select(ObjectOccurrence, ReferenceFrame.image_key, ReferenceFrame.time, Shot.thumb_key, Shot.start, Shot.end)
                          .join(Shot, Shot.id == ObjectOccurrence.shot_id).outerjoin(ReferenceFrame, ReferenceFrame.shot_id == Shot.id).where(
            ObjectOccurrence.episode_id == episode_id, ObjectOccurrence.observed.is_(True), ObjectOccurrence.embedding.is_(None))).all()
        best: dict[str, tuple] = {}
        for o, key, t, thumb, a, b in rows:
            d = abs(t - (a + b) / 2) if key else 1e9
            if o.id not in best or d < best[o.id][0]:
                best[o.id] = (d, o, key, thumb)
        for _, o, key, thumb in best.values():
            k = key or thumb
            if not k or not storage().exists(k):
                continue
            c = ai.crop(Image.open(storage().local(k)).convert("RGB"), o.box)
            b = io.BytesIO()
            c.save(b, "JPEG", quality=88)
            o.crop_key, o.embedding = _private(b.getvalue(), "crop"), ai.embed_products([c])[0].tolist()


def crops_current(ep: Episode) -> bool:
    """Were this episode's object vectors made by the model that is active now? (analysis_version ends with its version.)"""
    made_by = (ep.analysis_version or "").partition(":")[2]
    # only a recorded model id ("openclip/<name>/...") can be known to differ; an analysis that names none is not called stale
    return "/" not in made_by or made_by == ai.product_version()[:40]


def reembed_crops(episode_id: str, ctx=None) -> int:
    """Embed every stored object crop of an episode again with the active product model, then stamp the episode. Resumable: a batch is
    committed before the next, and the stamp comes last."""
    with session_scope() as db:
        ids = [i for i, k in db.execute(select(ObjectOccurrence.id, ObjectOccurrence.crop_key).where(
            ObjectOccurrence.episode_id == episode_id, ObjectOccurrence.crop_key.is_not(None)))]
    n = 0
    for i in range(0, len(ids), 32):
        if ctx:
            ctx.progress("describing objects again", .02 + .5 * i / len(ids))
        with session_scope() as db:
            rows = [o for o in db.scalars(select(ObjectOccurrence).where(ObjectOccurrence.id.in_(ids[i:i + 32]))) if o.crop_key and storage().exists(o.crop_key)]
            for o, v in zip(rows, ai.embed_products([Image.open(storage().local(o.crop_key)).convert("RGB") for o in rows])):
                o.embedding = v.tolist()
                n += 1
    with session_scope() as db:
        ep = db.get(Episode, episode_id)
        ep.analysis_version = (ep.analysis_version or "").split(":")[0] + ":" + ai.product_version()[:40]
        from . import publication
        publication.bump(db)          # cached Similar answers were computed from the old vectors (or refused them): recompute
    return n


def stale_episodes(db) -> list[str]:
    """Episodes whose object vectors were made by another product model."""
    return [e.id for e in db.scalars(select(Episode).where(Episode.analysis_version.is_not(None))) if not crops_current(e)]


def similar_episode(job: Job, ctx) -> dict:
    with session_scope() as db:
        ep = db.get(Episode, job.episode_id)
        publishing.need_grant(db, ep, "analyse")
        stale = not crops_current(ep) and ep.analysis_version is not None
    redone = reembed_crops(job.episode_id, ctx) if stale else 0
    embed_human_boxes(job.episode_id)
    n = match_episode(job.episode_id, ctx)
    with session_scope() as db:
        from . import publication
        publication.bump(db)          # new or redone object vectors: cached live Similar answers are out of date
    return {"similar": n, "reembedded_crops": redone, "product_model": ai.product_version()}


def index_frames(episode_id: str, ctx=None, every: float | None = None, hamming: int | None = None, span: tuple[float, float] = (.02, .97)) -> dict:
    """(Re)build the recognition index of one episode: frames inside every shot (see recognition.sample_times), near-duplicates dropped,
    DINOv2 vectors and ORB keypoints computed and cached. Files first (content-addressed), database last in one transaction,
    so a failure leaves the previous index untouched."""
    ai.ensure_on()
    every = recog.EVERY_SECONDS if every is None else every
    hamming = recog.DEDUP_HAMMING if hamming is None else hamming
    t0 = time.perf_counter()
    with session_scope() as db:
        ep = db.get(Episode, episode_id)
        if ep is None or not ep.video_key:
            raise ApiError(409, "Upload the episode video first.")
        video = storage().local(ep.video_key)
        shots = [(s.id, s.start, s.end) for s in db.scalars(select(Shot).where(Shot.episode_id == episode_id).order_by(Shot.index))]
    if not shots:
        raise ApiError(409, "Analyse the episode first: it has no shots yet.")
    plan = recog.sample_times([(a, b) for _, a, b in shots], every)
    if ctx:
        ctx.log(f"indexing {len(shots)} shots: a frame every {every:g} s plus both edges ({len(plan)} sampled), near-duplicates within {hamming} bits dropped")
    dd, rows, dropped, nbytes = recog.Deduper(hamming), [], 0, 0
    version = recog.index_version(every)
    for i in range(0, len(plan), 48):
        if ctx:
            ctx.progress("indexing scenes", span[0] + (span[1] - span[0]) * i / len(plan))
        chunk = plan[i:i + 48]
        keep = []
        for (si, t), im in zip(chunk, recog.grab_frames(video, [t for _, t in chunk])):
            if im is None:
                continue
            ph = imaging.phash64(im)
            if dd.keep(si, ph, force=abs(t - recog.mid(shots[si][1], shots[si][2])) < 1e-3):       # the detection frame is never dropped
                keep.append((si, t, ph, im))
            else:
                dropped += 1
        if not keep:
            continue
        stored = []
        for si, t, ph, im in keep:
            data = imaging.jpeg(im, recog.FRAME_LONG_SIDE, 82)
            key = _private(data)
            pic = Image.open(io.BytesIO(data)).convert("RGB")
            recog.save_orb(key, recog._orb(pic))
            stored.append((si, t, ph, key, pic))
            nbytes += len(data)
        for (si, t, ph, key, _), v in zip(stored, ai.embed_frames([x[4] for x in stored])):
            rows.append((shots[si][0], t, key, ph, v))
    if not rows:
        raise RuntimeError("no frame could be read from the video")
    if ctx:
        ctx.progress("saving index", span[1], force=True)
    with session_scope() as db:
        ep = db.scalar(select(Episode).where(Episode.id == episode_id).with_for_update())
        db.execute(delete(ReferenceFrame).where(ReferenceFrame.episode_id == ep.id))
        for sid, t, key, ph, v in rows:
            db.add(ReferenceFrame(episode_id=ep.id, shot_id=sid, time=t, image_key=key, phash=ph, embedding=v.tolist(), embedding_model=version))
    dur = max(b for _, _, b in shots)
    if ctx:
        ctx.log(f"indexed {len(rows)} frames ({dropped} duplicates dropped, {nbytes / 1e6:.1f} MB) as {version}")
    return {"frames": len(rows), "sampled": len(plan), "duplicates_dropped": dropped, "every_seconds": every, "dedup_hamming": hamming, "version": version,
            "seconds_per_frame": round(dur / len(rows), 2), "megabytes": round(nbytes / 1e6, 1), "elapsed_s": round(time.perf_counter() - t0, 1)}


def index_episode(job: Job, ctx) -> dict:
    """Job "index_episode": rebuild the recognition index of one episode on its own (a new sampling scheme, a new model, a repair)."""
    with session_scope() as db:
        publishing.need_grant(db, db.get(Episode, job.episode_id), "analyse")
    p = job.payload or {}
    return index_frames(job.episode_id, ctx, every=p.get("every_seconds"), hamming=p.get("dedup_hamming"))


def embed_brand(job: Job, ctx) -> dict:
    ai.ensure_on()
    with session_scope() as db:
        return catalogue.embed_brand(db, job.brand_id, lambda f: ctx.progress("preparing products", f))


HANDLERS = {"analyse_episode": analyse_episode, "similar_episode": similar_episode, "embed_brand": embed_brand,
            "index_episode": index_episode, "ingest_source": lambda job, ctx: __import__("backend.services.ingest", fromlist=["ingest_source"]).ingest_source(job, ctx)}
