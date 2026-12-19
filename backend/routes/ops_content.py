"""Operator content: shows (series | movie | standalone), seasons, episodes, rights, and video upload (one-shot or resumable, with
duplicate detection). Operators act on any production organisation; content created without an organisation goes to "SceneSeen Studio"."""
from __future__ import annotations

import shutil
from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from pydantic import Field, StringConstraints
from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session
from typing_extensions import Annotated

from .. import serializers as S
from ..auth import require_operator
from ..db.models import Episode, Job, Organization, RightsGrant, Season, Show, UploadSession, User, utcnow
from ..db.session import get_db
from ..errors import ApiError
from ..services import imaging, jobs, ops, publishing, uploads
from ..services.common import audit, limiter, page, unique_slug
from ..services.storage import storage
from ..settings import get_settings
from .auth import Strict
from .ops_queue import job_out, labels
from .studio import GrantIn

router = APIRouter(prefix="/ops", tags=["ops: content"])
OP = Depends(require_operator)
Sha = Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F]{64}$")]


@router.get("/me")
def me(user: User = OP, db: Session = Depends(get_db)):
    """What the operator workspace needs to know about the signed-in person."""
    o = ops.studio_org(db)
    db.commit()
    return {"id": user.id, "email": user.email, "name": user.name, "role": user.role, "studio_org_id": o.id, "max_video_mb": get_settings().max_video_mb,
            "chunk_mb": uploads.CHUNK_MB}


@router.get("/organizations")
def organizations(kind: Literal["production", "brand"] | None = None, _: User = OP, db: Session = Depends(get_db)):
    """Organisations content or brands can belong to (the built-in Studio / Catalogue ones are created on first use)."""
    ops.studio_org(db)
    ops.catalogue_org(db)
    db.commit()
    st = select(Organization).where(Organization.status == "approved").order_by(Organization.name)
    if kind:
        st = st.where(Organization.kind == kind)
    return {"items": [{"id": o.id, "name": o.name, "kind": o.kind, "slug": o.slug, "builtin": o.slug in (ops.STUDIO[2], ops.CATALOGUE[2])} for o in db.scalars(st)]}


# ---------------------------------------------------------------- shows

class ShowIn(Strict):
    org_id: str | None = None                              # default: SceneSeen Studio
    kind: Literal["series", "movie", "standalone"] = "series"
    title: str = Field(min_length=1, max_length=200)
    title_ar: str | None = Field(None, max_length=200)
    description: str = Field("", max_length=4000)
    release_date: date | None = None
    year: int | None = Field(None, ge=1900, le=2100)
    credit: str | None = Field(None, max_length=500)


class ShowPatch(Strict):
    title: str | None = Field(None, min_length=1, max_length=200)
    title_ar: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=4000)
    release_date: date | None = None
    year: int | None = Field(None, ge=1900, le=2100)
    credit: str | None = Field(None, max_length=500)


def show_out(sh: Show, org: Organization | None = None, episodes: int | None = None) -> dict:
    return S.show(sh) | {"description": sh.synopsis, "release_date": sh.release_date, "org_id": sh.org_id, "org_name": org.name if org else None,
                         "episodes": episodes, "created_at": sh.created_at}


def get_show(db: Session, show_id: str) -> Show:
    sh = db.get(Show, show_id)
    if sh is None:
        raise ApiError(404, "No such show.")
    return sh


@router.get("/shows")
def list_shows(q: str = Query("", max_length=80), kind: Literal["series", "movie", "standalone"] | None = None, org_id: str | None = None,
               limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), _: User = OP, db: Session = Depends(get_db)):
    st = select(Show).order_by(desc(Show.created_at), Show.id)
    if q:
        st = st.where(or_(Show.title.icontains(q, autoescape=True), Show.title_ar.icontains(q, autoescape=True)))
    if kind:
        st = st.where(Show.kind == kind)
    if org_id:
        st = st.where(Show.org_id == org_id)
    rows, total = page(db, st, limit, offset)
    n = dict(db.execute(select(Season.show_id, func.count(Episode.id)).join(Episode).where(Season.show_id.in_([s.id for s in rows])).group_by(Season.show_id)).all())
    orgs = {o.id: o for o in db.scalars(select(Organization).where(Organization.id.in_({s.org_id for s in rows})))}
    return {"items": [show_out(s, orgs.get(s.org_id), n.get(s.id, 0)) for s in rows], "total": total}


