"""Detector: image -> garments and accessories (FR5).

Detector          finds nothing (SCENESEEN_MODELS=stub, and a base class for test fakes)
Owlv2Detector     OWLv2; what it looks for and how sure it must be is in wardrobe.py
"""
from __future__ import annotations

import numpy as np

from ..schemas import Box, DetectedItem
from .imaging import decode
from .wardrobe import PROMPTS, pick


class Detector:
    def detect(self, image: bytes) -> list[DetectedItem]:
        return []


class Owlv2Detector(Detector):
    def __init__(self, max_items: int = 12, device: str = "auto"):
        from sceneseen.config import load_config

        self.max_items, self.device = max_items, device
        self.garment_colour = load_config().catalogue.colour_reader == "garment"

    def load(self) -> None:
        self._model().load()

    def _model(self):
        from sceneseen.commercial.detector import get_detector

        return get_detector("owlv2", self.device)

    def detect(self, image: bytes) -> list[DetectedItem]:
        from sceneseen.commercial.attributes import dominant_color
        from sceneseen.commercial.garment_crop import crop_fraction
        from sceneseen.commercial.matching import color_confidence

        im = decode(image)
        rgb = np.asarray(im)
        found = [(PROMPTS[i], score, box) for i, score, box in self._model().detect([rgb], PROMPTS)[0]]
        items = []
        for wear, score, box in pick(found, self.max_items):
            colour = dominant_color(rgb, box) if wear.colour else None
            x1, y1, x2, y2 = (min(max(float(v), 0.0), 1.0) for v in box)
            confidence = color_confidence(crop_fraction(im, box), colour)
            if self.garment_colour and wear.colour:
                from sceneseen.commercial.attributes import garment_colour

                colour, confidence = garment_colour(rgb, [x1, y1, x2, y2])
            items.append(DetectedItem(
                category=wear.category, label=f"{colour.capitalize()} {wear.label.lower()}" if colour else wear.label,
                colour=colour, confidence=round(float(score), 4),
                colour_confidence=confidence,
                box=Box(x=x1, y=y1, w=x2 - x1, h=y2 - y1)))
        return items
