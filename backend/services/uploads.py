"""Video intake shared by the Studio upload, the operator one-shot upload and the resumable (chunked) upload.

* The file is hashed (sha256) and refused with a 409 that names the episode already holding the same bytes.
* Its container is sniffed and it is probed by FFmpeg before it is accepted; only then does it move into private storage.
* Part files live in <var>/uploads and are removed on completion, cancel and after they go stale."""
from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta
from pathlib import Path
from typing import Callable

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..db.models import Episode, Season, Show, UploadSession, utcnow
from ..errors import ApiError
from ..settings import get_settings
from .storage import storage

OPS_EXT = {".mp4", ".mov", ".mkv", ".webm"}
LEGACY_EXT = OPS_EXT | {".m4v", ".avi"}
CHUNK_MB = 64                         # largest single chunk the API accepts
STALE = timedelta(hours=48)
_ISO = {b"ftyp", b"moov", b"mdat", b"wide", b"free", b"skip"}


def uploads_dir() -> Path:
    d = get_settings().var_dir / "uploads"
    d.mkdir(parents=True, exist_ok=True)
    return d


def part_path(session_id: str) -> Path:
    return uploads_dir() / f"{session_id}.part"


def sniff(path: Path, ext: str) -> None:
    """The first bytes must match the extension's container family: a renamed .exe or .zip never reaches FFmpeg."""
    with path.open("rb") as f:
        head = f.read(12)
    ok = (head[4:8] in _ISO if ext in (".mp4", ".mov", ".m4v") else head[:4] == b"\x1a\x45\xdf\xa3" if ext in (".mkv", ".webm")
          else head[:4] == b"RIFF" and head[8:12] == b"AVI " if ext == ".avi" else False)
    if not ok:
        raise ApiError(415, f"This file does not look like a real {ext[1:].upper()} video.")


def _seconds(clock: str) -> float:
    """"01:02:03.5" in seconds."""
    total = 0.0
    for part in clock.split(":"):
        total = total * 60 + float(part)
    return total


def ends_cleanly(path: Path, duration: float | None) -> bool:
    """Validate decoded video coverage. A seek may land many seconds before the requested time."""
    import json
    import math
    import subprocess

    try:
        def read(*args, streams=("-select_streams", "v:0")):
            result = subprocess.run(["ffprobe", "-v", "error", *streams, *args,
                                     "-of", "json", str(path)], capture_output=True, text=True, timeout=120, check=True)
            return json.loads(result.stdout)

        stream = read("-show_entries", "stream=start_time,duration:stream_tags")["streams"][0]
        origin = float(stream.get("start_time", 0))
        # MKV and WebM keep the picture's own length in a tag, or nowhere. The container length also covers sound that outlasts the picture.
        tag = next((v for k, v in stream.get("tags", {}).items() if k.upper().startswith("DURATION")), None)
        own = stream.get("duration") or (_seconds(tag) if tag else None)
        if own is None:
            last = max((float(p["pts_time"]) for p in read("-read_intervals", f"{max(0, duration - 3):.6f}%", "-show_entries", "packet=pts_time",
                                                          streams=()).get("packets", []) if "pts_time" in p), default=-math.inf)
            return last >= duration - min(1.0, duration * .1)      # any stream reaching the end proves the file was not cut off
        length = float(own)
        if not math.isfinite(length) or length <= 0:
            return False
        # No relative interval end: ffprobe measures it from the preceding keyframe.
        frames = read("-read_intervals", f"{origin + max(0, length - 3):.6f}%",
                      "-show_entries", "frame=best_effort_timestamp_time,duration_time,pkt_duration_time").get("frames", [])
        end = max((float(f["best_effort_timestamp_time"]) + float(f.get("duration_time", f.get("pkt_duration_time", 0)))
                   for f in frames if "best_effort_timestamp_time" in f), default=-math.inf)
        return end >= origin + length - min(.15, length * .1)
    except (OSError, subprocess.SubprocessError, TypeError, ValueError, KeyError, IndexError) as exc:
        raise ApiError(503, "Video verification could not finish. Please retry.", "verification_unavailable") from exc


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda: f.read(8 * 1024 * 1024), b""):
            h.update(b)
    return h.hexdigest()


def where(db: Session, ep: Episode) -> dict:
    se, sh = db.execute(select(Season, Show).join(Show, Show.id == Season.show_id).where(Season.id == ep.season_id)).one()
    return {"episode_id": ep.id, "show_id": sh.id, "show_title": sh.title, "season": se.number, "episode": ep.number, "title": ep.title,
            "org_id": sh.org_id, "label": f'{sh.title}, season {se.number} episode {ep.number}'}


def duplicate_of(db: Session, sha: str, this: Episode) -> Episode | None:
    return db.scalar(select(Episode).where(Episode.video_sha256 == sha, Episode.id != this.id).order_by(Episode.created_at).limit(1))


