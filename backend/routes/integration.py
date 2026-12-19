"""For streaming platforms. Server to server with an API key (X-API-Key); the embeddable widget uses the public API.

A key belongs to ONE production organisation and reads only that organisation's published episodes."""
from __future__ import annotations

import hashlib

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import serializers as S
from ..db.models import ApiClient, Episode, Organization, Season, Show
from ..db.session import get_db
from ..errors import ApiError
from ..services import publishing
from ..services.common import hit
from ..settings import get_settings

router = APIRouter(prefix="/integration/v1", tags=["integration"])


def api_client(x_api_key: str = Header(""), db: Session = Depends(get_db)) -> ApiClient:
    c = db.scalar(select(ApiClient).where(ApiClient.key_hash == hashlib.sha256(x_api_key.encode()).hexdigest(), ApiClient.active.is_(True))) if x_api_key else None
    if c is None or db.get(Organization, c.org_id).status != "approved":
        raise ApiError(401, "The API key is missing or not active.")
    hit(f"api:{c.id}", 600, 60)
    return c


def _episode(db: Session, c: ApiClient, episode_id: str):
    ep = db.get(Episode, episode_id)
    pub = publishing.current(db, ep) if ep else None
    if pub is None or S.season_of(db, ep)[1].org_id != c.org_id:
        raise ApiError(404, "No such published episode.")
    return ep, pub


@router.get("/episodes")
def episodes(limit: int = Query(50, ge=1, le=200), c: ApiClient = Depends(api_client), db: Session = Depends(get_db)):
    rows = db.execute(select(Episode, Season, Show).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id)
                      .where(Show.org_id == c.org_id, Episode.status == "published").limit(limit)).all()
    return {"items": [S.episode_line(e, se.number) | {"show": S.show(sh)} for e, se, sh in rows if publishing.current(db, e)]}


@router.get("/episodes/{episode_id}/cues")
def cues(episode_id: str, c: ApiClient = Depends(api_client), db: Session = Depends(get_db)):
    """One cue per scene for a player's timeline: when to offer discovery, and where it leads."""
    ep, pub = _episode(db, c, episode_id)
    web = get_settings().web_url
    return {"episode_id": ep.id, "version": pub.version, "cues": [
        {"scene_id": s["id"], "start": s["start"], "end": s["end"], "exact_count": s["exact_count"], "similar_count": s["similar_count"], "url": f"{web}/scenes/{s['id']}"}
        for s in S.snapshot_public(db, pub.snapshot) if s["objects"]]}


@router.get("/episodes/{episode_id}/at")
def at(episode_id: str, t: float = Query(ge=0), c: ApiClient = Depends(api_client), db: Session = Depends(get_db)):
    ep, pub = _episode(db, c, episode_id)
    s = next((s for s in S.snapshot_public(db, pub.snapshot) if s["start"] <= t < s["end"]), None)
    return {"episode_id": ep.id, "t": t, "scene": s}
