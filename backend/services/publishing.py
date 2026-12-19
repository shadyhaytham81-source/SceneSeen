"""Versioned publishing. A publication is an immutable snapshot; the public API reads only the current one, and
rolling back is moving a pointer. Similar products are looked up live; Exact ones come only from approved placements."""
from __future__ import annotations

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..db.models import (Episode, Organization, ObjectInstance, ObjectOccurrence, Placement, Publication, ReferenceFrame, RightsGrant, Scene, Season,
                         Shot, Show, SimilarMatch, utcnow)
from ..errors import ApiError
from . import imaging
from .storage import storage


def has_grant(db: Session, ep: Episode, scope: str) -> bool:
    g = db.scalar(select(RightsGrant).where(RightsGrant.episode_id == ep.id, RightsGrant.scope == scope))
    return bool(g and (g.valid_until is None or g.valid_until > utcnow()))


def need_grant(db: Session, ep: Episode, scope: str) -> None:
    if not has_grant(db, ep, scope):
        raise ApiError(409, f"This episode has no recorded permission to {scope}. Add it under Rights first.", "rights_missing")


def live_filter():
    """SQL: this Episode is public right now. Every public query uses this one condition."""
    grant = exists().where(RightsGrant.episode_id == Episode.id, RightsGrant.scope == "publish", or_(RightsGrant.valid_until.is_(None), RightsGrant.valid_until > func.now()))
    org = exists().where(Season.id == Episode.season_id, Show.id == Season.show_id, Organization.id == Show.org_id, Organization.status == "approved").correlate(Episode)
    return and_(Episode.status == "published", Episode.current_publication_id.is_not(None), grant.correlate(Episode), org)


def is_live(db: Session, episode_id: str) -> bool:
    return bool(db.scalar(select(Episode.id).where(Episode.id == episode_id, live_filter())))


def published_placement_ids(db: Session, episode_ids) -> set[str]:
    """Placements that the CURRENT public snapshots of these episodes really show (approved but unpublished work stays private)."""
    out: set[str] = set()
    for snap in db.scalars(select(Publication.snapshot).join(Episode, Episode.current_publication_id == Publication.id)
                           .where(Episode.id.in_(list(episode_ids)), live_filter())):
        out |= live_exact(db, snap)
    return out


def published_placement(db: Session, p: Placement) -> bool:
    eid = db.scalar(select(ObjectInstance.episode_id).where(ObjectInstance.id == p.instance_id))
    return p.id in published_placement_ids(db, [eid])


def _thumb(ep: Episode, key: str | None) -> str | None:
    """Copy a private frame to public storage, only when publishing. The path names the episode, so it can be closed again."""
    if not key or not storage().exists(key):
        return None
    return imaging.store_public(imaging.decode(storage().get(key), 20, min_side=1), f"frame/{ep.id}")[0]


def build_snapshot(db: Session, ep: Episode) -> dict:
    scenes = db.scalars(select(Scene).where(Scene.episode_id == ep.id).order_by(Scene.number)).all()
    shots = {s.id: s for s in db.scalars(select(Shot).where(Shot.episode_id == ep.id))}
    inst = db.scalars(select(ObjectInstance).where(ObjectInstance.episode_id == ep.id, ObjectInstance.review.in_(("suggested", "confirmed")))
                      .options(selectinload(ObjectInstance.occurrences))).all()
    live = {p.instance_id: p for p in db.scalars(select(Placement).join(ObjectInstance, ObjectInstance.id == Placement.instance_id).where(
        ObjectInstance.episode_id == ep.id, Placement.status == "approved").options(selectinload(Placement.brand), selectinload(Placement.variant)))}
    mid = {i: (s.start + s.end) / 2 for i, s in shots.items()}
    near: dict[str, tuple] = {}
    for r in db.scalars(select(ReferenceFrame).where(ReferenceFrame.episode_id == ep.id)):      # the index holds many frames per shot: boxes belong to the middle one
        d = abs(r.time - mid.get(r.shot_id, r.time))
        if r.shot_id not in near or d < near[r.shot_id][0]:
            near[r.shot_id] = (d, r.image_key)
    frame_of = {k: v[1] for k, v in near.items()}
    sim: dict[str, list] = {}
    for m in db.scalars(select(SimilarMatch).join(ObjectInstance).where(ObjectInstance.episode_id == ep.id).order_by(SimilarMatch.rank)):
        sim.setdefault(m.instance_id, []).append(m)
    out = []
    for sc in scenes:
        objs = []
        for i in inst:
            occ = [o for o in i.occurrences if shots[o.shot_id].scene_id == sc.id]
            if not occ:
                continue
            p = live.get(i.id)
            # An approved placement is itself a human decision. Other suggestions stay in Studio.
            if p is None and i.review != "confirmed":
                continue
            best = max(occ, key=lambda o: (o.observed, o.detection_score or 0))
            # where to tap: only frames in which the box was really observed, never a repeated set-up's copy
            spots = [{"frame_key": _thumb(ep, frame_of.get(o.shot_id)), "time": o.start, "box": [round(v, 4) for v in o.box]}
                     for o in sorted(occ, key=lambda o: o.start) if o.observed and frame_of.get(o.shot_id)][:6]
            objs.append({
                "instance_id": i.id, "label": i.label, "review": i.review, "type_id": i.type_id, "category": i.category, "relevance": round(i.relevance, 3),
                "spots": [s for s in spots if s["frame_key"]], "first_seen": min(o.start for o in occ), "last_seen": max(o.end for o in occ), "appearances": len(occ),
                "crop_key": _thumb(ep, best.crop_key) or _thumb(ep, shots[best.shot_id].thumb_key),
                "exact": None if p is None else {
                    "placement_id": p.id, "product_id": p.product_id, "variant": p.variant.name if p.variant else None,
                    "brand_id": p.brand_id, "brand": p.brand.name if p.brand else p.brand_text,
                    "verified_by": p.evidence_kind, "verified_at": p.reviewed_at.date().isoformat() if p.reviewed_at else None},
                # alternatives under an Exact item stay labelled Similar; the confirmed product itself is never repeated among them
                "similar": []})            # Similar is never frozen here: serializers.snapshot_public asks the live catalogue (services/livesim.py)
        objs.sort(key=lambda o: (o["exact"] is None, -o["relevance"], o["first_seen"]))
        out.append({"scene_id": sc.id, "number": sc.number, "start": sc.start, "end": sc.end, "title": sc.title,
                    "thumb_key": _thumb(ep, sc.thumb_key), "objects": objs})
    return {"scenes": out, "counts": {"scenes": len(out), "exact": len({i for i, p in live.items() if p.product_id}),
                                      "objects": len({o["instance_id"] for s in out for o in s["objects"]})}}


