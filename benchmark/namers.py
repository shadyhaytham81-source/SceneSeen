"""Models that say what a garment is."""
from __future__ import annotations

import time

import numpy as np

from . import cache
from .data import CACHE, Garment
from .parts import Name, part

KEEP = 5                                          # names kept per garment


def _name(tax, label: str, category: str | None, score: float) -> Name:
    q = tax.detection_query(label, category, None)
    return Name(label, score, tuple(q.strict_types), tuple(q.broad_types))


@part("namer", "recorded")
class Recorded:
    """What the app's detector (OWLv2) said about the whole photo when it was scanned."""

    def __init__(self, bench, name: str):
        from sceneseen.commercial.product_taxonomy import load_taxonomy

        self.tax = load_taxonomy()

    def names(self, items: list[Garment]) -> list[list[Name]]:
        return [[_name(self.tax, g.label, g.category, g.score)] for g in items]


def overlap(a: list[float], b: list[float]) -> float:
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    area = lambda r: (r[2] - r[0]) * (r[3] - r[1])
    return w * h / (area(a) + area(b) - w * h)


class CropDetector:
    """Runs a detector on the saved crop and names the garment whose box fits the one a person labelled.

    `slots`: what this model is asked about; anything else keeps the app's recorded name (`otherwise`), as a real
    replacement would need a second model for jewellery and glasses too. Nothing found: the recorded name as well.
    `same_half`: only names worn on the half of the body where the app found the garment. A crop hides the rest of the
    person, so trousers alone can look like a dress; on a whole photo the model would see that itself."""
    identity: dict = {}

    def __init__(self, bench, name: str, slots: list[str], otherwise: str, same_half: bool = False):
        from sceneseen.commercial.product_taxonomy import load_taxonomy

        self.bench, self.title, self.slots, self.otherwise = bench, name, set(slots), otherwise
        self.tax, self.same_half = load_taxonomy(), same_half
        self.missed = 0

    # ---- a model fills these in
    def detect(self, images: list) -> list[list[tuple[str, float, list[float]]]]:
        """Per image: (class, score, box as fractions)."""
        raise NotImplementedError

    def as_name(self, label: str, score: float) -> Name | None:
        """The catalogue types a class means; None = not a garment we match."""
        raise NotImplementedError

    # ---- the same for every model
    def _lower(self, n: Name) -> bool:
        return n.strict[0] == "skirt" or self.tax.types[n.strict[0]]["umbrella"] in ("trousers", "shorts")

    def found(self, items: list[Garment]) -> list[list]:
        k = cache.key(**self.identity, inputs=[g.id for g in items])

        def make() -> dict:
            out = []
            for i in range(0, len(items), 4):
                out += self.detect([g.image() for g in items[i:i + 4]])
            return {"found": out}
        return cache.answers(CACHE / "names", k, make)["found"]

    def names(self, items: list[Garment]) -> list[list[Name]]:
        recorded = self.bench.get("namer", self.otherwise).names(items)
        out, self.missed = [], 0
        for g, dets, old in zip(items, self.found(items), recorded):
            if g.slot not in self.slots:
                out.append(old)
                continue
            best: dict[tuple, Name] = {}
            for label, score, box in dets:
                n = self.as_name(label, score * overlap(box, g.inner))
                if not n or not n.strict or (self.same_half and self._lower(n) != (g.slot == "bottom")):
                    continue
                if n.score > 0.02 and (n.strict not in best or best[n.strict].score < n.score):
                    best[n.strict] = n
            self.missed += not best
            out.append(sorted(best.values(), key=lambda n: -n.score)[:KEEP] or old)
        return out

    def milliseconds(self, items: list[Garment], n: int = 12) -> float:
        images = [g.image() for g in items[:n]]
        self.detect(images[:1])
        times = []
        for im in images:
            t = time.perf_counter()
            self.detect([im])
            times.append(time.perf_counter() - t)
        return round(1000 * float(np.median(times)), 1)


@part("namer", "owlv2")
class Owlv2OnCrop(CropDetector):
    """The app's detector given only the crop: the fair rival for any other model that sees only the crop."""

    def __init__(self, bench, name, slots, otherwise, same_half=False, model: str = "owlv2", threshold: float = 0.1):
        super().__init__(bench, name, slots, otherwise, same_half)
        from backend.services.wardrobe import PROMPTS, WARDROBE

        self.model, self.threshold, self.prompts, self.wardrobe = model, threshold, PROMPTS, WARDROBE
        self.identity = {"model": model, "threshold": threshold, "prompts": PROMPTS}

    def detect(self, images):
        from sceneseen.commercial.detector import get_detector

        found = get_detector(self.model, store_threshold=self.threshold).detect([np.asarray(im) for im in images], self.prompts)
        return [[(self.prompts[i], s, b) for i, s, b in one] for one in found]

    def as_name(self, label, score):
        w = self.wardrobe.get(label)
        return _name(self.tax, w.label, w.category, score) if w else None


