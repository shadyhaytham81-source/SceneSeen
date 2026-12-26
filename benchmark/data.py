"""The labelled garments and the catalogue, as arrays every combination shares.

Garments come from data/fiftyone/ (scans.json, crops/, embeddings.npy): a frozen copy, so two runs a week apart
measure the same thing. Only crops were saved, not whole photos: a detector is judged here on NAMING the garment in the
crop, not on finding every garment in a photo.
"""
from __future__ import annotations

import hashlib
import json
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SCANS = ROOT / "data" / "fiftyone"
CACHE = ROOT / "data" / "benchmark"
LABELS = CACHE / "labels.json"            # newer labels and ratings: python -m benchmark labels
SAME_SCENE = 0.95                         # crops this alike are the same scene photographed twice


@dataclass
class Garment:
    id: str
    file: Path
    inner: list[float]                    # the detected box inside the crop (which has padding), as fractions
    slot: str                             # top, bottom, bag ...
    label: str                            # what the app's detector called it
    category: str | None
    score: float
    true_type: str
    true_colour: str
    group: int = 0                        # garments of one scene share a group
    ratings: list[tuple[str, int]] = field(default_factory=list)      # (product, 0 no / 1 mid / 2 yes)

    def image(self) -> Image.Image:
        with Image.open(self.file) as im:
            return im.convert("RGB")


def groups_of(scans: list[str], vectors: np.ndarray, alike: float = SAME_SCENE) -> list[int]:
    """Garments of the same scan, or that look the same, get the same number."""
    parent = list(range(len(scans)))

    def root(x: int) -> int:
        while parent[x] != x:
            x = parent[x]
        return x
    sims = vectors @ vectors.T
    for i in range(len(scans)):
        for j in range(i):
            if scans[i] == scans[j] or sims[i, j] > alike:
                parent[root(i)] = root(j)
    return [root(i) for i in range(len(scans))]


def garments(product_ids: dict[str, list[str]] | None = None) -> list[Garment]:
    """The garments a person labelled. product_ids: product name -> ids, to attach the Yes / Mid / No ratings."""
    from backend.routes.label import PATTERNS
    from backend.services.feedback import PAD
    from backend.services.wardrobe import WARDROBE
    from sceneseen.commercial.garment_crop import pad_box

    if not (SCANS / "scans.json").exists():
        raise SystemExit(f"{SCANS}/scans.json is missing: export the labelled scans first.")
    rows = json.loads((SCANS / "scans.json").read_text(encoding="utf-8"))
    vectors = np.load(SCANS / "embeddings.npy").astype(np.float32)
    vectors /= np.linalg.norm(vectors, axis=1, keepdims=True)
    group = groups_of([r["scan"] for r in rows], vectors)
    newer = json.loads(LABELS.read_text(encoding="utf-8")) if LABELS.exists() else {"labels": {}, "ratings": []}
    reasoned: dict[str, list[tuple[str, int]]] = defaultdict(list)
    for c in newer["ratings"]:
        if c["verdict"] and c.get("contributor") != "Claude":       # only people's ratings are scored
            reasoned[c["item_id"]].append((c["product_id"], {"no": 0, "mid": 1, "yes": 2}[c["verdict"]]))
    worn = {w.label.lower(): w for w in reversed(WARDROBE.values())}
    out = []
    for r, g in zip(rows, group):
        now = newer["labels"].get(r["id"])
        if now:
            r = {**r, "true_type": None if now["skip"] else now["type"], "true_colour": now["colour"]}
        if not r["true_type"]:
            continue
        w = worn.get(r["name"])
        b, p = r["box"], pad_box(r["box"], PAD)
        pw, ph = (p[2] - p[0]) or 1.0, (p[3] - p[1]) or 1.0
        rated = []
        for s in r["shown"]:
            ids = (product_ids or {}).get(s["name"], [])
            if s["verdict"] and len(ids) == 1:           # two products with one name: we cannot tell which was rated
                rated.append((ids[0], {"no": 0, "mid": 1, "yes": 2}[s["verdict"]]))
        again = {p for p, _ in reasoned[r["id"]]}            # a rating with reasons replaces the quick tap
        rated = [x for x in rated if x[0] not in again] + reasoned[r["id"]]
        out.append(Garment(
            r["id"], SCANS / "crops" / f"{r['id']}.jpg",
            [(b[0] - p[0]) / pw, (b[1] - p[1]) / ph, (b[2] - p[0]) / pw, (b[3] - p[1]) / ph],
            r["slot"], w.label if w else r["name"], w.category if w else None, r["conf"], r["true_type"],
            "multi" if r["true_colour"] in PATTERNS else r["true_colour"], g, rated))
    return out


