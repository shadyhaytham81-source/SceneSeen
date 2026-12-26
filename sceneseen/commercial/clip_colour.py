"""A garment's colour family, read by CLIP from the embedding it already has.

Pixel rules (attributes.py) name the colour of every pixel and vote; on product photos with names that state the
colour they were right about half the time (greens called blue or brown, pinks called red). CLIP compares the
embedding with "a photo of a green garment" and so on and was right 75 % of the time on the same 700 photos
(88 % when it was at least 90 % sure). It needs no extra image work: catalogue photos and scan crops are embedded
anyway.
"""
from __future__ import annotations

import numpy as np

SYNONYMS = {"grey": ["grey", "gray"], "beige": ["beige", "cream"], "purple": ["purple", "lilac"],
            "green": ["green", "olive green"], "blue": ["blue", "navy blue"], "red": ["red", "burgundy"]}
TEMPLATES = ("a photo of a {} garment", "a {} piece of clothing", "{} clothes")
SHARPNESS = 100.0


class ClipColour:
    def __init__(self, encoder, families: list[str] | None = None):
        """encoder: matching.ClipEncoder; families: the taxonomy's colour families (default: all of them)."""
        from .product_taxonomy import load_taxonomy

        self.encoder = encoder
        self.families = families or list(load_taxonomy().data["colors"])
        self._text = None

    def _prompts(self) -> tuple[np.ndarray, np.ndarray]:
        if self._text is None:
            prompts = [(i, tpl.format(s)) for i, f in enumerate(self.families) for s in SYNONYMS.get(f, [f])
                       for tpl in TEMPLATES]
            self._text = (self.encoder.embed_text([p for _, p in prompts]), np.array([i for i, _ in prompts]))
        return self._text

    def read(self, vectors: np.ndarray) -> list[tuple[str, float]]:
        """(colour family, how sure 0-1) for each unit CLIP image embedding (rows of `vectors`)."""
        vectors = np.atleast_2d(vectors)
        if not len(vectors):
            return []
        p = self.chances(vectors)
        best = p.argmax(1)
        return [(self.families[b], float(p[i, b])) for i, b in enumerate(best)]

    def chances(self, vectors: np.ndarray) -> np.ndarray:
        """[image, colour family] chances, each row adding up to 1."""
        text, family = self._prompts()
        sims = vectors @ text.T
        score = np.stack([sims[:, family == j].max(1) for j in range(len(self.families))], axis=1) * SHARPNESS
        p = np.exp(score - score.max(1, keepdims=True))
        return p / p.sum(1, keepdims=True)
