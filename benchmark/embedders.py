"""Models that turn an image into a vector."""
from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from . import cache
from .data import CACHE, CatalogueRows, Garment
from .parts import part


def _open(file: Path) -> Image.Image:
    with Image.open(file) as im:
        return im.convert("RGB")


class Embedder:
    """Subclasses give `identity` (what the cache depends on) and `embed`."""
    identity: dict = {}

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        raise NotImplementedError

    def garments(self, items: list[Garment]) -> np.ndarray:
        k = cache.key(**self.identity, inputs=[g.id for g in items])
        return cache.vectors(CACHE / "garments", k, items, lambda gs: self.embed([g.image() for g in gs]))

    def catalogue(self, rows: CatalogueRows, say=print) -> np.ndarray:
        k = cache.key(**self.identity, inputs=rows.fingerprint)

        def embed(files: list[Path]) -> np.ndarray:
            out = []
            with ThreadPoolExecutor(4) as pool:                  # reading photos while the model works
                batches = [files[i:i + 64] for i in range(0, len(files), 64)]
                ahead = [pool.submit(lambda b: [_open(f) for f in b], b) for b in batches[:3]]
                for n in range(len(batches)):
                    images = ahead.pop(0).result()
                    if n + 3 < len(batches):
                        ahead.append(pool.submit(lambda b: [_open(f) for f in b], batches[n + 3]))
                    out.append(self.embed(images))
            return np.vstack(out)
        return cache.vectors(CACHE / "catalogue", k, rows.files, embed, say)

    def milliseconds(self, items: list[Garment], n: int = 20) -> float:
        images = [g.image() for g in items[:n]]
        self.embed(images[:1])
        times = []
        for im in images:
            t = time.perf_counter()
            self.embed([im])
            times.append(time.perf_counter() - t)
        return round(1000 * float(np.median(times)), 1)


@part("embedder", "open_clip")
class OpenClip(Embedder):
    """Any OpenCLIP model. catalogue = "app": reuse the embeddings the app already has instead of making them."""

    def __init__(self, bench, name: str, model: str = "", pretrained: str = "", catalogue: str = "",
                 repo: str = "", files: list[str] = (), revision: str = ""):
        """model: an OpenCLIP name, or leave it out and give repo + files + revision to pin a Hugging Face model."""
        from sceneseen.commercial.matching import ClipEncoder

        from .fetch import fetch, folder

        self.name, self.reuse = name, catalogue == "app"
        self._get = (lambda: fetch(repo, list(files), revision)) if repo else None
        self.encoder = ClipEncoder(f"local-dir:{folder(repo, revision)}" if repo else model, pretrained)
        self.identity = {"model": repo or model, "pretrained": pretrained, "revision": revision}

    def load(self):
        if self._get:                                # only when needed: cached answers need no model
            self._get()
            self._get = None
        return self.encoder

    def embed(self, images):
        return self.load().embed(images)

    def catalogue(self, rows, say=print):
        if not self.reuse:
            return super().catalogue(rows, say)
        if (rows.cfg.model, rows.cfg.pretrained) != (self.encoder.model_name, self.encoder.pretrained):
            raise ValueError(f"embedder '{self.name}' says catalogue = \"app\", but the app uses {rows.cfg.model}")
        return rows.app_vectors()


def adjustment(photos: np.ndarray, same: np.ndarray, softness: float) -> np.ndarray:
    """A matrix that shrinks the directions in which photos of one product differ (pose, model, background).

    same: photos with the same number show the same product in the same colour. Learned from the catalogue only."""
    _, group, count = np.unique(same, return_inverse=True, return_counts=True)
    mean = np.zeros((len(count), photos.shape[1]))
    np.add.at(mean, group, photos)
    mean /= count[:, None]
    many = count[group] > 1
    n = count[group][many]
    apart = (photos - mean[group])[many] * np.sqrt(n / (n - 1))[:, None]
    spread = apart.T @ apart / len(apart)
    size, way = np.linalg.eigh(spread)
    return (way * (size + softness * np.trace(spread) / len(spread)) ** -0.5) @ way.T


def _unit(x: np.ndarray) -> np.ndarray:
    return (x / np.linalg.norm(x, axis=1, keepdims=True)).astype(np.float32)


@part("embedder", "adjusted")
class Adjusted:
    """Another embedder, with what changes between two photos of the same product turned down. No new model.

    amount: 1 = only the adjusted scores, 0.5 = half adjusted, half the embedder's own."""

    def __init__(self, bench, name: str, of: str, softness: float = 3.0, amount: float = 1.0):
        self.of, self.softness, self.amount = bench.get("embedder", of), softness, amount

    def scores(self, items: list[Garment], rows: CatalogueRows) -> tuple[np.ndarray, np.ndarray]:
        from sceneseen.commercial.clip_colour import ClipColour

        from .words import level

        scans, photos = self.of.garments(items), self.of.catalogue(rows)
        colours = [c for c, _ in ClipColour(self.of.load()).read(photos)]
        same = np.unique([f"{p}|{c}" for p, c in zip(rows.row_product, colours)], return_inverse=True)[1]
        w = adjustment(photos.astype(np.float64), same, self.softness)
        plain, _ = rows.similarity(scans, photos)
        score, best = rows.similarity(_unit(scans @ w), _unit(photos @ w))
        mixed = self.amount * level(score, plain) + (1 - self.amount) * level(plain, plain)
        # Back to the spread of the plain scores, so that the colour nudge weighs the same.
        return (plain.mean(1, keepdims=True) + level(mixed, plain)).astype(np.float32), best

    def milliseconds(self, items: list[Garment], n: int = 20) -> float:
        return self.of.milliseconds(items, n)
