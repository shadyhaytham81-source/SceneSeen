"""From detections to individual physical objects, and the human edits on them.

Rules: two boxes in one frame are never the same object; two detections join only when they look alike at a threshold
chosen for high precision (suggestions, not facts); a category in common is never a reason to join. Re-analysis keeps
every instance a person has touched."""
from __future__ import annotations

import hashlib
import os

import numpy as np
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from ..db.models import Episode, InstanceEvent, ObjectInstance, ObjectOccurrence, Placement, Shot, SimilarMatch
from ..errors import ApiError

# Which crop vectors decide that two detections are one object, and the cosine they must reach.
#   product  the stored product vectors. 0.82 was set for OpenCLIP and kept when they moved to FashionCLIP. A product model puts
#            look-alikes together, which is the wrong question here: it joined the earrings of two people.
#   dinov2   ai.embed_frames. Joined as many right pairs and no wrong one on three authorised films, but those pairs were labelled
#            by an AI. It becomes the default only after a blind human review (docs/AI_BENCHMARK.md).
IDENTITY = {"product": 0.82, "dinov2": 0.65}
ACTIVE_IDENTITY = os.environ.get("SCENESEEN_OBJECT_IDENTITY", "product")
JOIN_SIMILARITY = IDENTITY[ACTIVE_IDENTITY]


def machine_key(video_id: str, shot: int, type_id: str, box) -> str:
    return hashlib.sha1(f"{video_id}|{shot}|{type_id}|{[round(v, 3) for v in box]}".encode()).hexdigest()


def group(dets: list[dict], vecs: np.ndarray) -> list[list[int]]:
    """Complete linkage inside one type, with cannot-link for detections of the same shot."""
    from sklearn.cluster import AgglomerativeClustering

    out = []
    for t in sorted({d["type_id"] for d in dets}):
        ix = [i for i, d in enumerate(dets) if d["type_id"] == t]
        if len(ix) == 1:
            out.append(ix)
            continue
        D = 1 - np.clip(vecs[ix] @ vecs[ix].T, -1, 1)
        for a in range(len(ix)):
            for b in range(len(ix)):
                if a != b and dets[ix[a]]["shot"] == dets[ix[b]]["shot"]:
                    D[a, b] = 10.0
        np.fill_diagonal(D, 0)
        lab = AgglomerativeClustering(None, metric="precomputed", linkage="complete", distance_threshold=1 - JOIN_SIMILARITY).fit_predict(D)
        out += [[ix[k] for k in np.where(lab == c)[0]] for c in sorted(set(lab))]
    return out


def touched(db: Session, episode_id: str) -> set[str]:
    """Instances a person has worked on: never deleted or re-grouped automatically."""
    q = select(InstanceEvent.instance_id).where(InstanceEvent.episode_id == episode_id)
    p = select(Placement.instance_id).join(ObjectInstance).where(ObjectInstance.episode_id == episode_id)
    r = select(ObjectInstance.id).where(ObjectInstance.episode_id == episode_id,
                                        (ObjectInstance.review != "suggested") | (ObjectInstance.origin == "human"))
    return set(db.scalars(q)) | set(db.scalars(p)) | set(db.scalars(r))


def reconcile(db: Session, ep: Episode, dets: list[dict], vecs: np.ndarray, shots: dict[int, Shot], looks: np.ndarray) -> dict:
    """dets: {key, shot, type_id, label, category, color, relevance, score, box, crop_key, repeats:[shot idx]}. Per detection, `vecs` is
    the stored product vector and `looks` the identity vector that decides which detections are one object."""
    keep = touched(db, ep.id)
    old = {o.machine_key: o for o in db.scalars(select(ObjectOccurrence).where(ObjectOccurrence.episode_id == ep.id, ObjectOccurrence.machine_key.is_not(None)))}
    # occurrences are keyed "<detection key>:<shot index>"; a key owned by a touched instance is left where the person put it
    held = {k.split(":")[0] for k, o in old.items() if o.instance_id in keep}
    db.execute(delete(ObjectInstance).where(ObjectInstance.episode_id == ep.id, ObjectInstance.id.not_in(keep or {"00000000-0000-0000-0000-000000000000"})))
    db.flush()
    new = [i for i, d in enumerate(dets) if d["key"] not in held]
    made = 0
    for g in group([dets[i] for i in new], looks[new]) if new else []:
        ds = [dets[new[i]] for i in g]
        best = max(ds, key=lambda d: d["score"])
        inst = ObjectInstance(episode_id=ep.id, type_id=best["type_id"], label=best["label"], category=best["category"], color=best["color"],
                              relevance=max(d["relevance"] for d in ds))
        db.add(inst)
        db.flush()
        made += 1
        used = set()
        for i, d in zip(g, ds):
            for sh in [d["shot"], *d["repeats"]]:
                if sh in used or sh not in shots:
                    continue
                used.add(sh)
                obs = sh == d["shot"]
                db.add(ObjectOccurrence(episode_id=ep.id, instance_id=inst.id, shot_id=shots[sh].id, start=shots[sh].start, end=shots[sh].end,
                                        box=d["box"], detection_score=d["score"], crop_key=d["crop_key"] if obs else None, observed=obs,
                                        embedding=vecs[new[i]].tolist() if obs else None, machine_key=f"{d['key']}:{sh}"))
    db.flush()
    return {"instances_created": made, "instances_kept": len(keep), "detections": len(dets)}


# ---------------------------------------------------------------- human edits

