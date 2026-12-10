"""The brand catalogues built by scraper/ and `python -m sceneseen match-catalogue`, as API products.

CatalogueMatcher answers with the same ranking as the studio (type filter, then visual similarity, then colour).
With Supabase connected the search runs there (shared_catalogue.py) and these files are only the backup.
Products keep the same id across restarts, so saved items and links stay valid.
"""
from __future__ import annotations

import json
import logging
from pathlib import Path

import httpx
import numpy as np

from ..schemas import Brand, DetectedItem, Product
from ..store import Store
from . import shared_catalogue
from .matcher import Matcher

IMAGE_TYPES = (".jpg", ".jpeg", ".png", ".webp", ".gif")
log = logging.getLogger("sceneseen.backend.catalogue")


def media_url(brand_slug: str, image_rel: str) -> str:
    from urllib.parse import quote

    return f"/media/{quote(brand_slug)}/{quote(image_rel)}"


class Catalogue:
    def __init__(self, store: Store, weights_file: Path | None = None):
        from sceneseen.commercial.matching import MultiBrandCatalogue
        from sceneseen.config import load_config

        self.cfg = load_config().catalogue
        self.store = store
        self.index = MultiBrandCatalogue(image_mode=self.cfg.image_mode)
        self.index.discover_and_load()
        self.rows: dict[str, list[tuple[str, int]]] = {}         # product id -> [(brand slug, index row)]
        self.images: dict[str, list[str]] = {}
        self.weights = self._load_weights(weights_file)
        self.type_check = None                                    # set by deps.py: CLIP's second opinion on types
        self._fill_store()

    def _load_weights(self, file: Path | None) -> np.ndarray | None:
        """What viewers' ratings taught us (backend/train_matcher.py); None = plain cosine similarity."""
        if not file or not file.is_file():
            return None
        d = json.loads(file.read_text())
        if (d["model"], d["pretrained"]) != (self.cfg.model, self.cfg.pretrained):
            log.warning("%s was trained for another embedding model and is ignored", file.name)
            return None
        return np.array(d["weights"], dtype=np.float32)

    def closest_photo(self, product_id: str, vector: np.ndarray) -> np.ndarray:
        """The embedding of the product's photo that looks most like `vector`."""
        photos = np.stack([self.index.indices[s].embeddings[r] for s, r in self.rows[product_id]])
        return photos[int(np.argmax(photos @ vector))]

    def _fill_store(self) -> None:
        for slug, idx in self.index.indices.items():
            if not idx.items:
                log.warning("brand '%s' has no embeddings yet and is skipped", slug)
                continue
            self.store.brands[slug] = Brand(id=slug, name=idx.items[0].brand)
            for row, (it, info) in enumerate(zip(idx.items, idx.infos())):
                if info.kids:                                                # not offered yet (see product_taxonomy.json)
                    continue
                pid = self.product_id(slug, it.product_id)
                self.rows.setdefault(pid, []).append((slug, row))
                photo = it.image_url or media_url(slug, it.image_rel)      # the brand's own website, when known
                self.images.setdefault(pid, []).append(photo)
                if pid not in self.store.products:
                    self.store.products[pid] = Product(
                        id=pid, brand_id=slug, brand_name=it.brand, title=it.name, price=it.price,
                        category=info.product_type or "other", product_url=it.url,
                        image_url=photo, colour=info.colors[0] if info.colors else None)
        log.info("catalogue: %d products from %d brands", len(self.rows), len(self.store.brands))

    @staticmethod
    def product_id(slug: str, source_id: str) -> str:
        return f"{slug}-{source_id}"

    def image_file(self, slug: str, rel: str) -> Path | None:
        """The file behind a media URL; None for anything that is not a catalogue photo."""
        idx = self.index.indices.get(slug)
        if idx is None:
            return None
        root = (idx.brand_dir / "images").resolve()
        f = (root / rel).resolve()
        return f if f.is_relative_to(root) and f.is_file() and f.suffix.lower() in IMAGE_TYPES else None

    def search(self, vector: np.ndarray, item: DetectedItem, k: int) -> list[tuple[Product, float]]:
        from sceneseen.commercial.product_taxonomy import load_taxonomy

        q = load_taxonomy().detection_query(item.label or item.category, item.category, item.colour)
        c = self.cfg
        bonus = load_taxonomy().type_bonus(q, c.type_bonus) if c.type_bonus > 0 or c.type_check > 0 else None
        if bonus and c.type_check > 0 and self.type_check:
            from sceneseen.commercial.type_check import combined_bonus

            bonus = combined_bonus(bonus, self.type_check.probabilities(vector, list(bonus)), c.type_check)
        if self.weights is not None:
            vector = vector * self.weights
        colours = {"same": c.color_same, "near": c.color_near, "different": c.color_different,
                   "different_multicolor": c.color_different_multicolor}
        colours = {k: v * c.app_colour_scale for k, v in colours.items()}
        category = lambda pid: self.store.products[pid].category if pid in self.store.products else None
        rows = self._shared(shared_catalogue.search, vector, q, k, colours, item.colour_confidence, bonus, category)
        if rows is not None:
            return [(self.store.products[r["product_id"]].model_copy(update={"image_url": r["image_url"]}), r["similarity"])
                    for r in rows if r["product_id"] in self.store.products]       # uploaded after we started: next restart
        r = self.index.rank(vector, q, k, color_weights=colours, color_confidence=item.colour_confidence,
                            aggregate=c.aggregate, type_bonus=bonus)
        out = []
        for m in r["candidates"]:
            p = self.store.products[self.product_id(m.brand_slug, m.product_id)]
            # show the photo that looked closest, not the product's first photo
            out.append((p.model_copy(update={"image_url": m.best_image_url or media_url(m.brand_slug, m.best_image_rel)}), float(m.similarity)))
        return out

    def _shared(self, ask, *args):
        """What Supabase answers; None when it is off or unreachable, and the files here have to do."""
        if not self.store.db:
            return None
        try:
            return ask(self.store.db, *args)
        except httpx.HTTPError as e:
            log.warning("Supabase search failed, using this computer's catalogue: %s", e)
            return None

    def photos(self, product_id: str) -> list[str]:
        shared = self._shared(shared_catalogue.photos, product_id)
        return [p["image_url"] for p in shared] if shared else self.images.get(product_id, [])

    def similar(self, product_id: str, k: int) -> list[Product]:
        """Other products of the same type that look most like this one (FR12)."""
        rows, product = self.rows.get(product_id), self.store.products.get(product_id)
        ids = self._shared(shared_catalogue.similar, product_id, product.category, k) if product else None
        if ids is not None:
            return [self.store.products[i] for i in ids if i in self.store.products]
        if not rows or not product:
            return []
        mean = np.mean([self.index.indices[s].embeddings[r] for s, r in rows], axis=0)
        mean /= np.linalg.norm(mean)
        best: dict[str, float] = {}
        for slug, idx in self.index.indices.items():
            if not idx.items:
                continue
            sims = idx.embeddings @ mean
            for row, info in enumerate(idx.infos()):
                pid = self.product_id(slug, idx.items[row].product_id)
                if pid != product_id and not info.kids and (info.product_type or "other") == product.category:
                    best[pid] = max(best.get(pid, -1.0), float(sims[row]))
        return [self.store.products[p] for p in sorted(best, key=lambda p: -best[p])[:k]]


class CatalogueMatcher(Matcher):
    """Matcher's labelling rules (Exact / Similar / cutoff) on top of the catalogue's own search."""

    def __init__(self, store: Store, catalogue: Catalogue, cutoff: float, k: int):
        super().__init__(store, cutoff, k)
        self.catalogue = catalogue

    def candidates(self, item: DetectedItem, vector: np.ndarray, brand_id: str | None = None):
        return self.catalogue.search(vector, item, self.k * 2)
