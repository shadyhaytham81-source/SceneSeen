"""Does the product's NAME fit the garment? Added to how alike the pictures look.

label    the app's word and colour for the garment ("black jacket") against the product's name, both as text
photo    the scan itself against the product's name: the model puts pictures and text in the same space

Each gives points per [garment, product]. The two kinds of score have different scales, so they are made comparable per
garment: weight 0.5 = the name counts half as much as the pictures.
"""
from __future__ import annotations

import numpy as np

from . import cache
from .data import CACHE
from .parts import part


def level(points: np.ndarray, looks: np.ndarray) -> np.ndarray:
    """Points with the average 0 and the same spread as the look scores, garment by garment."""
    spread = points.std(1, keepdims=True)
    return (points - points.mean(1, keepdims=True)) / np.where(spread > 0, spread, 1) * looks.std(1, keepdims=True)


@part("words", "none")
class NoWords:
    def __init__(self, bench, name: str):
        pass

    def points(self, items, rows, colours, looks):
        return np.zeros_like(looks)


@part("words", "product_name")
class ProductName:
    def __init__(self, bench, name: str, embedder: str, against: str, weight: float):
        if against not in ("label", "photo"):
            raise ValueError(f"words '{name}': against must be label or photo")
        self.embedder, self.against, self.weight = bench.get("embedder", embedder), against, weight

    def _text(self, texts: list[str]) -> np.ndarray:
        def embed(some):
            enc = self.embedder.load()
            return np.vstack([enc.embed_text(some[i:i + 256]) for i in range(0, len(some), 256)])
        return cache.vectors(CACHE / "text", cache.key(**self.embedder.identity, texts=texts), texts, embed)

    def points(self, items, rows, colours, looks):
        names = self._text(list(rows.names))
        if self.against == "photo":
            mine = self.embedder.garments(items)
        else:
            mine = self._text([f"{c or ''} {g.label}".strip().lower() for g, (c, _) in zip(items, colours)])
        return self.weight * level(mine @ names.T, looks)