@router.post("/shows", status_code=201)
def create_show(body: ShowIn, me: User = OP, db: Session = Depends(get_db)):
    """A movie or standalone item is created with its single season 1 / episode 1 (named after the show), ready for a video."""
    o = db.get(Organization, body.org_id) if body.org_id else ops.studio_org(db)
    if o is None or o.kind != "production":
        raise ApiError(404, "No such production organisation.")
    d = body.model_dump(exclude={"org_id", "description"})
    sh = Show(**d, org_id=o.id, synopsis=body.description, slug=unique_slug(db, Show, body.title))
    if sh.year is None and sh.release_date:
        sh.year = sh.release_date.year
    db.add(sh)
    db.flush()
    if body.kind != "series":
        se = Season(show_id=sh.id, number=1)
        db.add(se)
        db.flush()
        db.add(Episode(season_id=se.id, number=1, title=body.title, title_ar=body.title_ar, description=body.description,
                       release_at=datetime.combine(body.release_date, datetime.min.time()).replace(tzinfo=utcnow().tzinfo) if body.release_date else None))
    audit(db, me, "show.created", "show", sh.id, o.id, kind=body.kind, by="operator")
    db.commit()
    return show_out(sh, o, 0 if body.kind == "series" else 1)


def episode_row(db: Session, ep: Episode, se: Season, sh: Show) -> dict:
    return {"id": ep.id, "show_id": sh.id, "show_title": sh.title, "show_kind": sh.kind, "org_id": sh.org_id, "season": se.number, "number": ep.number,
            "title": ep.title, "title_ar": ep.title_ar, "description": ep.description, "release_at": ep.release_at, "status": ep.status, "duration": ep.duration,
            "has_video": bool(ep.video_key), "video_bytes": ep.video_bytes, "video_sha256": ep.video_sha256, "analysis_version": ep.analysis_version,
            "created_at": ep.created_at}


@router.get("/shows/{show_id}")
def show_detail(show_id: str, _: User = OP, db: Session = Depends(get_db)):
    sh = get_show(db, show_id)
    org = db.get(Organization, sh.org_id)
    seasons = []
    for se in db.scalars(select(Season).where(Season.show_id == sh.id).order_by(Season.number)):
        seasons.append({"id": se.id, "number": se.number,
                        "episodes": [episode_row(db, e, se, sh) for e in db.scalars(select(Episode).where(Episode.season_id == se.id).order_by(Episode.number))]})
    return show_out(sh, org, sum(len(s["episodes"]) for s in seasons)) | {"seasons": seasons}


@router.patch("/shows/{show_id}")
def edit_show(show_id: str, body: ShowPatch, me: User = OP, db: Session = Depends(get_db)):
    sh = get_show(db, show_id)
    d = body.model_dump(exclude_unset=True)
    if d.get("title", "x") is None:
        d.pop("title")
    if "description" in d:
        sh.synopsis = d.pop("description") or ""
    for k, v in d.items():
        setattr(sh, k, v)
    audit(db, me, "show.edited", "show", sh.id, sh.org_id, by="operator", fields=list(body.model_dump(exclude_unset=True)))
    db.commit()
    return show_out(sh, db.get(Organization, sh.org_id))


@router.put("/shows/{show_id}/poster")
def poster(show_id: str, image: UploadFile = File(...), me: User = OP, db: Session = Depends(get_db)):
    sh = get_show(db, show_id)
    sh.poster_key, _ = imaging.store_public(imaging.decode(image.file.read(9 * 1024 * 1024)), "poster", 1400)
    audit(db, me, "show.poster", "show", sh.id, sh.org_id, by="operator")
    db.commit()
    return show_out(sh)


