"""Client events: one schema, idempotent, batched. See services/events.py for the fields and the impression visibility rule."""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field, field_validator
from sqlalchemy.orm import Session

from ..db.session import get_db
from ..services import events
from ..services.common import limiter
from .auth import Strict

router = APIRouter(tags=["events"])


class EventIn(Strict):
    event_id: str = Field(description="UUID made by the client; sending the same one again is harmless")
    type: Literal["impression", "product_view", "save", "unsave", "scan_started", "scan_completed", "scene_recognised", "object_selected", "qr_scan", "episode_view",
                  "recommendation_generated", "store_click"]
    at: datetime | None = None
    session_id: str | None = Field(None, description="random, pseudonymous, 8-64 of A-Za-z0-9_-")
    product_id: str | None = None
    scan_id: str | None = None
    scene_id: str | None = None
    object_id: str | None = None
    episode_id: str | None = None
    recommendation_id: str | None = Field(None, max_length=64)
    rec_type: Literal["exact", "similar"] | None = None
    rank: int | None = Field(None, ge=1, le=100)
    surface: Literal["web", "mobile", "widget", "qr"] | None = None
    visible_ratio: float | None = Field(None, ge=0, le=1)
    visible_ms: int | None = Field(None, ge=0, le=3_600_000)

    @field_validator("event_id", "product_id", "scan_id", "scene_id", "object_id", "episode_id")
    @classmethod
    def _uuids(cls, v):
        if v is not None and events._uuid(v) is None:
            raise ValueError("must be a UUID")
        return None if v is None else events._uuid(v)

    @field_validator("session_id")
    @classmethod
    def _session(cls, v):
        if v is not None and not events.SESSION.match(v):
            raise ValueError("session_id must be 8-64 characters of A-Za-z0-9_-")
        return v


class Batch(Strict):
    events: list[EventIn] = Field(min_length=1, max_length=50)


@router.post("/events", dependencies=[Depends(limiter("events", 120, 60))])
def post_events(body: Batch, db: Session = Depends(get_db)):
    """Record up to 50 events. Per-event outcome: `accepted`, `duplicates` (already recorded: safe to drop locally) and `rejected` with a reason."""
    out = events.ingest(db, [e.model_dump() for e in body.events])
    db.commit()
    return out