def _may_go_public(db: Session, ep: Episode) -> None:
    for scope in ("analyse", "publish"):
        need_grant(db, ep, scope)
    if ep.status in ("draft", "processing"):
        raise ApiError(409, "Analyse the episode before publishing it.")
    from ..db.models import Job
    if db.scalar(select(Job.id).where(Job.episode_id == ep.id, Job.kind.in_(("analyse_episode", "index_episode")), Job.status.in_(("queued", "running")))):
        raise ApiError(409, "The episode is still being analysed or indexed. Publish it when that has finished, so viewers can scan it.", "analysis_running")
    if not db.scalar(select(ReferenceFrame.id).where(ReferenceFrame.episode_id == ep.id).limit(1)):
        raise ApiError(409, "This episode has no recognition index yet, so viewers could not scan it. Rebuild the index, then publish.", "index_missing")
    if ep.release_at and ep.release_at > utcnow():
        raise ApiError(409, "This episode has not been released yet. It can be published after its release date.", "not_released")


def publish(db: Session, ep: Episode, user) -> Publication:
    db.refresh(ep, with_for_update=True)
    _may_go_public(db, ep)
    v = (db.scalar(select(func.max(Publication.version)).where(Publication.episode_id == ep.id)) or 0) + 1
    pub = Publication(episode_id=ep.id, version=v, snapshot=build_snapshot(db, ep), published_by=user.id if user else None)
    db.add(pub)
    db.flush()
    ep.current_publication_id, ep.status = pub.id, "published"
    return pub


def rollback(db: Session, ep: Episode, version: int) -> Publication:
    pub = db.scalar(select(Publication).where(Publication.episode_id == ep.id, Publication.version == version))
    if pub is None:
        raise ApiError(404, "No such version.")
    _may_go_public(db, ep)
    ep.current_publication_id, ep.status = pub.id, "published"
    return pub


def current(db: Session, ep: Episode) -> Publication | None:
    """The live snapshot, or None when unpublished or when the right to publish has lapsed."""
    if not is_live(db, ep.id):
        return None
    return db.get(Publication, ep.current_publication_id)


def live_exact(db: Session, snapshot: dict) -> set[str]:
    """Placement ids in a snapshot that are STILL true: approved, and their object still appears inside that scene's time.
    A revoked identity, or an appearance a person split off, disappears at once without republishing."""
    want = {(o["exact"]["placement_id"], s["start"], s["end"]) for s in snapshot["scenes"] for o in s["objects"] if o["exact"]}
    if not want:
        return set()
    rows = db.execute(select(Placement.id, ObjectOccurrence.start).join(ObjectInstance, ObjectInstance.id == Placement.instance_id)
                      .join(ObjectOccurrence, ObjectOccurrence.instance_id == ObjectInstance.id)
                      .where(Placement.id.in_({w[0] for w in want}), Placement.status == "approved", ObjectInstance.review.in_(("suggested", "confirmed")))).all()
    times: dict[str, list[float]] = {}
    for pid, t in rows:
        times.setdefault(pid, []).append(t)
    return {pid for pid, a, b in want if any(a - .05 <= t < b for t in times.get(pid, []))}


def exact_in_scene(db: Session, scene: dict) -> set[str]:
    return live_exact(db, {"scenes": [scene]})