class SeasonIn(Strict):
    number: int = Field(ge=1, le=100)


@router.post("/shows/{show_id}/seasons", status_code=201)
def create_season(show_id: str, body: SeasonIn, me: User = OP, db: Session = Depends(get_db)):
    sh = get_show(db, show_id)
    if sh.kind != "series" and body.number != 1:
        raise ApiError(409, "A movie or standalone item has one season.")
    if db.scalar(select(Season.id).where(Season.show_id == sh.id, Season.number == body.number)):
        raise ApiError(409, "That season already exists.")
    se = Season(show_id=sh.id, number=body.number)
    db.add(se)
    db.flush()
    audit(db, me, "season.created", "show", sh.id, sh.org_id, number=body.number, by="operator")
    db.commit()
    return {"id": se.id, "number": se.number, "show_id": sh.id}


# ---------------------------------------------------------------- episodes

class EpisodeIn(Strict):
    season: int = Field(1, ge=1, le=100)
    number: int = Field(ge=1, le=2000)
    title: str = Field("", max_length=200)
    title_ar: str | None = Field(None, max_length=200)
    description: str = Field("", max_length=4000)
    release_at: datetime | None = None


class EpisodePatch(Strict):
    title: str | None = Field(None, max_length=200)
    title_ar: str | None = Field(None, max_length=200)
    description: str | None = Field(None, max_length=4000)
    release_at: datetime | None = None


@router.post("/shows/{show_id}/episodes", status_code=201)
def create_episode(show_id: str, body: EpisodeIn, me: User = OP, db: Session = Depends(get_db)):
    sh = get_show(db, show_id)
    if sh.kind != "series" and (body.season, body.number) != (1, 1):
        raise ApiError(409, "A movie or standalone item has exactly one episode (season 1, episode 1); it was created with the show.")
    se = db.scalar(select(Season).where(Season.show_id == sh.id, Season.number == body.season))
    if se is None:
        se = Season(show_id=sh.id, number=body.season)
        db.add(se)
        db.flush()
    if db.scalar(select(Episode.id).where(Episode.season_id == se.id, Episode.number == body.number)):
        raise ApiError(409, "That episode already exists.")
    ep = Episode(season_id=se.id, number=body.number, title=body.title, title_ar=body.title_ar, description=body.description, release_at=body.release_at)
    db.add(ep)
    db.flush()
    audit(db, me, "episode.created", "episode", ep.id, sh.org_id, by="operator")
    db.commit()
    return episode_row(db, ep, se, sh)


def load(db: Session, episode_id: str) -> tuple[Episode, Season, Show]:
    row = db.execute(select(Episode, Season, Show).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
                     .where(Episode.id == episode_id)).first()
    if row is None:
        raise ApiError(404, "No such episode.")
    return row


@router.get("/episodes")
def list_episodes(q: str = Query("", max_length=80), status: Literal["draft", "processing", "review", "published", "unpublished"] | None = None,
                  show_id: str | None = None, org_id: str | None = None, has_video: bool | None = None, limit: int = Query(40, ge=1, le=100),
                  offset: int = Query(0, ge=0), _: User = OP, db: Session = Depends(get_db)):
    st = select(Episode, Season, Show).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id).order_by(desc(Episode.created_at), Episode.id)
    if q:
        st = st.where(or_(Show.title.icontains(q, autoescape=True), Episode.title.icontains(q, autoescape=True), Show.title_ar.icontains(q, autoescape=True)))
    for col, v in ((Episode.status, status), (Show.id, show_id), (Show.org_id, org_id)):
        if v:
            st = st.where(col == v)
    if has_video is not None:
        st = st.where(Episode.video_key.is_not(None) if has_video else Episode.video_key.is_(None))
    rows, total = page(db, st, limit, offset, scalars=False)
    return {"items": [episode_row(db, e, se, sh) for e, se, sh in rows], "total": total}


