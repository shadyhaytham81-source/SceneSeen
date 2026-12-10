"""Embedder: image -> unit vector.

Embedder        a deterministic vector from the image bytes: equal images match, no model needed (tests, stub mode)
ClipEmbedder    OpenCLIP, the same encoder, padding and preprocessing as the catalogue index
"""
from __future__ import annotations

import hashlib

import numpy as np

from ..schemas import DetectedItem

DIM = 768                                  # Marqo-FashionSigLIP; Supabase's vector columns match it


class Embedder:
    dim = DIM

    def embed(self, image: bytes) -> np.ndarray:
        seed = int.from_bytes(hashlib.sha256(image).digest()[:8], "little")
        v = np.random.default_rng(seed).standard_normal(self.dim).astype(np.float32)
        return v / np.linalg.norm(v)

    def embed_items(self, image: bytes, items: list[DetectedItem]) -> list[np.ndarray]:
        """One vector per detected item."""
        return [self.embed(image) for _ in items]


class ClipEmbedder(Embedder):
    def __init__(self):
        from sceneseen.commercial.matching import ClipEncoder
        from sceneseen.config import load_config

        cfg = load_config().catalogue
        self.pad = cfg.crop_pad
        self.encoder = ClipEncoder(cfg.model, cfg.pretrained, cfg.device)

    def load(self) -> None:
        self.encoder.load()

    def embed(self, image: bytes) -> np.ndarray:
        from .imaging import decode

        return self.encoder.embed([decode(image)])[0]

    def embed_items(self, image: bytes, items: list[DetectedItem]) -> list[np.ndarray]:
        from sceneseen.commercial.garment_crop import crop_fraction, pad_box

        from .imaging import decode

        if not items:
            return []
        im = decode(image)
        boxes = [[i.box.x, i.box.y, i.box.x + i.box.w, i.box.y + i.box.h] for i in items]
        return list(self.encoder.embed([crop_fraction(im, pad_box(b, self.pad)) for b in boxes]))
