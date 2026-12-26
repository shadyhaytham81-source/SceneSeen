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

EXAMPLES = 120                    # products of a type looked through for one in the right colour
SAME_COLOUR = 0.7                 # photos whose colour fits at least this share as well as the best one are equal
PATTERN_WEIGHT = 0.1              # how much the same pattern may lift a product; measured with backend/eval_patterns.py
MORE = 5                          # times as many products are looked at, for the pattern to re-order
WRONG_PATTERN = 0.25              # a photo in the right colour with the wrong pattern counts this much
PATTERN_POOL = 1000               # products looked through when only one pattern is wanted
PLAIN_THINGS = {"accessories", "home"}      # jewellery has no pattern to compare
IMAGE_TYPES = (".jpg", ".jpeg", ".png", ".webp", ".gif")
log = logging.getLogger("sceneseen.backend.catalogue")


def media_url(brand_slug: str, image_rel: str) -> str:
    from urllib.parse import quote

    return f"/media/{quote(brand_slug)}/{quote(image_rel)}"


class Catalogue:
    pattern_reader = None             # set by deps.py: names the pattern in a photo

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
        self.colour_reader = None                                 # set by deps.py: names the colour in a photo
        self._photo_colours: dict[tuple[str, str], str | None] = {}
        self._photo_chances: dict[str, np.ndarray] = {}
        self._photo_patterns: dict[str, np.ndarray] = {}
        self._beside: np.ndarray | None = None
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

    def photos_like(self, product_id: str, vector: np.ndarray) -> list[str]:
        """The product's photos, best first: the first is the photo a scan shows.

        Photos in the colour nearest to the garment's come before the others, whatever the pose, because many products
        are sold in several colours. Within each group the photo that looks most like the garment comes first."""
        if product_id not in self.rows:
            return []
        likeness = self._embeddings(product_id) @ vector
        near = self._colour_fit(product_id, self._wanted(vector, None))
        right = near >= SAME_COLOUR * near.max()
        return [self.images[product_id][i] for i in np.lexsort((-likeness, ~right))]

    def _embeddings(self, product_id: str) -> np.ndarray:
        return np.stack([self.index.indices[s].embeddings[r] for s, r in self.rows[product_id]])

    def _wanted(self, vector: np.ndarray, colour: str | None, pattern: str | None = None) -> tuple[np.ndarray, np.ndarray | None] | None:
        """(how much each colour is wanted, how much each pattern). None: colours cannot be read."""
        colours = self._wanted_colours(vector, colour)
        return None if colours is None else (colours, self._wanted_patterns(vector, pattern))

    def _wanted_patterns(self, vector: np.ndarray, pattern: str | None) -> np.ndarray | None:
        if self.pattern_reader is None:
            return None
        names = self.pattern_reader.families
        if pattern in names:
            return np.eye(len(names))[names.index(pattern)]
        return self.pattern_reader.chances(vector / np.linalg.norm(vector))[0]

    def _wanted_colours(self, vector: np.ndarray, colour: str | None) -> np.ndarray | None:
        """How much each colour is wanted: the viewer's choice, else what the garment looks like. Colours next to it
        count a little, so a scan nobody sells in orange gets red before black."""
        if self.colour_reader is None:
            return None
        names = self.colour_reader.families
        if self._beside is None:
            from sceneseen.commercial.product_taxonomy import load_taxonomy

            near = load_taxonomy().near_colors
            self._beside = np.array([[1.0 if a == b else 0.25 if b in near.get(a, []) or a in near.get(b, []) else 0.0
                                      for b in names] for a in names])
        have = np.eye(len(names))[names.index(colour)] if colour in names else self.colour_reader.chances((vector / np.linalg.norm(vector))[None])[0]
        return have @ self._beside

    def _patterns_of(self, product_id: str) -> np.ndarray:
        """[photo, pattern] chances. A close-up or an odd angle misleads, so the other photos and the name count too."""
        if product_id not in self._photo_patterns:
            from sceneseen.commercial.clip_pattern import named

            p = self.pattern_reader.chances(self._embeddings(product_id))
            p = 0.5 * p + 0.5 * p.mean(0)
            said = named(self.store.products[product_id].title)
            if said:
                p = 0.4 * p + 0.6 * np.eye(p.shape[1])[self.pattern_reader.families.index(said)]
            self._photo_patterns[product_id] = p
        return self._photo_patterns[product_id]

    def _colour_fit(self, product_id: str, wanted) -> np.ndarray:
        """How well the colour, and the pattern, in each of the product's photos fit (0 to 1)."""
        if wanted is None:
            return np.zeros(len(self.rows[product_id]))
        if product_id not in self._photo_chances:
            self._photo_chances[product_id] = self.colour_reader.chances(self._embeddings(product_id))
        colours, patterns = wanted
        fit = self._photo_chances[product_id] @ colours
        if patterns is not None:
            fit = fit * (WRONG_PATTERN + (1 - WRONG_PATTERN) * (self._patterns_of(product_id) @ patterns))
        return fit

    def _best_photo(self, product_id: str, vector: np.ndarray, wanted, else_: str | None) -> tuple[str | None, float]:
        """(the photo to show, how well its colour fits)."""
        if wanted is None or product_id not in self.rows:
            return else_, 0.0
        fit = self._colour_fit(product_id, wanted)
        likeness = np.where(fit >= SAME_COLOUR * fit.max(), self._embeddings(product_id) @ vector, -np.inf)
        i = int(likeness.argmax())
        return self.images[product_id][i], float(fit[i])

    def _in_colour(self, product_id: str, vector: np.ndarray, wanted, else_: str | None) -> Product:
        """The product, showing its photo nearest in colour to the garment."""
        return self.shown(product_id, self._best_photo(product_id, vector, wanted, else_)[0])

    def examples(self, vector: np.ndarray, item: DetectedItem, product_type: str, k: int) -> list[Product]:
        """Products to stand for a type in the quick question: only those nearest in colour, the most alike first."""
        wanted = self._wanted(vector, None)
        found = self.search_chosen(vector, item, product_type, None, EXAMPLES)
        fit = [self._best_photo(p.id, vector, wanted, None)[1] for p, _ in found]
        return [p for (p, _), f in zip(found, fit) if f >= SAME_COLOUR * max(fit)][:k]

    def shown(self, product_id: str, image_url: str | None) -> Product:
        """The product as one of its photos shows it: a jacket sold in five colours is the colour of that photo."""
        p = self.store.products[product_id]
        return p.model_copy(update={"image_url": image_url or p.image_url, "colour": self.photo_colour(product_id, image_url or p.image_url)})

    def photo_colour(self, product_id: str, image_url: str | None) -> str | None:
        listed = self.store.products[product_id].colour
        row = self._row_of(product_id, image_url)
        if row is None or self.colour_reader is None:
            return listed
        slug, n = row
        colours = self.index.indices[slug].infos()[n].colors
        if len(colours) == 1:
            return colours[0]
        key = (product_id, image_url or "")
        if key not in self._photo_colours:
            seen, _ = self.colour_reader.read(self.index.indices[slug].embeddings[n][None])[0]
            self._photo_colours[key] = seen if not colours or seen in colours else listed
        return self._photo_colours[key]

    def _row_of(self, product_id: str, image_url: str | None) -> tuple[str, int] | None:
        photos = self.images.get(product_id, [])
        return self.rows[product_id][photos.index(image_url)] if image_url in photos else None

    def photo_file(self, product_id: str, image_url: str | None) -> Path | None:
        """The file on this computer behind one of a product's photos."""
        row = self._row_of(product_id, image_url)
        if row is None:
            return None
        slug, n = row
        return self.image_file(slug, self.index.indices[slug].items[n].image_rel)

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
        looks = vector
        if self.weights is not None:
            vector = vector * self.weights
        colours = {"same": c.color_same, "near": c.color_near, "different": c.color_different,
                   "different_multicolor": c.color_different_multicolor}
        colours = {k: v * c.app_colour_scale for k, v in colours.items()}
        category = lambda pid: self.store.products[pid].category if pid in self.store.products else None
        wanted = self._wanted(looks, None)
        rows = self._shared(shared_catalogue.search, vector, q, k * MORE, colours, item.colour_confidence, bonus, category)
        if rows is not None:
            rows = [r for r in rows if r["product_id"] in self.store.products]       # uploaded after we started: next restart
            rows = self._by_pattern(rows, lambda r: r["product_id"], lambda r: r["score"], looks, wanted, q, bonus)[:k]
            return [(self._in_colour(r["product_id"], looks, wanted, r["image_url"]), r["similarity"])
                    for r in rows]
        r = self.index.rank(vector, q, k * MORE, color_weights=colours, color_confidence=item.colour_confidence,
                            aggregate=c.aggregate, type_bonus=bonus)
        out = []
        id_of = lambda m: self.product_id(m.brand_slug, m.product_id)
        for m in self._by_pattern(r["candidates"], id_of, lambda m: m.rank_score, looks, wanted, q, bonus)[:k]:
            out.append((self._in_colour(self.product_id(m.brand_slug, m.product_id), looks, wanted,
                                        m.best_image_url or media_url(m.brand_slug, m.best_image_rel)), float(m.similarity)))
        return out

    def _by_pattern(self, found: list, id_of, score_of, looks: np.ndarray, wanted, query, bonus=None) -> list:
        """Products again in order, those with the garment's pattern a little higher. Broader types stay after the exact ones."""
        patterns = wanted[1] if wanted else None
        if patterns is None or query.umbrella in PLAIN_THINGS:
            return found

        def place(x):
            pid = id_of(x)
            exact = bool(bonus) or self.store.products[pid].category in query.strict_types
            return not exact, -(score_of(x) + PATTERN_WEIGHT * self._pattern_fit(pid, looks, wanted))
        return sorted(found, key=place)

    def _pattern_fit(self, product_id: str, looks: np.ndarray, wanted) -> float:
        """How well the pattern fits in the photo that would be shown. Without photos here, its name has to do."""
        if product_id not in self.rows:
            from sceneseen.commercial.clip_pattern import PLAIN, named

            return float(wanted[1][self.pattern_reader.families.index(named(self.store.products[product_id].title) or PLAIN)])
        photo = self._best_photo(product_id, looks, wanted, None)[0]
        return float(self._patterns_of(product_id)[self.images[product_id].index(photo)] @ wanted[1])

    def search_chosen(self, vector: np.ndarray, item: DetectedItem, product_type: str | None, colour: str | None,
                      k: int, pattern: str | None = None) -> list[tuple[Product, float]]:
        """Tap to fix: only `product_type` (None: the detected types, without broader ones), and only products in
        `colour` and `pattern` when they are given (None: any colour, with no colour nudge; any pattern, those like the
        scan's a little higher)."""
        from dataclasses import replace

        from sceneseen.commercial.product_taxonomy import DetectionQuery, load_taxonomy

        from .shared_catalogue import POOL

        tax, c = load_taxonomy(), self.cfg
        if product_type:
            q = DetectionQuery(product_type, None, (product_type,), (), colour, tax.types[product_type]["umbrella"])
        else:
            q = replace(tax.detection_query(item.label or item.category, item.category, colour), broad_types=(), color=colour)
        looks = vector
        if self.weights is not None:
            vector = vector * self.weights
        colours = {"same": c.color_same, "near": c.color_near, "different": c.color_different,
                   "different_multicolor": c.color_different_multicolor}
        pool = PATTERN_POOL if pattern else POOL if colour else k * MORE       # enough to still have k after dropping the others
        wanted = self._wanted(looks, colour, pattern)
        only = lambda pid: not pattern or wanted is None or wanted[1] is None or self._pattern_fit(pid, looks, wanted) >= 0.5
        rows = self._shared(shared_catalogue.search, vector, q, pool, colours, 1.0, None, None)
        if rows is not None:
            rows = [r for r in rows if r["product_id"] in self.store.products and (not colour or colour in r["colours"]) and only(r["product_id"])]
            rows = self._by_pattern(rows, lambda r: r["product_id"], lambda r: r["score"], looks, wanted, q)[:k]
            return [(self._in_colour(r["product_id"], looks, wanted, r["image_url"]), r["similarity"]) for r in rows]
        r = self.index.rank(vector, q, pool, color_weights=colours, color_confidence=1.0, aggregate=c.aggregate)
        out = []
        id_of = lambda m: self.product_id(m.brand_slug, m.product_id)
        for m in self._by_pattern(r["candidates"], id_of, lambda m: m.rank_score, looks, wanted, q):
            p = self.store.products[id_of(m)]
            if (colour and p.colour != colour) or not only(p.id):
                continue
            out.append((self._in_colour(p.id, looks, wanted, m.best_image_url or media_url(m.brand_slug, m.best_image_rel)),
                        float(m.similarity)))
        return out[:k]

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

    def similar(self, product_id: str, k: int, image_url: str | None = None) -> list[Product]:
        """Other products of the same type that look most like this one (FR12), each in the colour nearest to the
        photo this product is shown with."""
        row = self._row_of(product_id, image_url) or next(iter(self.rows.get(product_id, [])), None)
        found = self._similar(product_id, k)
        if row is None:
            return found
        vector = self.index.indices[row[0]].embeddings[row[1]]
        wanted = self._wanted(vector, None)
        return [self._in_colour(p.id, vector, wanted, p.image_url) for p in found]

    def _similar(self, product_id: str, k: int) -> list[Product]:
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

    def examples(self, item: DetectedItem, vector: np.ndarray, product_type: str) -> list[Product]:
        return self.catalogue.examples(vector, item, product_type, self.k)

    def chosen_candidates(self, item: DetectedItem, vector: np.ndarray, product_type: str | None, colour: str | None,
                          pattern: str | None = None):
        return self.catalogue.search_chosen(vector, item, product_type, colour, self.k * 2, pattern)