@router.get("/episodes/{episode_id}")
def episode_detail(episode_id: str, _: User = OP, db: Session = Depends(get_db)):
    ep, se, sh = load(db, episode_id)
    job = db.scalar(select(Job).where(Job.episode_id == ep.id).order_by(desc(Job.created_at)).limit(1))
    eps, brands, counts = labels(db, [job] if job else [])
    open_up = db.scalars(select(UploadSession).where(UploadSession.episode_id == ep.id, UploadSession.status == "open").order_by(desc(UploadSession.created_at))).all()
    return episode_row(db, ep, se, sh) | {
        "rights": [{"scope": g.scope, "grantor": g.grantor, "reference": g.reference, "valid_until": g.valid_until} for g in ep.grants],
        "job": job_out(job, eps, brands, counts.get(job.id, 0)) if job else None, "open_uploads": [upload_out(u) for u in open_up]}


@router.patch("/episodes/{episode_id}")
def edit_episode(episode_id: str, body: EpisodePatch, me: User = OP, db: Session = Depends(get_db)):
    ep, se, sh = load(db, episode_id)
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(ep, k, (v or "") if k in ("title", "description") else v)
    audit(db, me, "episode.edited", "episode", ep.id, sh.org_id, by="operator")
    db.commit()
    return episode_row(db, ep, se, sh)


@router.put("/episodes/{episode_id}/rights/{scope}")
def set_grant(episode_id: str, scope: Literal["analyse", "retain", "publish", "commercialise"], body: GrantIn, me: User = OP, db: Session = Depends(get_db)):
    """Record the written permission (who granted it, contract or licence reference). Analysis refuses to start without `analyse`."""
    ep, _, sh = load(db, episode_id)
    out = _grant(db, ep, sh, scope, body, me)
    db.commit()
    return out


def _grant(db: Session, ep: Episode, sh: Show, scope: str, body: GrantIn, me: User) -> dict:
    g = db.scalar(select(RightsGrant).where(RightsGrant.episode_id == ep.id, RightsGrant.scope == scope))
    if g is None:
        g = RightsGrant(episode_id=ep.id, scope=scope)
        db.add(g)
    g.grantor, g.reference, g.valid_until, g.created_by = body.grantor, body.reference, body.valid_until, me.id
    audit(db, me, "rights.granted", "episode", ep.id, sh.org_id, scope=scope, grantor=body.grantor, by="operator")
    db.flush()
    return {"scope": scope, "grantor": g.grantor, "reference": g.reference, "valid_until": g.valid_until}


@router.delete("/episodes/{episode_id}/rights/{scope}", status_code=204)
def revoke_grant(episode_id: str, scope: str, me: User = OP, db: Session = Depends(get_db)):
    ep, _, sh = load(db, episode_id)
    g = db.scalar(select(RightsGrant).where(RightsGrant.episode_id == ep.id, RightsGrant.scope == scope))
    if g:
        db.delete(g)
        if scope == "publish" and ep.status == "published":
            ep.status = "unpublished"
        audit(db, me, "rights.revoked", "episode", ep.id, sh.org_id, scope=scope, by="operator")
        db.commit()


@router.post("/episodes/{episode_id}/analyse", status_code=202)
def analyse(episode_id: str, me: User = OP, db: Session = Depends(get_db)):
    ep, _, sh = load(db, episode_id)
    publishing.need_grant(db, ep, "analyse")
    if not ep.video_key:
        raise ApiError(409, "Upload the episode video first.")
    j = jobs.enqueue(db, "analyse_episode", episode_id=ep.id, user=me)
    if ep.status in ("draft", "review"):
        ep.status = "processing"
    audit(db, me, "episode.analysis_started", "episode", ep.id, sh.org_id, by="operator")
    db.commit()
    return job_out(j)


# ---------------------------------------------------------------- video upload