def log_event(db: Session, inst: ObjectInstance, action: str, actor, **detail) -> None:
    db.add(InstanceEvent(episode_id=inst.episode_id, instance_id=inst.id, action=action, detail=detail, actor_id=actor.id))


def get(db: Session, episode_id: str, instance_id: str) -> ObjectInstance:
    i = db.scalar(select(ObjectInstance).where(ObjectInstance.id == instance_id, ObjectInstance.episode_id == episode_id)
                  .options(selectinload(ObjectInstance.occurrences)))
    if i is None:
        raise ApiError(404, "No such object.")
    return i


def live_placement(db: Session, instance_id: str) -> Placement | None:
    return db.scalar(select(Placement).where(Placement.instance_id == instance_id, Placement.status.in_(("approved", "pending", "disputed"))))


def split(db: Session, inst: ObjectInstance, occurrence_ids: list[str], actor) -> ObjectInstance:
    """Move some appearances to a new object. The verified identity stays with the ORIGINAL; the new object has none."""
    occ = [o for o in inst.occurrences if o.id in set(occurrence_ids)]
    if not occ or len(occ) != len(set(occurrence_ids)):
        raise ApiError(422, "Choose appearances of this object.")
    if len(occ) == len(inst.occurrences):
        raise ApiError(422, "At least one appearance must stay.")
    new = ObjectInstance(episode_id=inst.episode_id, type_id=inst.type_id, label=inst.label, category=inst.category, color=inst.color,
                         relevance=inst.relevance, origin="human", review="confirmed")
    db.add(new)
    db.flush()
    for o in occ:
        o.instance_id = new.id
    log_event(db, inst, "split", actor, new_instance=new.id, occurrences=occurrence_ids)
    log_event(db, new, "created_by_split", actor, source=inst.id)
    db.execute(delete(SimilarMatch).where(SimilarMatch.instance_id == inst.id))
    return new


def merge(db: Session, target: ObjectInstance, other: ObjectInstance, actor) -> None:
    if target.id == other.id or target.episode_id != other.episode_id:
        raise ApiError(422, "Choose two different objects of one episode.")
    if target.type_id != other.type_id:
        raise ApiError(422, "Objects of different kinds cannot be merged. Change the kind first.")
    if live_placement(db, other.id):
        raise ApiError(409, "The object being merged has its own identification. Revoke it first, or merge the other way round.")
    both = {o.shot_id for o in target.occurrences if o.observed} & {o.shot_id for o in other.occurrences if o.observed}
    if both:
        raise ApiError(409, "Both objects were seen in the same frame, so they cannot be one object.", "same_frame")
    from . import placements
    placements.instance_changed(db, target.id, actor, "Another object was merged into this one; its appearances were never verified.")
    have = {o.shot_id for o in target.occurrences}
    moved = []
    for o in list(other.occurrences):
        if o.shot_id in have and not o.observed:
            db.delete(o)
        else:
            o.instance_id = target.id
            moved.append(o.id)
    db.flush()
    db.refresh(other, ["occurrences"])
    other.review = "removed"
    target.review = "confirmed" if target.review == "suggested" else target.review
    target.relevance = max(target.relevance, other.relevance)
    log_event(db, target, "merge", actor, merged=other.id, occurrences=moved)
    log_event(db, other, "merged_into", actor, target=target.id)
    db.execute(delete(SimilarMatch).where(SimilarMatch.instance_id == target.id))


def add(db: Session, ep: Episode, shot: Shot, type_id: str, box: list[float], label: str | None, actor) -> ObjectInstance:
    from sceneseen.commercial import taxonomy as T

    if type_id not in T.OBJECTS:
        raise ApiError(422, "Unknown kind of object.")
    x1, y1, x2, y2 = box
    if not (0 <= x1 < x2 <= 1 and 0 <= y1 < y2 <= 1) or (x2 - x1) < .005 or (y2 - y1) < .005:
        raise ApiError(422, "The box must lie inside the frame.")
    o = T.OBJECTS[type_id]
    inst = ObjectInstance(episode_id=ep.id, type_id=type_id, label=label or o.label, category=o.category, relevance=o.base_relevance,
                          origin="human", review="confirmed")
    db.add(inst)
    db.flush()
    db.add(ObjectOccurrence(episode_id=ep.id, instance_id=inst.id, shot_id=shot.id, start=shot.start, end=shot.end, box=box, observed=True))
    log_event(db, inst, "added", actor, shot=shot.index, box=box)
    return inst


def counts(db: Session, episode_id: str) -> dict:
    return dict(db.execute(select(ObjectInstance.review, func.count()).where(ObjectInstance.episode_id == episode_id).group_by(ObjectInstance.review)).all())


def screen_spans(occurrences) -> list[list[float]]:
    """Where an object is on screen: its appearances (each spans its shot), merged where they overlap or touch. Gaps never count,
    and a shot repeated in several appearances counts once. Shared by Studio, the brand workspace and the exports."""
    out: list[list[float]] = []
    for o in sorted(occurrences, key=lambda o: o.start):
        if o.end <= o.start:
            continue
        if out and o.start <= out[-1][1] + 1e-6:
            out[-1][1] = max(out[-1][1], o.end)
        else:
            out.append([o.start, o.end])
    return [[round(a, 2), round(b, 2)] for a, b in out]


def screen_seconds(spans: list[list[float]]) -> float:
    return round(sum(b - a for a, b in spans), 2)
