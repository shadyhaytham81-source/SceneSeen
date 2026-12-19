"""Production workspace: shows, episodes, video, analysis, object instances, identification, publishing, QR."""
from __future__ import annotations

import csv
import io
import secrets
from datetime import datetime
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import Field
from sqlalchemy import desc, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from .. import serializers as S
from ..auth import EDIT, VERIFY, Access, access
from ..db.models import (Brand, Episode, InstanceEvent, Job, ObjectInstance, ObjectOccurrence, Organization, Placement, PlacementEvent, Product,
                         ProductVariant, Publication, QRCode, RightsGrant, Scene, Season, Shot, Show, SimilarMatch, User, utcnow)
from ..db.session import get_db
from ..errors import ApiError
from ..services import imaging, instances, jobs, placements, publishing, uploads
from ..services.common import audit, limiter, page, unique_slug
from ..services.storage import storage
from ..settings import get_settings
from .auth import Strict

router = APIRouter(prefix="/studio", tags=["studio"])


def job_dict(j: Job | None) -> dict | None:
    return j and {"id": j.id, "kind": j.kind, "status": j.status, "stage": j.stage, "progress": round(j.progress, 3), "attempts": j.attempts,
                  "error": j.error, "result": j.result, "cancel_requested": j.cancel_requested, "created_at": j.created_at, "finished_at": j.finished_at,
                  "episode_id": j.episode_id, "brand_id": j.brand_id}


# ---------------------------------------------------------------- shows and episodes

class ShowIn(Strict):
    org_id: str
    title: str = Field(min_length=1, max_length=200)
    title_ar: str | None = Field(None, max_length=200)
    kind: Literal["series", "movie"] = "series"
    synopsis: str = Field("", max_length=4000)
    year: int | None = Field(None, ge=1900, le=2100)
    credit: str | None = Field(None, max_length=500)


class ShowPatch(Strict):
    title: str | None = Field(None, min_length=1, max_length=200)
    title_ar: str | None = Field(None, max_length=200)
    synopsis: str | None = Field(None, max_length=4000)
    year: int | None = Field(None, ge=1900, le=2100)
    credit: str | None = Field(None, max_length=500)


@router.get("/shows")
def list_shows(q: str = Query("", max_length=80), limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), ac: Access = Depends(access),
               db: Session = Depends(get_db)):
    st = select(Show).order_by(Show.title)
    if q:
        st = st.where(or_(Show.title.icontains(q, autoescape=True), Show.title_ar.icontains(q, autoescape=True)))
    if not ac.verifier:
        st = st.where(Show.org_id.in_(ac.org_ids("production")))
    rows, total = page(db, st, limit, offset)
    n = dict(db.execute(select(Season.show_id, func.count(Episode.id)).join(Episode).where(Season.show_id.in_([s.id for s in rows])).group_by(Season.show_id)).all())
    return {"items": [S.show(s) | {"org_id": s.org_id, "episodes": n.get(s.id, 0)} for s in rows], "total": total}