def check_name(filename: str) -> str:
    from pathlib import Path
    ext = Path(filename).suffix.lower()
    if ext not in uploads.OPS_EXT:
        raise ApiError(415, "Use an MP4, MOV, MKV or WebM video.")
    return ext


@router.put("/episodes/{episode_id}/video", dependencies=[Depends(limiter("upload", 30, 3600))])
async def upload_video(episode_id: str, request: Request, filename: str = Query(max_length=255), me: User = OP, db: Session = Depends(get_db)):
    """One request, raw body (up to MAX_VIDEO_MB). For big files prefer the resumable upload below."""
    from starlette.concurrency import run_in_threadpool

    ep, _, sh = load(db, episode_id)
    uploads.check_ready(db, ep)
    ext = check_name(filename)
    mb = get_settings().max_video_mb
    tmp, size, sha = await uploads.stream_to_disk(request, ext, mb * 1024 * 1024, f"{mb} MB")
    try:
        out = await run_in_threadpool(uploads.accept, db, ep, tmp, ext, size, sha, me, sh.org_id)
    finally:
        tmp.unlink(missing_ok=True)
    db.commit()
    return out


class UploadIn(Strict):
    filename: str = Field(min_length=1, max_length=255)
    size: int = Field(ge=1)
    sha256: Sha | None = None                              # optional: lets a duplicate be refused before any bytes are sent
    rights: GrantIn | None = None                          # record the `analyse` permission in the same step


def upload_out(u: UploadSession) -> dict:
    return {"id": u.id, "episode_id": u.episode_id, "filename": u.filename, "size": u.size, "received": u.received, "status": u.status,
            "complete": u.received >= u.size, "created_at": u.created_at, "updated_at": u.updated_at, "chunk_max_bytes": uploads.CHUNK_MB * 1024 * 1024}


@router.post("/episodes/{episode_id}/uploads", status_code=201)
def init_upload(episode_id: str, body: UploadIn, me: User = OP, db: Session = Depends(get_db)):
    """Step 1 of a resumable upload. Then PUT chunks in order to /ops/uploads/{id}/chunks?offset=N, then POST .../complete."""
    ep, _, sh = load(db, episode_id)
    ext = check_name(body.filename)
    s = get_settings()
    if body.size > s.max_video_mb * 1024 * 1024:
        raise ApiError(413, f"The video is larger than {s.max_video_mb} MB.")
    if body.rights:
        _grant(db, ep, sh, "analyse", body.rights, me)
    uploads.check_ready(db, ep)
    sha = body.sha256.lower() if body.sha256 else None
    if sha and ep.video_sha256 == sha:
        return {"status": "unchanged", "message": "This exact video is already attached to this episode.", "episode_id": ep.id, "sha256": sha}
    if sha:
        uploads.refuse_duplicate(db, sha, ep)
    if shutil.disk_usage(uploads.uploads_dir()).free < body.size * 1.1 + 1e9:
        raise ApiError(507, "There is not enough free disk space for this video.", "insufficient_storage")
    uploads.expire_stale(db)
    for old in db.scalars(select(UploadSession).where(UploadSession.episode_id == ep.id, UploadSession.status == "open")):
        old.status = "cancelled"                            # one open upload per episode
        uploads.part_path(old.id).unlink(missing_ok=True)
    u = UploadSession(episode_id=ep.id, filename=body.filename[:255], ext=ext, size=body.size, declared_sha256=sha, created_by=me.id)
    db.add(u)
    db.flush()
    uploads.part_path(u.id).touch()
    audit(db, me, "upload.started", "episode", ep.id, sh.org_id, bytes=body.size)
    db.commit()
    return upload_out(u)


def _session(db: Session, upload_id: str, lock: bool = False) -> UploadSession:
    st = select(UploadSession).where(UploadSession.id == upload_id)
    u = db.scalar(st.with_for_update() if lock else st)
    if u is None:
        raise ApiError(404, "No such upload.")
    return u


@router.get("/uploads/{upload_id}")
def get_upload(upload_id: str, _: User = OP, db: Session = Depends(get_db)):
    """Where to resume from: `received` is the next offset to send."""
    return upload_out(_session(db, upload_id))


