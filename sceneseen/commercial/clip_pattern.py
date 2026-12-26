"""A garment's pattern (plain, striped, checked ...), read from the embedding it already has, like its colour.

Two opinions are multiplied: what the model makes of the words ("a photo of a striped garment"), and a small classifier
learned from catalogue photos whose product name states the pattern (backend/train_patterns.py writes it to
models/pattern_reader.json). Without that file, or with another embedding model, the words alone are used.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np

PLAIN = "plain"
WORDS = {PLAIN: ["plain", "solid colour"], "striped": ["striped"], "checked": ["checked", "plaid"], "floral": ["floral"],
         "polka_dot": ["polka dot"], "animal_print": ["leopard print", "animal print"], "camo": ["camouflage"],
         "graphic": ["graphic print", "printed"]}
PATTERNS = list(WORDS)
TEMPLATES = ("a photo of a {} garment", "a {} piece of clothing", "{} clothes")
SHARPNESS = 100.0
SURE = 0.7                 # subtitles over a shirt look a little like a print; that stays below this

# How shops name them. "graphic" is the vaguest: any other pattern in the name wins ("printed floral dress").
NAMES = {"striped": r"\b(pin)?strip(e|es|ed)\b|مقلم", "checked": r"plaid|\bchecks?\b|checked|checkered|gingham|tartan|houndstooth|argyle|كارو",
         "polka_dot": r"polka|\bdots?\b|dotted", "animal_print": r"leopard|zebra|\bsnake|animal print|tiger|cheetah|cow print",
         "camo": r"\bcamo", "floral": r"floral|flowers?\b|paisley|tropical", "graphic": r"graphic|printed|\bprint\b"}
UNCLEAR = re.compile(r"pattern|geometric|abstract|tie.?dye|colou?r.?block|jacquard|embroider|logo")
_NAMES = {k: re.compile(v) for k, v in NAMES.items()}


def named(title: str) -> str | None:
    """The pattern a product's name states; None when it states none or several. A name never says "plain" reliably."""
    found = [k for k, r in _NAMES.items() if r.search(title.lower())]
    if len(found) > 1 and "graphic" in found:
        found.remove("graphic")
    return found[0] if len(found) == 1 else None


def unclear(title: str) -> bool:
    """The name suggests some pattern without saying which."""
    title = title.lower()
    return bool(UNCLEAR.search(title)) or (named(title) is None and any(r.search(title) for r in _NAMES.values()))


class ClipPattern:
    families = PATTERNS

    def __init__(self, encoder, learned: Path | None = None):
        self.encoder, self._text = encoder, None
        self._learned = self._read(learned) if learned else None

    def _read(self, file: Path):
        if not file.is_file():
            return None
        d = json.loads(file.read_text())
        if d["patterns"] != PATTERNS or d["model"] != self.encoder.model_name:
            return None
        return np.array(d["weights"], np.float32), np.array(d["offsets"], np.float32)

    def _prompts(self) -> tuple[np.ndarray, np.ndarray]:
        if self._text is None:
            prompts = [(i, t.format(w)) for i, p in enumerate(PATTERNS) for w in WORDS[p] for t in TEMPLATES]
            self._text = (self.encoder.embed_text([p for _, p in prompts]), np.array([i for i, _ in prompts]))
        return self._text

    def chances(self, vectors: np.ndarray) -> np.ndarray:
        """[image, pattern] chances for unit embeddings, each row adding up to 1."""
        vectors = np.atleast_2d(vectors).astype(np.float32)
        text, family = self._prompts()
        sims = vectors @ text.T
        score = np.stack([sims[:, family == j].max(1) for j in range(len(PATTERNS))], 1) * SHARPNESS
        p = _softmax(score)
        if self._learned:
            weights, offsets = self._learned
            p = np.sqrt(p * _softmax(vectors @ weights.T + offsets))
            p /= p.sum(1, keepdims=True)
        return p


    def sure(self, vector: np.ndarray) -> str | None:
        """The pattern to tell the viewer; None when the garment looks plain or it is not clear enough."""
        p = self.chances(vector / (np.linalg.norm(vector) or 1.0))[0]
        best = int(p.argmax())
        return PATTERNS[best] if p[best] >= SURE and PATTERNS[best] != PLAIN else None


def _softmax(score: np.ndarray) -> np.ndarray:
    p = np.exp(score - score.max(1, keepdims=True))
    return p / p.sum(1, keepdims=True)