def refuse_duplicate(db: Session, sha: str, this: Episode, may_name: Callable[[str], bool] = lambda org_id: True) -> None:
    other = duplicate_of(db, sha, this)
    if other is None:
        return
    w = where(db, other)
    if may_name(w["org_id"]):
        raise ApiError(409, f"This exact video is already attached to {w['label']}.", "duplicate_video", existing_episode=w, sha256=sha)
    raise ApiError(409, "This exact video is already attached to another episode.", "duplicate_video", sha256=sha)


def check_ready(db: Session, ep: Episode) -> None:
    from . import instances, publishing
    publishing.need_grant(db, ep, "analyse")
    if ep.status == "processing":
        raise ApiError(409, "Wait for the running analysis, or cancel it, first.")
    if instances.touched(db, ep.id):
        raise ApiError(409, "People have already worked on this episode. Create a new episode for a different video.")


def accept(db: Session, ep: Episode, tmp: Path, ext: str, size: int, sha: str, user, org_id: str,
           may_name: Callable[[str], bool] = lambda org_id: True) -> dict:
    """Blocking (probe + copy): call in a thread. Raises ApiError; on success the episode points at the stored file (caller commits)."""
    from sceneseen.media import VideoError, probe

    sniff(tmp, ext)
    try:
        info = probe(tmp)
    except VideoError as e:
        raise ApiError(415, "This file is not a readable video.") from e
    if not ends_cleanly(tmp, info.duration):
        raise ApiError(422, f"This video seems cut short: it says it lasts {round(info.duration)} s, but the picture stops earlier. "
                            "Upload the complete file.", "truncated_video")
    from ..db.models import Job, ObjectInstance, Publication, ReferenceFrame, Scene, Shot
    # Recheck after potentially long streaming and probing, under the same lock as publishing.
    db.refresh(ep, with_for_update=True)
    check_ready(db, ep)
    if ep.video_sha256 == sha and ep.video_key and storage().exists(ep.video_key):
        return {"duration": ep.duration, "bytes": ep.video_bytes or size, "sha256": sha, "unchanged": True}
    refuse_duplicate(db, sha, ep, may_name)
    protected = (ep.current_publication_id or ep.status == "published"
                 or db.scalar(select(Publication.id).where(Publication.episode_id == ep.id).limit(1))
                 or db.scalar(select(Scene.id).where(Scene.episode_id == ep.id, Scene.corrected | (Scene.title != "")).limit(1))
                 or db.scalar(select(Job.id).where(Job.episode_id == ep.id, Job.status.in_(("queued", "running"))).limit(1)))
    if protected:
        raise ApiError(409, "This cut is in use. Create a new episode for a different video.", "protected_cut")
    # Only untouched machine output remains. Invalidate it atomically with the file change.
    for model in (ReferenceFrame, ObjectInstance, Shot, Scene):
        db.execute(delete(model).where(model.episode_id == ep.id))
    key = f"private/video/{info.video_id}{ext}"
    if not storage().exists(key):
        storage().put_file(key, tmp, True)
    ep.video_key, ep.video_id, ep.duration, ep.preview_key = key, info.video_id, info.duration, None
    ep.video_sha256, ep.video_bytes = sha, size
    ep.analysis_version = None
    ep.status = "draft"
    from .common import audit
    audit(db, user, "episode.video_uploaded", "episode", ep.id, org_id, bytes=size, sha256=sha[:12])
    return {"duration": info.duration, "width": info.width, "height": info.height, "bytes": size, "sha256": sha, "unchanged": False}


async def stream_to_disk(request, ext: str, limit_bytes: int, limit_label: str) -> tuple[Path, int, str]:
    """Raw request body -> a part file, hashing as it goes. Caller deletes the file."""
    from starlette.concurrency import run_in_threadpool

    tmp = uploads_dir() / f"{secrets.token_hex(8)}{ext}"
    size, h = 0, hashlib.sha256()
    try:
        with tmp.open("wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit_bytes:
                    raise ApiError(413, f"The video is larger than {limit_label}.")
                h.update(chunk)
                await run_in_threadpool(f.write, chunk)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    return tmp, size, h.hexdigest()


def expire_stale(db: Session) -> int:
    n = 0
    for s in db.scalars(select(UploadSession).where(UploadSession.status == "open", UploadSession.updated_at < utcnow() - STALE)):
        s.status = "expired"
        part_path(s.id).unlink(missing_ok=True)
        n += 1
    return n


def backfill_hashes(db: Session, limit: int = 50) -> int:
    """Hash videos uploaded before duplicate detection existed (python -m backend video-hashes)."""
    n = 0
    for ep in db.scalars(select(Episode).where(Episode.video_key.is_not(None), Episode.video_sha256.is_(None)).limit(limit)):
        try:
            p = storage().local(ep.video_key)
        except ApiError:
            continue
        ep.video_sha256, ep.video_bytes = sha256_file(p), p.stat().st_size
        n += 1
    return n
