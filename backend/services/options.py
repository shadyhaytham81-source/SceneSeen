"""The quick question while results settle: "Pick the closest one".

Three opinions on what a garment is are averaged: the detector's word, the types of the catalogue photos that look most
like it, and the model's own reading of the picture (sceneseen/commercial/type_check.py). The likeliest types become the
choices. When one type is far ahead there is nothing to ask. How often that is right: python -m backend.eval_question.
"""
from __future__ import annotations

import numpy as np

from ..schemas import DetectedItem
from .choices import guess, wearable_types

CHOICES = 3
SURE = 0.7                       # one type at least this likely: don't ask
WORTH_SHOWING = 0.02             # a type less likely than this is not a real choice
NEIGHBOURS = 40
FLOOR = 0.01
WORN_TOGETHER = ({"tops", "outerwear", "upper_layers"}, {"trousers", "shorts", "skirts_dresses", "one_piece"})   # easily confused
NEVER_ASK = {"accessories", "socks"}          # a necklace is not a watch: nothing to choose between


class TypeOpinion:
    def __init__(self, catalogue):
        from sceneseen.commercial.product_taxonomy import load_taxonomy

        self.catalogue, self.tax = catalogue, load_taxonomy()
        vectors, types = [], []
        for idx in catalogue.index.indices.values():
            for vec, info in zip(idx.embeddings if idx.items else [], idx.infos() if idx.items else []):
                if info.product_type and not info.kids:
                    vectors.append(vec)
                    types.append(info.product_type)
        self.vectors = np.asarray(vectors, np.float32)
        self.types = np.array(types, object)
        self.common = {t: float((self.types == t).sum()) ** 0.5 for t in set(types)}

    def load(self) -> None:
        """Encode every type's name once, so the first question is as quick as the rest."""
        if self.catalogue.type_check and len(self.vectors):
            self.catalogue.type_check.probabilities(self.vectors[0], wearable_types())

    def chances(self, item: DetectedItem, vector: np.ndarray) -> dict[str, float]:
        """type -> chance, likeliest first, among the types worn on the same part of the body."""
        first = guess(item).types
        if not first or not len(self.vectors):
            return {t: 1.0 / len(first) for t in first}
        parts = {self.tax.types[t]["umbrella"] for t in first}
        if parts <= NEVER_ASK:
            return {first[0]: 1.0}
        parts |= {u for group in WORN_TOGETHER if group & {self.tax.types[first[0]]["umbrella"]} for u in group}
        types = [t for t in wearable_types() if t in first or (t in self.common and self.tax.types[t]["umbrella"] in parts)]
        unit = np.asarray(vector, np.float32) / (np.linalg.norm(vector) or 1.0)
        said = np.array([(1.0 / (1 + first.index(t))) if t in first else FLOOR for t in types])
        opinions = [said, self._neighbours(unit, types)]
        if self.catalogue.type_check:
            read = self.catalogue.type_check.probabilities(unit, types)
            opinions.append(np.array([read[t] for t in types]) + FLOOR)
        p = np.exp(np.mean([np.log(o / o.sum()) for o in opinions], 0))
        order = np.argsort(-p)
        return {types[i]: float(p[i] / p.sum()) for i in order}

    def _neighbours(self, unit: np.ndarray, types: list[str]) -> np.ndarray:
        inside = np.isin(self.types, types)
        sims = np.where(inside, self.vectors @ unit, -1.0)
        near = np.argpartition(-sims, NEIGHBOURS)[:NEIGHBOURS] if len(sims) > NEIGHBOURS else np.arange(len(sims))
        out, best = dict.fromkeys(types, FLOOR), sims[near].max()
        for i in near:
            if inside[i]:
                out[self.types[i]] += float(np.exp(30 * (sims[i] - best))) / self.common[self.types[i]]
        return np.array([out[t] for t in types])


def to_ask(chances: dict[str, float]) -> list[str]:
    """The types to offer; empty when the garment is clear."""
    if not chances or max(chances.values()) >= SURE:
        return []
    out = [t for t, p in chances.items() if p >= WORTH_SHOWING][:CHOICES]
    return out if len(out) > 1 else []