@router.post("/shows", status_code=201)
def create_show(body: ShowIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    o = db.get(Organization, body.org_id)
    if o is None or o.kind != "production" or not ac.member(o.id, *EDIT):
        raise ApiError(404, "No such production.")
    sh = Show(**body.model_dump(), slug=unique_slug(db, Show, body.title))
    db.add(sh)
    db.flush()
    audit(db, ac.user, "show.created", "show", sh.id, o.id)
    db.commit()
    return S.show(sh) | {"org_id": sh.org_id}


@router.get("/shows/{show_id}")
def get_show(show_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    sh = ac.show(show_id)
    out = []
    for se in db.scalars(select(Season).where(Season.show_id == sh.id).order_by(Season.number)):
        out.append({"id": se.id, "number": se.number, "episodes": [S.episode_line(e, se.number) | {"status": e.status, "has_video": bool(e.video_key)}
                                                                    for e in db.scalars(select(Episode).where(Episode.season_id == se.id).order_by(Episode.number))]})
    return S.show(sh) | {"org_id": sh.org_id, "seasons": out, "can_edit": ac.member(sh.org_id, *EDIT)}


@router.patch("/shows/{show_id}")
def edit_show(show_id: str, body: ShowPatch, ac: Access = Depends(access), db: Session = Depends(get_db)):
    sh = ac.show(show_id, *EDIT)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(sh, k, v)
    audit(db, ac.user, "show.edited", "show", sh.id, sh.org_id)
    db.commit()
    return S.show(sh)


@router.put("/shows/{show_id}/poster")
def poster(show_id: str, image: UploadFile = File(...), ac: Access = Depends(access), db: Session = Depends(get_db)):
    sh = ac.show(show_id, *EDIT)
    sh.poster_key, _ = imaging.store_public(imaging.decode(image.file.read(9 * 1024 * 1024)), "poster", 1400)
    db.commit()
    return S.show(sh)


class EpisodeIn(Strict):
    season: int = Field(1, ge=1, le=100)
    number: int = Field(ge=1, le=2000)
    title: str = Field("", max_length=200)
    release_at: datetime | None = None


@router.post("/shows/{show_id}/episodes", status_code=201)
def create_episode(show_id: str, body: EpisodeIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    sh = ac.show(show_id, *EDIT)
    se = db.scalar(select(Season).where(Season.show_id == sh.id, Season.number == body.season))
    if se is None:
        se = Season(show_id=sh.id, number=body.season)
        db.add(se)
        db.flush()
    if db.scalar(select(Episode.id).where(Episode.season_id == se.id, Episode.number == body.number)):
        raise ApiError(409, "That episode already exists.")
    e = Episode(season_id=se.id, number=body.number, title=body.title, release_at=body.release_at)
    db.add(e)
    db.flush()
    audit(db, ac.user, "episode.created", "episode", e.id, sh.org_id)
    db.commit()
    return S.episode_line(e, se.number) | {"status": e.status}


def _lock(db: Session, episode_id: str) -> None:
    """Human edits and the analysis that saves its results take turns."""
    db.scalar(select(Episode.id).where(Episode.id == episode_id).with_for_update())


def _org(db: Session, ep: Episode) -> str:
    return S.season_of(db, ep)[1].org_id


@router.get("/episodes/{episode_id}")
def get_episode(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id)
    se, sh = S.season_of(db, ep)
    pub = db.get(Publication, ep.current_publication_id) if ep.current_publication_id else None
    job = db.scalar(select(Job).where(Job.episode_id == ep.id).order_by(desc(Job.created_at)).limit(1))
    return S.episode_line(ep, se.number) | {
        "status": ep.status, "show": S.show(sh), "org_id": sh.org_id, "release_at": ep.release_at, "has_video": bool(ep.video_key),
        "video_url": S.private(ep.preview_key) if ep.preview_key and storage().exists(ep.preview_key) else None, "analysis_version": ep.analysis_version,
        "rights": [{"scope": g.scope, "grantor": g.grantor, "reference": g.reference, "valid_until": g.valid_until} for g in ep.grants],
        "publication": pub and {"version": pub.version, "created_at": pub.created_at, "live": ep.status == "published"}, "job": job_dict(job),
        "objects": instances.counts(db, ep.id), "can_edit": ac.member(sh.org_id, *EDIT), "can_verify": ac.member(sh.org_id, *VERIFY) or ac.verifier,
        "can_approve": ac.verifier}


class EpisodePatch(Strict):
    title: str | None = Field(None, max_length=200)
    release_at: datetime | None = None


@router.patch("/episodes/{episode_id}")
def edit_episode(episode_id: str, body: EpisodePatch, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *EDIT)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(ep, k, v if v is not None or k != "title" else "")
    db.commit()
    return get_episode(episode_id, ac, db)


class GrantIn(Strict):
    grantor: str = Field(min_length=2, max_length=200)
    reference: str = Field(min_length=3, max_length=2000)
    valid_until: datetime | None = None


@router.put("/episodes/{episode_id}/rights/{scope}")
def set_grant(episode_id: str, scope: Literal["analyse", "retain", "publish", "commercialise"], body: GrantIn, ac: Access = Depends(access),
              db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *EDIT)
    g = db.scalar(select(RightsGrant).where(RightsGrant.episode_id == ep.id, RightsGrant.scope == scope))
    if g is None:
        g = RightsGrant(episode_id=ep.id, scope=scope)
        db.add(g)
    g.grantor, g.reference, g.valid_until, g.created_by = body.grantor, body.reference, body.valid_until, ac.user.id
    audit(db, ac.user, "rights.granted", "episode", ep.id, _org(db, ep), scope=scope, grantor=body.grantor)
    db.commit()
    return {"scope": scope, "grantor": g.grantor, "reference": g.reference, "valid_until": g.valid_until}


@router.delete("/episodes/{episode_id}/rights/{scope}", status_code=204)
def revoke_grant(episode_id: str, scope: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *EDIT)
    g = db.scalar(select(RightsGrant).where(RightsGrant.episode_id == ep.id, RightsGrant.scope == scope))
    if g:
        db.delete(g)
        if scope == "publish" and ep.status == "published":
            ep.status = "unpublished"
        audit(db, ac.user, "rights.revoked", "episode", ep.id, _org(db, ep), scope=scope)
        db.commit()


# ---------------------------------------------------------------- video and analysis

VIDEO_EXT = {".mp4", ".mov", ".mkv", ".webm", ".m4v", ".avi"}


@router.put("/episodes/{episode_id}/video", dependencies=[Depends(limiter("upload", 30, 3600))])
async def upload_video(episode_id: str, request: Request, filename: str = Query(max_length=255), ac: Access = Depends(access), db: Session = Depends(get_db)):
    """Raw request body, streamed to disk (no 4 GB buffer in memory). Hashed, sniffed and probed before it is accepted; an identical
    video already attached to another episode is refused with 409 (the episode is named only when you may see it)."""
    from starlette.concurrency import run_in_threadpool

    ep = ac.episode(episode_id, *EDIT)
    uploads.check_ready(db, ep)
    ext = Path(filename).suffix.lower()
    if ext not in uploads.LEGACY_EXT:
        raise ApiError(415, "Use an MP4, MOV, MKV, WebM, M4V or AVI video.")
    mb = get_settings().max_video_mb
    tmp, size, sha = await uploads.stream_to_disk(request, ext, mb * 1024 * 1024, f"{mb} MB")
    try:
        out = await run_in_threadpool(uploads.accept, db, ep, tmp, ext, size, sha, ac.user, _org(db, ep), lambda org_id: ac.member(org_id) or ac.verifier)
    finally:
        tmp.unlink(missing_ok=True)
    db.commit()
    return out


@router.post("/episodes/{episode_id}/analyse", status_code=202)
def analyse(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *EDIT)
    publishing.need_grant(db, ep, "analyse")
    if not ep.video_key:
        raise ApiError(409, "Upload the episode video first.")
    j = jobs.enqueue(db, "analyse_episode", episode_id=ep.id, user=ac.user)
    if ep.status in ("draft", "review"):
        ep.status = "processing"
    db.commit()
    return job_dict(j)


@router.post("/episodes/{episode_id}/similar", status_code=202)
def refresh_similar(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id)
    publishing.need_grant(db, ep, "analyse")
    j = jobs.enqueue(db, "similar_episode", episode_id=ep.id, user=ac.user)
    db.commit()
    return job_dict(j)


def _job(db: Session, job_id: str, ac: Access) -> Job:
    j = db.get(Job, job_id)
    if j is None:
        raise ApiError(404, "No such job.")
    if j.episode_id:
        ac.episode(j.episode_id)
    elif j.brand_id:
        ac.brand(j.brand_id)
    elif not ac.admin:
        raise ApiError(404, "No such job.")
    return j


@router.get("/uploads")
def recent_uploads(limit: int = Query(20, ge=1, le=50), ac: Access = Depends(access), db: Session = Depends(get_db)):
    """The Production upload page: newest episodes of the caller's productions, each with its latest job and what the analysis found."""
    st = select(Episode, Season.number, Show).join(Season, Episode.season_id == Season.id).join(Show, Season.show_id == Show.id)
    if not ac.admin:
        st = st.where(Show.org_id.in_(ac.org_ids("production")))
    rows = db.execute(st.order_by(desc(Episode.created_at)).limit(limit)).all()
    ids = [e.id for e, _, _ in rows]
    jobs_by: dict[str, Job] = {}
    for j in db.scalars(select(Job).where(Job.episode_id.in_(ids)).order_by(Job.created_at)):
        jobs_by[j.episode_id] = j
    scenes = dict(db.execute(select(Scene.episode_id, func.count()).where(Scene.episode_id.in_(ids)).group_by(Scene.episode_id)).all())
    objs = dict(db.execute(select(ObjectInstance.episode_id, func.count()).where(ObjectInstance.episode_id.in_(ids)).group_by(ObjectInstance.episode_id)).all())
    thumbs: dict[str, str] = {}
    for eid, key in db.execute(select(Shot.episode_id, Shot.thumb_key).where(Shot.episode_id.in_(ids), Shot.thumb_key.is_not(None)).order_by(Shot.episode_id, Shot.index)):
        thumbs.setdefault(eid, key)
    return {"items": [S.episode_line(e, sn) | {
        "show": S.show(sh), "status": e.status, "has_video": bool(e.video_key), "analysis_version": e.analysis_version, "created_at": e.created_at,
        "job": job_dict(jobs_by.get(e.id)), "scenes": scenes.get(e.id, 0), "objects": objs.get(e.id, 0),
        "thumb_url": S.private(thumbs[e.id]) if e.id in thumbs else None, "can_edit": ac.member(sh.org_id, *EDIT)} for e, sn, sh in rows]}


@router.get("/jobs")
def list_jobs(limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0), ac: Access = Depends(access), db: Session = Depends(get_db)):
    st = select(Job).order_by(desc(Job.created_at))
    if not ac.admin:
        eps = select(Episode.id).join(Season).join(Show).where(Show.org_id.in_(ac.org_ids("production")))
        br = select(Brand.id).where(Brand.org_id.in_(ac.org_ids("brand")))
        st = st.where(or_(Job.episode_id.in_(eps), Job.brand_id.in_(br)))
    rows, total = page(db, st, limit, offset)
    return {"items": [job_dict(j) for j in rows], "total": total}


@router.get("/jobs/{job_id}")
def get_job(job_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    return job_dict(_job(db, job_id, ac))


def _job_edit(db: Session, job_id: str, ac: Access) -> Job:
    j = _job(db, job_id, ac)
    if j.episode_id and j.kind == "analyse_episode":
        ac.episode(j.episode_id, *EDIT)
    return j


@router.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    j = jobs.cancel(db, _job_edit(db, job_id, ac))
    audit(db, ac.user, "job.cancelled", "job", j.id, _org(db, db.get(Episode, j.episode_id)) if j.episode_id else None)
    db.commit()
    return job_dict(j)


@router.post("/jobs/{job_id}/retry")
def retry_job(job_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    old = _job_edit(db, job_id, ac)
    j = jobs.retry(db, old)
    if j.kind == "analyse_episode":
        ep = db.get(Episode, j.episode_id)
        ep.status = "processing" if ep.status in ("draft", "review") else ep.status
    db.commit()
    return job_dict(j)


# ---------------------------------------------------------------- timeline

@router.get("/episodes/{episode_id}/timeline")
def timeline(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id)
    scenes = db.scalars(select(Scene).where(Scene.episode_id == ep.id).order_by(Scene.number)).all()
    shots = db.scalars(select(Shot).where(Shot.episode_id == ep.id).order_by(Shot.index)).all()
    counts = db.execute(
        select(Shot.scene_id, func.count(func.distinct(ObjectInstance.id)),
               func.count(func.distinct(ObjectInstance.id)).filter(ObjectInstance.review == "suggested"))
        .join(ObjectOccurrence, ObjectOccurrence.shot_id == Shot.id)
        .join(ObjectInstance, ObjectInstance.id == ObjectOccurrence.instance_id)
        .where(Shot.episode_id == ep.id, ObjectInstance.review != "removed").group_by(Shot.scene_id)
    )
    progress = {sid: (total, remaining) for sid, total, remaining in counts}
    return {"duration": ep.duration,
            "scenes": [{"id": s.id, "number": s.number, "start": s.start, "end": s.end, "title": s.title, "venue_hint": s.venue, "corrected": s.corrected,
                        "objects": progress.get(s.id, (0, 0))[0], "remaining": progress.get(s.id, (0, 0))[1],
                        "thumb_url": S.private(s.thumb_key)} for s in scenes],
            "shots": [{"id": s.id, "index": s.index, "scene_id": s.scene_id, "start": s.start, "end": s.end, "unique_group": s.unique_group,
                       "is_representative": s.is_representative, "thumb_url": S.private(s.thumb_key)} for s in shots]}


class SceneEdit(Strict):
    title: str = Field(max_length=200)


@router.patch("/episodes/{episode_id}/scenes/{scene_id}")
def rename_scene(episode_id: str, scene_id: str, body: SceneEdit, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *VERIFY)
    sc = db.get(Scene, scene_id)
    if sc is None or sc.episode_id != ep.id:
        raise ApiError(404, "No such scene.")
    sc.title = body.title
    audit(db, ac.user, "scene.renamed", "scene", sc.id, _org(db, ep))
    db.commit()
    return {"ok": True}


class Boundaries(Strict):
    boundaries: list[float] = Field(max_length=500)     # inner scene cuts in seconds


@router.put("/episodes/{episode_id}/boundaries")
def set_boundaries(episode_id: str, body: Boundaries, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """Correct scene boundaries. They snap to shot cuts; scenes keep their ids by position, so split scenes renumber."""
    ep = ac.episode(episode_id, *VERIFY)
    _lock(db, ep.id)
    shots = db.scalars(select(Shot).where(Shot.episode_id == ep.id).order_by(Shot.index)).all()
    if not shots:
        raise ApiError(409, "Analyse the episode first.")
    cuts = [s.start for s in shots[1:]]
    if body.boundaries and not cuts:
        raise ApiError(422, "This episode has a single shot.")
    b = sorted({min(cuts, key=lambda c: abs(c - x)) for x in body.boundaries})
    edges = [0.0, *b, ep.duration or shots[-1].end]
    old = db.scalars(select(Scene).where(Scene.episode_id == ep.id).order_by(Scene.number)).all()
    before = [s.start for s in old[1:]]
    # an unchanged start keeps its scene (and its id, title and QR codes)
    by_start = {round(s.start, 2): s for s in old}
    keep = [by_start.pop(round(edges[i], 2), None) for i in range(len(edges) - 1)]
    spare = list(by_start.values())
    for s in spare:
        db.execute(update(Shot).where(Shot.scene_id == s.id).values(scene_id=None))
        db.delete(s)
    db.flush()
    for s in keep:
        if s:
            s.number += 100000
    db.flush()
    for i, s in enumerate(keep):
        if s is None:
            s = keep[i] = Scene(episode_id=ep.id, number=i + 1, start=edges[i], end=edges[i + 1])
            db.add(s)
        s.number, s.start, s.end, s.corrected = i + 1, edges[i], edges[i + 1], True
        first = next((x for x in shots if x.start >= edges[i] - .01), None)
        s.thumb_key = s.thumb_key or (first.thumb_key if first else None)
    db.flush()
    for sh in shots:
        mid = (sh.start + sh.end) / 2
        sh.scene_id = next((s.id for s in keep if s.start <= mid < s.end), keep[-1].id)
    audit(db, ac.user, "scenes.corrected", "episode", ep.id, _org(db, ep), before=before, after=b)
    db.commit()
    return timeline(episode_id, ac, db)


# ---------------------------------------------------------------- object instances

def _placements(db: Session, ids: list[str]) -> tuple[dict, dict]:
    live, pend = {}, {}
    for p in db.scalars(select(Placement).where(Placement.instance_id.in_(ids), Placement.status.in_(("approved", "pending", "disputed"))).options(
            selectinload(Placement.brand), selectinload(Placement.product), selectinload(Placement.variant)).order_by(Placement.created_at)):
        (live if p.status == "approved" else pend)[p.instance_id] = p
    return live, pend


@router.get("/episodes/{episode_id}/objects")
def objects(episode_id: str, scene_id: str | None = None, review: str | None = None, category: str | None = None, identified: bool | None = None,
            limit: int = Query(60, ge=1, le=200), offset: int = Query(0, ge=0), ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id)
    st = select(ObjectInstance).where(ObjectInstance.episode_id == ep.id)
    st = st.where(ObjectInstance.review == review) if review else st.where(ObjectInstance.review != "removed")
    if category:
        st = st.where(ObjectInstance.category == category)
    if scene_id:
        st = st.where(ObjectInstance.id.in_(select(ObjectOccurrence.instance_id).join(Shot, Shot.id == ObjectOccurrence.shot_id).where(Shot.scene_id == scene_id)))
    if identified is not None:
        ex = select(Placement.id).where(Placement.instance_id == ObjectInstance.id, Placement.status.in_(("approved", "pending"))).exists()
        st = st.where(ex if identified else ~ex)
    first = (select(func.min(ObjectOccurrence.start)).join(Shot, Shot.id == ObjectOccurrence.shot_id)
             .where(ObjectOccurrence.instance_id == ObjectInstance.id, Shot.scene_id == scene_id).scalar_subquery())
    order = first if scene_id else desc(ObjectInstance.relevance)
    rows, total = page(db, st.options(selectinload(ObjectInstance.occurrences)).order_by(order, ObjectInstance.id), limit, offset)
    live, pend = _placements(db, [i.id for i in rows])
    items = [S.instance(i, live.get(i.id), pend.get(i.id)) for i in rows]
    if scene_id:
        ids = set(db.scalars(select(Shot.id).where(Shot.episode_id == ep.id, Shot.scene_id == scene_id)))
        for item, row in zip(items, rows):
            local = sorted((o for o in row.occurrences if o.shot_id in ids), key=lambda o: o.start)
            item.update(first_seen=local[0].start, last_seen=local[-1].end, appearances=len(local))
    return {"items": items, "total": total}


@router.get("/episodes/{episode_id}/objects/{instance_id}")
def object_detail(episode_id: str, instance_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ac.episode(episode_id)
    i = instances.get(db, episode_id, instance_id)
    live, pend = _placements(db, [i.id])
    sim = db.scalars(select(SimilarMatch).where(SimilarMatch.instance_id == i.id).order_by(SimilarMatch.rank)
                     .options(selectinload(SimilarMatch.product).selectinload(Product.images), selectinload(SimilarMatch.product).selectinload(Product.brand))).all()
    ev = db.execute(select(InstanceEvent, User.name, User.email).outerjoin(User, User.id == InstanceEvent.actor_id)
                    .where(InstanceEvent.instance_id == i.id).order_by(InstanceEvent.created_at)).all()
    hist = db.execute(select(PlacementEvent, User.name).join(Placement, Placement.id == PlacementEvent.placement_id).outerjoin(User, User.id == PlacementEvent.actor_id)
                      .where(Placement.instance_id == i.id).order_by(PlacementEvent.created_at)).all()
    return S.instance(i, live.get(i.id), pend.get(i.id), True) | {
        "similar": [{"label": "Similar", "similarity": round(m.similarity, 3), "tier": m.tier, "product": S.product(m.product)} for m in sim],
        "events": [{"action": e.action, "detail": e.detail, "by": n or m, "at": e.created_at} for e, n, m in ev],
        "identification_history": [{"action": e.action, "before": e.before, "after": e.after, "note": e.note, "by": n, "at": e.created_at} for e, n in hist]}


class NewObject(Strict):
    shot_id: str
    type_id: str = Field(max_length=40)
    box: list[float] = Field(min_length=4, max_length=4)
    label: str | None = Field(None, max_length=120)


@router.post("/episodes/{episode_id}/objects", status_code=201)
def add_object(episode_id: str, body: NewObject, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *VERIFY)
    _lock(db, ep.id)
    sh = db.get(Shot, body.shot_id)
    if sh is None or sh.episode_id != ep.id:
        raise ApiError(404, "No such shot.")
    i = instances.add(db, ep, sh, body.type_id, body.box, body.label, ac.user)
    jobs.enqueue(db, "similar_episode", episode_id=ep.id, user=ac.user)
    db.commit()
    return object_detail(episode_id, i.id, ac, db)


class ObjectPatch(Strict):
    review: Literal["suggested", "confirmed", "not_commercial", "removed"] | None = None
    label: str | None = Field(None, min_length=1, max_length=120)
    type_id: str | None = Field(None, max_length=40)


@router.patch("/episodes/{episode_id}/objects/{instance_id}")
def edit_object(episode_id: str, instance_id: str, body: ObjectPatch, ac: Access = Depends(access), db: Session = Depends(get_db)):
    from sceneseen.commercial import taxonomy as T
    ac.episode(episode_id, *VERIFY)
    _lock(db, episode_id)
    i = instances.get(db, episode_id, instance_id)
    d = body.model_dump(exclude_none=True)
    if "type_id" in d:
        if d["type_id"] not in T.OBJECTS:
            raise ApiError(422, "Unknown kind of object.")
        i.category = T.OBJECTS[d["type_id"]].category
        d.setdefault("label", T.OBJECTS[d["type_id"]].label)
    if d.get("review") in ("removed", "not_commercial") and instances.live_placement(db, i.id):
        raise ApiError(409, "This object has an identification. Revoke it first.")
    before = {k: getattr(i, k) for k in d}
    if d.get("type_id", i.type_id) != i.type_id:
        placements.instance_changed(db, i.id, ac.user, "The kind of object was changed.")
    for k, v in d.items():
        setattr(i, k, v)
    instances.log_event(db, i, "edited", ac.user, before=before, after=d)
    db.commit()
    return object_detail(episode_id, instance_id, ac, db)


class SplitIn(Strict):
    occurrence_ids: list[str] = Field(min_length=1, max_length=500)


@router.post("/episodes/{episode_id}/objects/{instance_id}/split")
def split_object(episode_id: str, instance_id: str, body: SplitIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ac.episode(episode_id, *VERIFY)
    _lock(db, episode_id)
    i = instances.get(db, episode_id, instance_id)
    new = instances.split(db, i, body.occurrence_ids, ac.user)
    jobs.enqueue(db, "similar_episode", episode_id=episode_id, user=ac.user)
    db.commit()
    db.expire_all()
    return {"original": object_detail(episode_id, instance_id, ac, db), "new": object_detail(episode_id, new.id, ac, db)}


class MergeIn(Strict):
    other_id: str


@router.post("/episodes/{episode_id}/objects/{instance_id}/merge")
def merge_objects(episode_id: str, instance_id: str, body: MergeIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ac.episode(episode_id, *VERIFY)
    _lock(db, episode_id)
    instances.merge(db, instances.get(db, episode_id, instance_id), instances.get(db, episode_id, body.other_id), ac.user)
    jobs.enqueue(db, "similar_episode", episode_id=episode_id, user=ac.user)
    db.commit()
    db.expire_all()
    return object_detail(episode_id, instance_id, ac, db)


@router.get("/object-types")
def object_types(ac: Access = Depends(access)):
    from sceneseen.commercial import taxonomy as T
    return {"items": [{"id": o.id, "label": o.label, "category": o.category, "category_name": T.CATEGORIES[o.category].name} for o in T.OBJECTS.values()]}


# ---------------------------------------------------------------- identification

class PlacementIn(Strict):
    product_id: str | None = None
    variant_id: str | None = None
    brand_id: str | None = None
    brand_text: str | None = Field(None, max_length=160)
    evidence_kind: Literal["stylist", "production", "brand", "manual", "scene_document"]
    evidence: str = Field(min_length=3, max_length=4000)
    notes: str = Field("", max_length=4000)


@router.get("/products")
def product_search(q: str = Query("", max_length=80), type: str | None = None, limit: int = Query(20, ge=1, le=60), ac: Access = Depends(access),
                   db: Session = Depends(get_db)):
    """Catalogue search for identification: every approved brand's products, hidden ones included."""
    if not (ac.verifier or ac.org_ids("production")):
        raise ApiError(403, "Only production teams can do this.")
    st = select(Product).join(Brand).join(Organization).where(Organization.status == "approved").options(
        selectinload(Product.images), selectinload(Product.brand), selectinload(Product.variants))
    if q:
        st = st.where(or_(Product.title.icontains(q, autoescape=True), Brand.name.icontains(q, autoescape=True), Product.sku.icontains(q, autoescape=True)))
    if type:
        st = st.where(Product.product_type == type)
    rows, total = page(db, st.order_by(Product.title), limit, 0)
    return {"items": [S.product(p, True) for p in rows], "total": total}


@router.post("/episodes/{episode_id}/objects/{instance_id}/placements", status_code=201)
def submit_placement(episode_id: str, instance_id: str, body: PlacementIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id)
    if not (ac.member(_org(db, ep), *VERIFY) or ac.verifier):
        raise ApiError(403, "Your role does not allow this.")
    _lock(db, ep.id)
    i = instances.get(db, episode_id, instance_id)
    p = placements.submit(db, i, ac.user, _org(db, ep), **body.model_dump())
    db.commit()
    return S.placement(p)


class Decision(Strict):
    note: str = Field("", max_length=2000)


@router.post("/placements/{placement_id}/{action}")
def decide(placement_id: str, action: Literal["approve", "reject", "revoke", "dispute", "withdraw"], body: Decision, ac: Access = Depends(access),
           db: Session = Depends(get_db)):
    p = db.scalar(select(Placement).where(Placement.id == placement_id).with_for_update())
    if p is None:
        raise ApiError(404, "No such identification.")
    i = db.get(ObjectInstance, p.instance_id)
    ep = db.get(Episode, i.episode_id)
    org = _org(db, ep)
    placements.decide(db, p, action, body.note, ac, org)
    db.commit()
    if not (ac.verifier or ac.member(org)):                 # a brand's dispute: the production's evidence stays private
        return {"id": p.id, "status": p.status}
    return S.placement(p)


# ---------------------------------------------------------------- publishing, QR, exports

@router.get("/episodes/{episode_id}/preview")
def preview(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """What viewers would see if it were published now. Nothing is made public."""
    ep = ac.episode(episode_id)
    scenes = db.scalars(select(Scene).where(Scene.episode_id == ep.id).order_by(Scene.number)).all()
    ids = list(db.scalars(select(ObjectInstance.id).where(ObjectInstance.episode_id == ep.id, ObjectInstance.review.in_(("suggested", "confirmed")))))
    live, pend = _placements(db, ids)
    return {"exact": sum(1 for p in live.values() if p.product_id), "brand_only": sum(1 for p in live.values() if not p.product_id), "waiting_for_approval": len(pend),
            "generic": db.scalar(select(func.count()).select_from(ObjectInstance).where(
                ObjectInstance.episode_id == ep.id, ObjectInstance.review == "confirmed", ObjectInstance.id.not_in(list(live)))),
            "scenes": len(scenes),
            "missing_rights": [s for s in ("analyse", "publish") if not publishing.has_grant(db, ep, s)]}


@router.post("/episodes/{episode_id}/publish")
def publish(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *EDIT)
    pub = publishing.publish(db, ep, ac.user)
    audit(db, ac.user, "episode.published", "episode", ep.id, _org(db, ep), version=pub.version, **pub.snapshot["counts"])
    db.commit()
    return {"version": pub.version, "counts": pub.snapshot["counts"]}


@router.post("/episodes/{episode_id}/unpublish")
def unpublish(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *EDIT)
    if ep.status != "published":
        raise ApiError(409, "The episode is not published.")
    ep.status = "unpublished"
    audit(db, ac.user, "episode.unpublished", "episode", ep.id, _org(db, ep))
    db.commit()
    return {"status": ep.status}


class RollbackIn(Strict):
    version: int = Field(ge=1)


@router.post("/episodes/{episode_id}/rollback")
def rollback(episode_id: str, body: RollbackIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id, *EDIT)
    pub = publishing.rollback(db, ep, body.version)
    audit(db, ac.user, "episode.rolled_back", "episode", ep.id, _org(db, ep), version=pub.version)
    db.commit()
    return {"version": pub.version}


@router.get("/episodes/{episode_id}/publications")
def publications(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id)
    return {"items": [{"version": p.version, "created_at": p.created_at, "counts": p.snapshot["counts"], "current": p.id == ep.current_publication_id}
                      for p in db.scalars(select(Publication).where(Publication.episode_id == ep.id).order_by(desc(Publication.version)))]}


class QRIn(Strict):
    kind: Literal["show", "episode", "scene", "campaign"]
    episode_id: str | None = None
    scene_id: str | None = None
    campaign: str | None = Field(None, max_length=120)


def qr_dict(q: QRCode) -> dict:
    s = get_settings()
    return {"id": q.id, "code": q.code, "kind": q.kind, "campaign": q.campaign, "active": q.active, "show_id": q.show_id, "episode_id": q.episode_id,
            "scene_id": q.scene_id, "url": f"{s.web_url}/q/{q.code}", "app_url": f"{s.app_scheme}://q/{q.code}", "created_at": q.created_at,
            "svg_url": f"/studio/qr/{q.id}/image.svg", "png_url": f"/studio/qr/{q.id}/image.png"}


@router.post("/shows/{show_id}/qr", status_code=201)
def create_qr(show_id: str, body: QRIn, ac: Access = Depends(access), db: Session = Depends(get_db)):
    sh = ac.show(show_id, *EDIT)
    ep = None
    if body.kind in ("episode", "scene") and not body.episode_id:
        raise ApiError(422, "Choose the episode.")
    if body.kind == "scene" and not body.scene_id:
        raise ApiError(422, "Choose the scene.")
    if body.kind == "campaign" and not body.campaign:
        raise ApiError(422, "Name the campaign.")
    if body.episode_id:
        ep = ac.episode(body.episode_id, *EDIT)
        if S.season_of(db, ep)[1].id != sh.id:
            raise ApiError(422, "That episode is not part of this show.")
    if body.scene_id:
        sc = db.get(Scene, body.scene_id)
        if sc is None or ep is None or sc.episode_id != ep.id:
            raise ApiError(422, "That scene is not part of that episode.")
    q = QRCode(code=secrets.token_urlsafe(6).replace("-", "a").replace("_", "b"), kind=body.kind, show_id=sh.id, episode_id=body.episode_id, scene_id=body.scene_id,
               campaign=body.campaign, created_by=ac.user.id)
    db.add(q)
    db.flush()
    audit(db, ac.user, "qr.created", "qr", q.id, sh.org_id, kind=q.kind)
    db.commit()
    return qr_dict(q)


@router.get("/shows/{show_id}/qr")
def list_qr(show_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    from ..db.models import AnalyticsEvent as E
    sh = ac.show(show_id)
    rows = db.scalars(select(QRCode).where(QRCode.show_id == sh.id).order_by(desc(QRCode.created_at))).all()
    n = dict(db.execute(select(E.qr_id, func.count()).where(E.qr_id.in_([q.id for q in rows]), E.kind == "qr_scan").group_by(E.qr_id)).all())
    return {"items": [qr_dict(q) | {"scans": n.get(q.id, 0)} for q in rows]}


def _qr(db: Session, qr_id: str, ac: Access, *roles) -> QRCode:
    q = db.get(QRCode, qr_id)
    if q is None:
        raise ApiError(404, "No such code.")
    ac.show(q.show_id, *roles)
    return q


@router.post("/qr/{qr_id}/revoke")
def revoke_qr(qr_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    q = _qr(db, qr_id, ac, *EDIT)
    q.active, q.revoked_at = False, utcnow()
    audit(db, ac.user, "qr.revoked", "qr", q.id, db.get(Show, q.show_id).org_id)
    db.commit()
    return qr_dict(q)


@router.get("/qr/{qr_id}/image.{ext}")
def qr_image(qr_id: str, ext: Literal["svg", "png"], ac: Access = Depends(access), db: Session = Depends(get_db)):
    import segno
    q = _qr(db, qr_id, ac)
    b = io.BytesIO()
    segno.make(f"{get_settings().web_url}/q/{q.code}", error="m").save(b, kind=ext, scale=12 if ext == "png" else 8, border=4)
    return Response(b.getvalue(), media_type="image/svg+xml" if ext == "svg" else "image/png",
                    headers={"Content-Disposition": f'attachment; filename="sceneseen-{q.code}.{ext}"', "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})


def csv_safe(v) -> str:
    """Spreadsheet formulas in cell text are neutralised."""
    t = "" if v is None else str(v)
    return "'" + t if t[:1] in ("=", "+", "-", "@", "\t", "\r") else t


@router.get("/episodes/{episode_id}/export.{ext}")
def export(episode_id: str, ext: Literal["csv", "json"], ac: Access = Depends(access), db: Session = Depends(get_db)):
    ep = ac.episode(episode_id)
    rows = db.scalars(select(ObjectInstance).where(ObjectInstance.episode_id == ep.id, ObjectInstance.review.in_(("suggested", "confirmed"))).options(
        selectinload(ObjectInstance.occurrences))).all()
    live, _ = _placements(db, [i.id for i in rows])
    data = []
    for i in rows:
        p = live.get(i.id)
        spans = instances.screen_spans(i.occurrences)
        best = max((o.detection_score or 0 for o in i.occurrences), default=0)
        data.append({"object_id": i.id, "label": i.label, "type": i.type_id, "category": i.category, "review": i.review, "origin": i.origin,
                     "first_seen": min((o.start for o in i.occurrences), default=None), "last_seen": max((o.end for o in i.occurrences), default=None),
                     "appearances": len(i.occurrences), "shots": len({o.shot_id for o in i.occurrences}), "screen_time_s": instances.screen_seconds(spans),
                     "on_screen": "; ".join(f"{a:.2f}-{b:.2f}" for a, b in spans), "ai_detection_confidence": round(best, 3) if best else None,
                     "commercial_relevance": round(i.relevance, 3), "status": "Exact" if p and p.product_id else "Brand verified" if p else "Not identified",
                     "brand": (p.brand.name if p.brand else p.brand_text) if p else None, "product": p.product.title if p and p.product else None,
                     "evidence_kind": p.evidence_kind if p else None})
    if ext == "json":
        return {"episode_id": ep.id, "objects": data}
    b = io.StringIO()
    w = csv.DictWriter(b, fieldnames=list(data[0]) if data else ["object_id"])
    w.writeheader()
    w.writerows([{k: csv_safe(v) for k, v in r.items()} for r in data])
    return Response("﻿" + b.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="episode-{ep.id[:8]}.csv"'})


@router.get("/episodes/{episode_id}/evaluation")
def evaluation(episode_id: str, ac: Access = Depends(access), db: Session = Depends(get_db)):
    """Developer mode: how the machine's suggestions compare with what people decided. Review outcomes, not ground truth."""
    ep = ac.episode(episode_id)
    rows = db.execute(select(ObjectInstance.review, ObjectInstance.type_id, func.count()).where(ObjectInstance.episode_id == ep.id, ObjectInstance.origin == "machine")
                      .group_by(ObjectInstance.review, ObjectInstance.type_id)).all()
    by: dict[str, dict] = {}
    for rv, t, n in rows:
        by.setdefault(t, {"confirmed": 0, "not_commercial": 0, "removed": 0, "suggested": 0})[rv] += n
    tot = {k: sum(v[k] for v in by.values()) for k in ("confirmed", "not_commercial", "removed", "suggested")}
    dec = tot["confirmed"] + tot["removed"]
    added = db.scalar(select(func.count()).where(ObjectInstance.episode_id == ep.id, ObjectInstance.origin == "human", ObjectInstance.id.in_(
        select(InstanceEvent.instance_id).where(InstanceEvent.action == "added"))))
    ed = dict(db.execute(select(InstanceEvent.action, func.count()).where(InstanceEvent.episode_id == ep.id).group_by(InstanceEvent.action)).all())
    return {"by_type": by, "totals": tot, "decided": dec, "kept_share": round(tot["confirmed"] / dec, 3) if dec else None, "added_by_people": added, "edits": ed,
            "note": "Kept share counts merged duplicates as removed and only covers objects somebody reviewed."}
