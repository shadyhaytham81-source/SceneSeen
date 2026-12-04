"""POST /feedback: was this suggestion a match? Anyone who scanned can answer."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from ..deps import get_feedback
from ..schemas import FeedbackCreate
from ..services.feedback import FeedbackLog

router = APIRouter(tags=["feedback"])


@router.post("/feedback", status_code=204)
def rate(body: FeedbackCreate, feedback: FeedbackLog = Depends(get_feedback)):
    if not feedback.rate(body.item_id, body.product_id, body.verdict):
        raise HTTPException(404, "unknown scan item")
