"""Storage upkeep: files nothing refers to any more, and footage whose permission has ended. Dry run unless apply=True."""
from __future__ import annotations

import json
import time

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..db.models import (Brand, Episode, ObjectOccurrence, ProductImage, Publication, ReferenceFrame, Scene, Shot, Show)
from .publishing import has_grant
from .storage import storage

KEEP_SECONDS = 24 * 3600           # a file being written right now has no reference yet


def referenced(db: Session) -> set[str]:
    cols = (Brand.logo_key, ProductImage.storage_key, Show.poster_key, Episode.video_key, Episode.preview_key, Scene.thumb_key, Shot.thumb_key,
            ReferenceFrame.image_key, ObjectOccurrence.crop_key)
    keys = {k for c in cols for k in db.scalars(select(c).where(c.is_not(None)))}
    for snap in db.scalars(select(Publication.snapshot)):         # old versions too: rollback must keep working
        for s in json.loads(json.dumps(snap))["scenes"]:
            keys |= {s["thumb_key"]} | {o["crop_key"] for o in s["objects"]}
    return keys - {None}


def ended(db: Session) -> list[Episode]:
    """Episodes with footage but neither a right to analyse nor a right to retain it."""
    return [e for e in db.scalars(select(Episode).where((Episode.video_key.is_not(None)) | (Episode.preview_key.is_not(None))))
            if not has_grant(db, e, "analyse") and not has_grant(db, e, "retain")]


def run(db: Session, apply: bool = False) -> dict:
    eps = ended(db)
    if apply:
        for e in eps:
            if e.status == "published":
                e.status = "unpublished"
            e.video_key = e.preview_key = None
            for m, col in ((Scene, "thumb_key"), (Shot, "thumb_key"), (ObjectOccurrence, "crop_key")):
                db.execute(update(m).where(m.episode_id == e.id).values({col: None}))
            db.query(ReferenceFrame).filter(ReferenceFrame.episode_id == e.id).delete()      # no longer recognisable either
        db.flush()
    keep = referenced(db)
    root, old, n, size = storage().root, time.time() - KEEP_SECONDS, 0, 0
    for f in root.rglob("*") if root.exists() else []:
        key = f.relative_to(root).as_posix()
        if f.is_file() and key not in keep and f.stat().st_mtime < old:
            n, size = n + 1, size + f.stat().st_size
            if apply:
                storage().delete(key)
    return {"episodes_without_rights": [e.id for e in eps], "unreferenced_files": n, "bytes": size, "applied": apply}