@router.put("/uploads/{upload_id}/chunks")
async def put_chunk(upload_id: str, request: Request, offset: int = Query(ge=0), me: User = OP, db: Session = Depends(get_db)):
    """Append raw bytes at `offset` (must equal `received`). Re-sending a chunk that is already stored is accepted and ignored."""
    u = _session(db, upload_id, lock=True)
    if u.status != "open":
        raise ApiError(409, f"This upload is {u.status}.", "upload_closed")
    path = uploads.part_path(u.id)
    got = 0
    if offset == u.received:
        mode = "r+b" if path.exists() else "wb"
        with path.open(mode) as f:
            f.seek(offset)
            f.truncate(offset)                              # drop bytes of a chunk that was cut off earlier
            try:
                async for chunk in request.stream():
                    got += len(chunk)
                    if offset + got > u.size:
                        raise ApiError(413, "More bytes than the declared size.", "too_large")
                    f.write(chunk)
            except BaseException:
                f.truncate(offset)
                raise
        if got == 0:
            raise ApiError(400, "Empty chunk.")
        u.received = offset + got
        db.commit()
    else:
        async for chunk in request.stream():
            got += len(chunk)
        if not (offset < u.received and offset + got <= u.received and got > 0):
            raise ApiError(409, f"Send the next chunk at offset {u.received}.", "offset_mismatch", received=u.received)
    return upload_out(u)


class CompleteIn(Strict):
    analyse: bool = False                                  # start the analysis job right away (needs the analyse permission)


@router.post("/uploads/{upload_id}/complete")
async def complete_upload(upload_id: str, body: CompleteIn | None = None, me: User = OP, db: Session = Depends(get_db)):
    """Verify size, hash the file (409 `duplicate_video` names the episode that already holds it), probe it with FFmpeg, store it."""
    from starlette.concurrency import run_in_threadpool

    body = body or CompleteIn()
    u = _session(db, upload_id, lock=True)
    if u.status != "open":
        raise ApiError(409, f"This upload is {u.status}.", "upload_closed")
    if u.received != u.size:
        raise ApiError(409, f"{u.size - u.received} bytes are still missing. Resume at offset {u.received}.", "incomplete", received=u.received, size=u.size)
    ep, _, sh = load(db, u.episode_id)
    uploads.check_ready(db, ep)
    path = uploads.part_path(u.id)
    sha = await run_in_threadpool(uploads.sha256_file, path)

    def close(status: str):
        u.status = status
        path.unlink(missing_ok=True)
        db.commit()
    if u.declared_sha256 and u.declared_sha256 != sha:
        close("cancelled")
        raise ApiError(422, "The received file does not match the checksum you announced. Start a new upload.", "checksum_mismatch")
    try:
        out = await run_in_threadpool(uploads.accept, db, ep, path, u.ext, u.size, sha, me, sh.org_id)
    except ApiError as e:
        db.rollback()
        u = _session(db, upload_id, lock=True)
        close("cancelled")
        raise e
    u.status = "completed"
    path.unlink(missing_ok=True)
    job = None
    if body.analyse:
        job = jobs.enqueue(db, "analyse_episode", episode_id=ep.id, user=me)
        if ep.status in ("draft", "review"):
            ep.status = "processing"
    db.commit()
    return out | {"episode_id": ep.id, "analysis_job": job_out(job) if job else None}


@router.delete("/uploads/{upload_id}", status_code=204)
def cancel_upload(upload_id: str, me: User = OP, db: Session = Depends(get_db)):
    """Cancel and delete the partial file."""
    u = _session(db, upload_id, lock=True)
    if u.status == "completed":
        raise ApiError(409, "This upload has already completed.")
    if u.status == "open":
        u.status = "cancelled"
        uploads.part_path(u.id).unlink(missing_ok=True)
        audit(db, me, "upload.cancelled", "episode", u.episode_id, received=u.received)
        db.commit()
