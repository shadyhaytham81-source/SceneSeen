"""Live Similar products for published scenes. The publication snapshot freezes WHAT IS ON SCREEN (objects, verified Exact identities, frames);
what is Similar is asked of the current catalogue at request time (similar.live), so a product published today can appear for an episode published last
week, and an unpublished one vanishes at once. A short in-process cache is keyed by the catalogue version (publication.bump on every publish,
unpublish, archive, import and re-embed), so it can never serve a stale answer after a change."""
from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db.models import ObjectOccurrence
from . import publication, similar

log = logging.getLogger("sceneseen.livesim")
_cache: dict[int, dict[str, list[dict]]] = {}
MAX_ENTRIES = 20_000
hits = misses = 0


def for_objects(db: Session, objs: list[dict]) -> dict[str, list[dict]]:
    """objs: snapshot objects (instance_id, label, type_id). -> {instance_id: [{product_id, similarity, tier, rank}]}"""
    global hits, misses
    ver = publication.version(db)
    for old in [v for v in _cache if v != ver]:
        _cache.pop(old, None)
    c = _cache.setdefault(ver, {})
    if len(c) > MAX_ENTRIES:
        c.clear()
    need = [o for o in objs if o["instance_id"] not in c]
    hits += len(objs) - len(need)
    misses += len(need)
    if need:
        occ: dict[str, list[str]] = {}
        for iid, oid in db.execute(select(ObjectOccurrence.instance_id, ObjectOccurrence.id).where(
                ObjectOccurrence.instance_id.in_([o["instance_id"] for o in need]), ObjectOccurrence.embedding.is_not(None))):
            occ.setdefault(iid, []).append(oid)
        for o in need:
            ids = occ.get(o["instance_id"])
            if not ids:
                c[o["instance_id"]] = []
                continue
            try:
                c[o["instance_id"]] = similar.live(db, occurrence_ids=ids, type_id=o.get("type_id"), label=o.get("label") or "", k=6)
            except Exception:                                    # a failing model must not break the page: no Similar this time, and nothing cached
                log.warning("live similarity failed for %s", o["instance_id"], exc_info=True)
    return {o["instance_id"]: c.get(o["instance_id"], []) for o in objs}