# Fashionpedia's garment classes as catalogue types. Written from its class definitions, before looking at any score.
# It has one class for "top, t-shirt, sweatshirt" and none for polos, hoodies or blazers.
FASHIONPEDIA = {
    "shirt, blouse": (("shirt", "polo", "overshirt"), ("top", "tshirt", "long_sleeve_tee", "knit_top")),
    "top, t-shirt, sweatshirt": (("tshirt", "long_sleeve_tee", "tank_top", "top", "sweatshirt", "hoodie", "jersey", "polo"),
                                 ("knit_top", "shirt", "sweater")),
    "sweater": (("sweater", "knit_top"), ("sweatshirt", "hoodie", "cardigan", "long_sleeve_tee")),
    "cardigan": (("cardigan",), ("sweater", "kimono", "jacket")),
    "jacket": (("jacket", "blazer", "overshirt"), ("coat", "suit", "hoodie", "cardigan")),
    "vest": (("vest",), ("tank_top", "jacket")),
    "pants": (("trousers", "jeans", "sweatpants", "leggings", "lounge_pants"), ("shorts",)),
    "shorts": (("shorts", "denim_shorts", "sweat_shorts", "swim_shorts"), ("pajama_shorts",)),
    "skirt": (("skirt",), ("dress",)),
    "coat": (("coat", "jacket"), ("blazer", "overshirt")),
    "dress": (("dress", "abaya", "nightgown"), ("skirt", "onesie")),
    "jumpsuit": (("onesie",), ("dress", "set")),
    "cape": (("kimono", "abaya"), ("coat", "cardigan")),
}
FASHIONPEDIA_CLASSES = [*FASHIONPEDIA]            # ids 0-12; the accessories and garment parts after them are not used


@part("namer", "rf_detr")
class RfDetr(CropDetector):
    """RF-DETR trained on Fashionpedia. The checkpoint is read as plain weights only, never as code."""

    def __init__(self, bench, name, slots, otherwise, repo: str, files: list[str], revision: str, same_half=False, threshold: float = 0.05):
        super().__init__(bench, name, slots, otherwise, same_half)
        self.repo, self.file, self.revision, self.threshold = repo, files[0], revision, threshold
        self.identity = {"model": f"{repo}/{files[0]}", "revision": revision, "threshold": threshold}
        self._model = None

    def _load(self):
        if self._model is None:
            from .fetch import fetch
            from .rf_detr import load

            self._model = load(fetch(self.repo, [self.file], self.revision) / self.file)
        return self._model

    def detect(self, images):
        found = self._load().detect(images, self.threshold)
        return [[(FASHIONPEDIA_CLASSES[c], s, b) for c, s, b in one if c < len(FASHIONPEDIA_CLASSES)] for one in found]

    def as_name(self, label, score):
        return Name(label, score, *FASHIONPEDIA[label]) if label in FASHIONPEDIA else None


@part("namer", "agree")
class Agree:
    """Two namers together: the types both would search. If they share none, the first one's guess, then the other's."""

    def __init__(self, bench, name: str, of: list[str]):
        if len(of) != 2:
            raise ValueError(f"namer '{name}' needs exactly two names in `of`")
        self.both = [bench.get("namer", n) for n in of]

    def names(self, items: list[Garment]) -> list[list[Name]]:
        return [self.together(a, b) for a, b in zip(*(n.names(items) for n in self.both))]

    @staticmethod
    def together(a: list[Name], b: list[Name]) -> list[Name]:
        if not a or not b:
            return a or b
        one, two = a[0], b[0]
        shared = tuple(t for t in one.strict if t in two.strict)
        if not shared:
            return [Name(one.label, 1.0, one.strict, one.broad), Name(two.label, 1.0, two.strict, two.broad)]
        rest = [*one.strict, *two.strict, *one.broad, *two.broad]
        broad = tuple(t for t in dict.fromkeys(rest) if t not in shared)
        return [Name(f"{one.label} & {two.label}", 1.0, shared, broad)]
