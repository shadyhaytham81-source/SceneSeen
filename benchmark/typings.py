"""Ways to decide which type each catalogue product is.

belongs(types) gives, per product, how surely it is one of those types (0-1). With `strength` None only certain ones are
searched, as in the app; otherwise every product that may be of the type is, and gains strength x how sure.
"""
from __future__ import annotations

import json
from collections import Counter
from functools import cached_property

import numpy as np

from .data import CatalogueRows
from .namers import _name, overlap
from .parts import part


@part("typing", "brand")
class BrandWords:
    """The shop's category and product name, read with the keywords in product_taxonomy.json.

    first: types whose keywords are tried before all others (the first type that fits wins)."""
    strength = None

    def __init__(self, bench, name: str, first: list[str] = ()):
        self.first, self.types = list(first), None

    def prepare(self, rows: CatalogueRows) -> None:
        if self.types is not None:
            return
        self.types = rows.types
        if self.first:
            from sceneseen.commercial.product_taxonomy import TAXONOMY_PATH, ProductTaxonomy

            data = json.loads(TAXONOMY_PATH.read_text(encoding="utf-8"))
            # only ahead of "shirt": a "Polo T-Shirt" stays a polo and a "Long Sleeve T-Shirt" keeps its sleeves
            order = [t for t in data["type_order"] if t not in self.first]
            at = order.index("shirt")
            tax = ProductTaxonomy({**data, "type_order": order[:at] + self.first + order[at:]})
            items = [rows._items[s] for s in rows.start]
            self.types = np.array([tax.describe_product(i.name, i.product_type).product_type or "" for i in items])

    def belongs(self, types: tuple[str, ...]) -> np.ndarray:
        return np.isin(self.types, list(types)).astype(np.float32)


@part("typing", "mixed")
class BrandAndDetector:
    """The shop's words and what OWLv2 calls the product, weighed.

    OWLv2's answers were saved when the catalogue was cropped (garment_boxes.json), one score per word. Only the words a
    scan is asked about count, so both sides are named in the same way. Every photo has one vote: the best word for the
    box around the product sold. That box was found with the brand's type, so OWLv2 is not fully independent of it."""

    def __init__(self, bench, name: str, brand: str, share: float, strength: float):
        self.words, self.share, self.strength = bench.get("typing", brand), share, strength
        self.votes: list[Counter] | None = None

    def prepare(self, rows: CatalogueRows) -> None:
        self.words.prepare(rows)
        if self.votes is None:
            self.votes = detector_votes(rows)

    @cached_property
    def _shares(self) -> dict[str, np.ndarray]:
        out: dict[str, np.ndarray] = {}
        for i, v in enumerate(self.votes):
            for t, n in v.items():
                out.setdefault(t, np.zeros(len(self.votes), np.float32))[i] = n / sum(v.values())
        return out

    def belongs(self, types: tuple[str, ...]) -> np.ndarray:
        words = self.words.belongs(types)
        seen = sum((self._shares[t] for t in types if t in self._shares), np.zeros(len(words), np.float32))
        voted = np.array([bool(v) for v in self.votes])
        return np.where(voted, self.share * words + (1 - self.share) * seen, words)


_VOTES: dict[str, list[Counter]] = {}


def detector_votes(rows: CatalogueRows) -> list[Counter]:
    """Per product: catalogue type -> how many of its photos OWLv2 names so."""
    if rows.fingerprint in _VOTES:
        return _VOTES[rows.fingerprint]
    from backend.services.wardrobe import GENERIC, WARDROBE

    meaning = {p: _name(rows.tax, w.label, w.category, 1.0).strict[0] for p, w in WARDROBE.items() if p not in GENERIC}
    saved = {s: json.loads((i.brand_dir / "garment_boxes.json").read_text(encoding="utf-8"))["images"]
             for s, i in rows.app.index.indices.items() if i.items}
    votes: list[Counter] = [Counter() for _ in rows.products]
    for (slug, _), it, p in zip(rows._where, rows._items, rows.row_product):
        if it.crop_method not in ("detector", "union") or not it.crop_box:
            continue                                     # the garment sold was not found in this photo
        best = max((d for d in saved[slug].get(it.image_rel, {}).get("dets", [])
                    if d["prompt"] in meaning and overlap(d["box"], it.crop_box) > 0.5),
                   key=lambda d: d["score"], default=None)
        if best:
            votes[p][meaning[best["prompt"]]] += 1
    _VOTES[rows.fingerprint] = votes
    return votes
