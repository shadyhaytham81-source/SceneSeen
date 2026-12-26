"""Matcher: detected item -> labelled products (FR6-FR8).

services/catalogue.py replaces candidates() with the real catalogue search.

The labelling rules are final: same category only, Exact only when an approved
VerifiedItem exists for the scan's episode, nothing below the cutoff. The search itself is
a brute-force cosine over the in-memory store; milestone 3 moves it into a pgvector query.
"""
from __future__ import annotations

import numpy as np

from sceneseen.commercial.clip_pattern import PLAIN, named

from ..schemas import DetectedItem, MatchLabel, MatchResult, Product
from ..store import NO_MATCH, Store  # noqa: F401  (NO_MATCH is imported from here)


class Matcher:
    def __init__(self, store: Store, cutoff: float = 0.25, k: int = 5):
        self.store, self.cutoff, self.k = store, cutoff, k

    def candidates(self, item: DetectedItem, vector: np.ndarray, brand_id: str | None = None) -> list[tuple[Product, float]]:
        out = []
        for pid, p in self.store.products.items():
            if p.category != item.category or pid not in self.store.product_vectors or (brand_id and p.brand_id != brand_id):
                continue
            out.append((p, float(vector @ self.store.product_vectors[pid])))
        return sorted(out, key=lambda t: t[1], reverse=True)

    def chosen_candidates(self, item: DetectedItem, vector: np.ndarray, product_type: str | None,
                          colour: str | None, pattern: str | None = None) -> list[tuple[Product, float]]:
        """Like candidates(), but only what the viewer chose (None: the detected type / any colour / any pattern)."""
        wanted = product_type or item.category
        out = [(p, float(vector @ self.store.product_vectors[pid])) for pid, p in self.store.products.items()
               if p.category == wanted and pid in self.store.product_vectors and (not colour or p.colour == colour)
               and (not pattern or (named(p.title) or PLAIN) == pattern)]
        return sorted(out, key=lambda t: t[1], reverse=True)

    def examples(self, item: DetectedItem, vector: np.ndarray, product_type: str) -> list[Product]:
        """Products that could stand for a type in the quick question, best first."""
        found = item.colour and self.chosen_candidates(item, vector, product_type, item.colour)
        return [p for p, _ in (found or self.chosen_candidates(item, vector, product_type, None))[: self.k]]

    def find_similar(self, item: DetectedItem, vector: np.ndarray, episode_id: str | None = None) -> list[MatchResult]:
        return self._label(self.candidates(item, vector), episode_id)

    def find_chosen(self, item: DetectedItem, vector: np.ndarray, product_type: str | None, colour: str | None,
                    episode_id: str | None = None, pattern: str | None = None) -> list[MatchResult]:
        """Tap to fix: only products of the type, colour and pattern the viewer chose."""
        return self._label(self.chosen_candidates(item, vector, product_type, colour, pattern), episode_id)

    def _label(self, candidates: list[tuple[Product, float]], episode_id: str | None) -> list[MatchResult]:
        exact_ids = self.store.approved_products(episode_id)
        kept = [(p, s) for p, s in candidates if s >= self.cutoff or p.id in exact_ids]
        # confirmed products first; otherwise keep the order candidates() ranked them in
        kept.sort(key=lambda t: t[0].id not in exact_ids)
        results = []
        for rank, (p, s) in enumerate(kept[: self.k], start=1):
            label = MatchLabel.exact if p.id in exact_ids else MatchLabel.similar
            m = MatchResult(rank=rank, similarity=round(s, 4), label=label, product=p, link="")
            m.link = f"/r/{m.id}?product={p.id}"      # the product still opens if the match is no longer stored
            results.append(m)
        return results
