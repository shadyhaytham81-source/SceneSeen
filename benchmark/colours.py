"""Ways to read a garment's colour. Each gives (colour or None, how sure 0-1) per garment."""
from __future__ import annotations

import numpy as np

from .data import Garment
from .parts import part

Reading = tuple[str | None, float]


def _colourless(g: Garment) -> bool:
    from backend.services.wardrobe import NO_COLOUR

    return g.label in NO_COLOUR


@part("colour", "clip")
class ClipColours:
    """The model compares the crop with "a photo of a red garment" and so on (what the app does)."""

    def __init__(self, bench, name: str, embedder: str):
        from sceneseen.commercial.clip_colour import ClipColour

        self.embedder = bench.get("embedder", embedder)
        self.reader = ClipColour(self.embedder.load())

    def read(self, items: list[Garment]) -> list[Reading]:
        said = self.reader.read(self.embedder.garments(items))
        return [(None, 0.0) if _colourless(g) else s for g, s in zip(items, said)]


@part("colour", "centre")
class CentrePixels:
    """The colour that fills the middle of the box (the app before 16 December)."""

    def __init__(self, bench, name: str):
        pass

    def read(self, items: list[Garment]) -> list[Reading]:
        from sceneseen.commercial.attributes import dominant_color
        from sceneseen.commercial.garment_crop import crop_fraction
        from sceneseen.commercial.matching import color_confidence

        out = []
        for g in items:
            im = g.image()
            c = None if _colourless(g) else dominant_color(np.asarray(im), g.inner)
            out.append((c, float(color_confidence(crop_fraction(im, g.inner), c))))
        return out


@part("colour", "none")
class NoColour:
    """Looks only."""

    def __init__(self, bench, name: str):
        pass

    def read(self, items: list[Garment]) -> list[Reading]:
        return [(None, 0.0)] * len(items)