def raters() -> tuple[list, list]:
    """(garment id, product id, 0 no / 1 mid / 2 yes) with reasons given: by people, and by Claude."""
    out: tuple[list, list] = ([], [])
    for c in json.loads(LABELS.read_text(encoding="utf-8"))["ratings"] if LABELS.exists() else []:
        if c["verdict"]:
            out[c.get("contributor") == "Claude"].append((c["item_id"], c["product_id"], {"no": 0, "mid": 1, "yes": 2}[c["verdict"]]))
    return out


class CatalogueRows:
    """Every catalogue photo as one row, products in order. The same products and colours the app ranks."""

    def __init__(self):
        from backend.eval_scans import Evaluator
        from backend.services.catalogue import Catalogue
        from backend.store import Store
        from sceneseen.commercial.product_taxonomy import load_taxonomy

        self.app = Catalogue(Store(), None)
        self.cfg, self.tax = self.app.cfg, load_taxonomy()
        colours = Evaluator._product_colours(SimpleNamespace(catalogue=self.app))
        rows = []
        for slug, idx in self.app.index.indices.items():
            for n, (it, info) in enumerate(zip(idx.items, idx.infos())):
                if not info.kids:
                    rows.append((f"{slug}-{it.product_id}", slug, n, idx, it, info))
        rows.sort(key=lambda r: r[0])                                    # stable: a product's photos keep their order
        self.files = [r[3].brand_dir / r[4].crop_path for r in rows]
        self._where = [(r[1], r[2]) for r in rows]
        self._infos, self._items = [r[5] for r in rows], [r[4] for r in rows]
        keys = np.array([r[0] for r in rows])
        self.products, self.start, self.row_product = np.unique(keys, return_index=True, return_inverse=True)
        self.position = {p: i for i, p in enumerate(self.products)}
        self.types = np.array([self._infos[s].product_type or "" for s in self.start])
        self.colours = [colours.get((rows[s][1], rows[s][4].product_id), set()) for s in self.start]
        self.names = [rows[s][4].name for s in self.start]
        by_name: dict[str, list[str]] = defaultdict(list)
        for p, n in zip(self.products, self.names):
            by_name[n].append(str(p))
        self.ids_by_name = dict(by_name)
        self.fingerprint = hashlib.sha1("\n".join(
            f"{r[0]} {r[4].crop_path} {r[4].image_mtime_ns} {r[4].crop_box}" for r in rows).encode()).hexdigest()[:12]

    def app_vectors(self) -> np.ndarray:
        """The embeddings the app already has (made with the model in config/default.toml)."""
        return np.stack([self.app.index.indices[s].embeddings[n] for s, n in self._where]).astype(np.float32)

    def similarity(self, queries: np.ndarray, vectors: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """[garment, product] score (mean of the product's two closest photos) and the row of its closest photo."""
        score = np.empty((len(queries), len(self.products)), np.float32)
        best = np.empty_like(score, dtype=np.int64)
        everywhere = np.arange(len(vectors))
        for i, q in enumerate(queries):
            s = vectors @ q
            top = np.maximum.reduceat(s, self.start)
            row = np.minimum.reduceat(np.where(s == top[self.row_product], everywhere, len(s)), self.start)
            rest = s.copy()
            rest[row] = -np.inf
            second = np.maximum.reduceat(rest, self.start)
            score[i] = np.where(np.isfinite(second), (top + np.where(np.isfinite(second), second, 0)) / 2, top)
            best[i] = row
        return score, best

    @lru_cache(maxsize=64)
    def colour_moves(self, colour: str | None) -> np.ndarray:
        """Per photo row: how much this detected colour moves its product (same rules as matching.rank)."""
        from sceneseen.commercial.product_taxonomy import ProductInfo

        out = np.zeros(len(self._items), np.float32)
        if not colour:
            return out
        c = self.cfg
        weight = {"same": c.color_same, "near": c.color_near, "different": c.color_different, "unknown": 0.0}
        for i, (it, info) in enumerate(zip(self._items, self._infos)):
            if info.colors:
                rel = self.tax.color_relation(colour, info)
                out[i] = c.color_different_multicolor if rel == "different" and info.multicolor else weight[rel]
            elif it.crop_color and it.crop_method in ("detector", "union"):
                out[i] = 0.5 * weight[self.tax.color_relation(colour, ProductInfo(None, None, (it.crop_color,)))]
        return out


def type_counts(items: list[Garment]) -> Counter:
    return Counter(g.true_type for g in items)
