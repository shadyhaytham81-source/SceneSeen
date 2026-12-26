"""What a viewer may say a garment is: its type and colour (tap to fix, POST /scans/{id}/items/{item}/refine).

The detector's guess fills these in. When it is wrong, the viewer picks another type or colour, and the search runs
again with that type only and, when a colour is given, only products of that colour.
"""
from __future__ import annotations

from sceneseen.commercial.product_taxonomy import load_taxonomy

from ..schemas import DetectedItem, Guess

NOT_WORN = {"home"}                      # towels and candles are in some catalogues, but nobody wears them


def wearable_types() -> list[str]:
    tax = load_taxonomy()
    return [t for t in tax.order if tax.types[t]["umbrella"] not in NOT_WORN]


def colours() -> list[str]:
    return list(load_taxonomy().data["colors"])


def patterns() -> list[str]:
    from sceneseen.commercial.clip_pattern import PATTERNS

    return PATTERNS


def guess(item: DetectedItem) -> Guess:
    """The detector's guess, as the viewer can change it: likeliest types first, and the colour if we showed it.

    Only the types searched first (the detector's own type, then its close relatives), so the list stays short."""
    tax, wearable = load_taxonomy(), set(wearable_types())
    q = tax.detection_query(item.label or item.category, item.category, item.colour)
    types = [t for t in dict.fromkeys((item.category, *q.strict_types)) if t in wearable]
    shown = item.colour if item.colour and (item.label or "").lower().startswith(item.colour) else None
    return Guess(types=types, colour=shown)
