"""How good is each step of matching? Measured on the scans labelled at /label (data/feedback/truth.jsonl).

    python -m backend.eval_scans          prints the scores of every version
    GET /label/scores                     the same, as a page with the results side by side

Only the saved crop of each garment is kept (feedback.py), so this reruns everything after detection: the type that
is searched, the colour, the embedding and the ranking. It searches this computer's catalogue files, the same ranking
as Supabase, so nothing is sent anywhere.

Scores, over labelled crops (skipped ones are left out):
    type         the type a person chose is among the types searched first
    colour       the colour read from the crop is the one a person chose
    top-3 type   a product of the right type is among the first three results
    top-3 both   a product of the right type and colour is among the first three
    first both   the first result has the right type and colour
"""
from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass, field

import numpy as np
from PIL import Image

from sceneseen.commercial.type_check import combined_bonus

from .services.catalogue import media_url
from .services.feedback import FeedbackLog
from .services.wardrobe import NO_COLOUR

TOP = 6                                   # results per item, as the app shows


@dataclass(frozen=True)
class Version:
    """One way of matching. Each fix adds a switch, so versions can be compared on the same crops."""
    name: str
    note: str = ""
    options: dict = field(default_factory=dict)


VERSIONS = [
    Version("app now", "what the app does now (config/default.toml): colour named by the model, hard type filter",
            {"type_bonus": 0.0, "colour_reader": "clip"}),
    Version("centre colour", "the app before 2026-12-16: colour counted in the middle of the box", {"colour_reader": "centre"}),
    *(Version(f"soft types {b}", f"search the whole body area; detected types +{b}", {"type_bonus": b})
      for b in (0.02, 0.05, 0.1)),
    *(Version(f"CLIP check {w}", f"soft types +0.05, plus {w} × CLIP's opinion of the type", {"type_bonus": 0.05, "clip_weight": w})
      for w in (0.05, 0.1, 0.2)),
    Version("garment colour", "colour read from the garment's own pixels (no skin, no background)",
            {"colour_reader": "garment"}),
    *(Version(f"garment colour ×{x}", f"garment colour, colour weights ×{x}", {"colour_reader": "garment",
              "colour_weights": {"same": 0.04 * x, "near": 0.02 * x, "different": -0.04 * x, "different_multicolor": -0.01 * x}})
      for x in (2, 4)),
    Version("tight crop", "no padding around the detected box", {"crop": "tight"}),
    *(Version(f"CLIP colour ×{x}", f"colour named by CLIP from the crop's embedding, colour weights ×{x}",
              {"colour_reader": "clip", "colour_weights": {"same": 0.04 * x, "near": 0.02 * x, "different": -0.04 * x,
                                                           "different_multicolor": -0.01 * x}})
      for x in (1, 2, 4, 8)),
    Version("all together", "soft types +0.05, CLIP check 0.1, garment colour ×2",
            {"type_bonus": 0.05, "clip_weight": 0.1, "colour_reader": "garment",
             "colour_weights": {"same": 0.08, "near": 0.04, "different": -0.08, "different_multicolor": -0.02}}),
]


@dataclass
class Crop:
    id: str
    image: Image.Image                    # the saved crop: the detected box plus padding
    inner: list[float]                    # the detected box inside it, as fractions
    item: dict                            # what was detected
    truth: dict                           # what a person said it is


def labelled(feedback: FeedbackLog) -> list[Crop]:
    from sceneseen.commercial.garment_crop import pad_box

    from .services.feedback import PAD

    from .routes.label import PATTERNS

    truth, out = feedback.truth(), []
    for c in feedback.crops():
        t = truth.get(c["id"])
        if not t or t.get("skip"):
            continue
        if t.get("colour") in PATTERNS:                  # stripes, polka dots …: the detector and catalogue say "multi"
            t = {**t, "pattern": t["colour"], "colour": "multi"}
        b = c["item"]["box"]
        box = [b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"]]
        p = pad_box(box, PAD)
        w, h = (p[2] - p[0]) or 1.0, (p[3] - p[1]) or 1.0
        inner = [(box[0] - p[0]) / w, (box[1] - p[1]) / h, (box[2] - p[0]) / w, (box[3] - p[1]) / h]
        with Image.open(feedback.crop_file(c["id"])) as im:
            out.append(Crop(c["id"], im.convert("RGB"), inner, c["item"], t))
    return out


class Evaluator:
    def __init__(self, catalogue, encoder):
        """catalogue: services.catalogue.Catalogue; encoder: sceneseen.commercial.matching.ClipEncoder."""
        from sceneseen.commercial.product_taxonomy import load_taxonomy

        from sceneseen.commercial.type_check import TypeCheck

        self.catalogue, self.encoder, self.tax = catalogue, encoder, load_taxonomy()
        self.type_check = TypeCheck(encoder)
        from sceneseen.commercial.clip_colour import ClipColour

        self.clip_colour = ClipColour(encoder)
        self.colours = self._product_colours()

    def _product_colours(self) -> dict[tuple[str, str], set[str]]:
        """A product's colours: from its name, else the colour most of its photos show."""
        out: dict[tuple[str, str], set[str]] = {}
        for slug, idx in self.catalogue.index.indices.items():
            seen: dict[str, Counter] = {}
            for it, info in zip(idx.items, idx.infos()):
                key = (slug, it.product_id)
                if info.colors:
                    out[key] = set(info.colors) | ({"multi"} if info.multicolor or info.patterned else set())
                elif it.crop_color and it.crop_method in ("detector", "union"):
                    seen.setdefault(it.product_id, Counter())[it.crop_color] += 1
            for pid, counts in seen.items():
                out.setdefault((slug, pid), {counts.most_common(1)[0][0]})
        return out

    # ---- one version on one crop
    def run(self, version: Version, crop: Crop) -> dict:
        from sceneseen.commercial.matching import color_confidence
        from sceneseen.commercial.garment_crop import crop_fraction

        o, item = version.options, crop.item
        colour = item.get("colour")
        conf = color_confidence(crop_fraction(crop.image, crop.inner), colour)
        if o.get("colour_reader") == "centre":
            from sceneseen.commercial.attributes import dominant_color

            colour = dominant_color(np.asarray(crop.image), crop.inner) if item["label"] not in NO_COLOUR else None
            conf = color_confidence(crop_fraction(crop.image, crop.inner), colour)
        if o.get("colour_reader") == "garment":
            from sceneseen.commercial.attributes import garment_colour

            colour, conf = garment_colour(np.asarray(crop.image), crop.inner)
        query = self.tax.detection_query(item["label"], item["category"], colour)
        image = crop_fraction(crop.image, crop.inner) if o.get("crop") == "tight" else crop.image
        vector = self.encoder.embed([image])[0]
        if o.get("colour_reader") == "clip" and item["label"] not in NO_COLOUR:
            colour, conf = self.clip_colour.read(vector)[0]
            query = self.tax.detection_query(item["label"], item["category"], colour)
        bonus, clip_weight = o.get("type_bonus", 0.0), o.get("clip_weight", 0.0)
        bonus = self.tax.type_bonus(query, bonus) if bonus > 0 or clip_weight > 0 else None
        if bonus and clip_weight > 0:
            bonus = combined_bonus(bonus, self.type_check.probabilities(vector, list(bonus)), clip_weight)
        if self.catalogue.weights is not None:
            vector = vector * self.catalogue.weights
        c = self.catalogue.cfg
        weights = {"same": c.color_same, "near": c.color_near, "different": c.color_different,
                   "different_multicolor": c.color_different_multicolor, **o.get("colour_weights", {})}
        r = self.catalogue.index.rank(vector, query, TOP, color_weights=weights, color_confidence=conf,
                                      aggregate=c.aggregate, type_bonus=bonus)
        results = [{"product_id": f"{m.brand_slug}-{m.product_id}", "name": m.name, "brand": m.brand,
                    "type": m.normalized_type, "colours": sorted(self.colours.get((m.brand_slug, m.product_id), set())),
                    "image": media_url(m.brand_slug, m.best_image_rel) + "?w=300", "similarity": round(float(m.similarity), 3)} for m in r["candidates"]]
        searched = list(query.strict_types)
        if bonus:                                    # the types ranked first
            top = max(bonus.values())
            searched = [t for t, b in sorted(bonus.items(), key=lambda kv: -kv[1]) if b >= top - 1e-9]
        return {"searched": searched, "colour": colour, "colour_confidence": round(conf, 2),
                "results": results}

    # ---- scores
    def evaluate(self, crops: list[Crop], versions: list[Version] = VERSIONS) -> dict:
        report = {"crops": len(crops), "versions": [], "items": []}
        runs = {v.name: [self.run(v, c) for c in crops] for v in versions}
        for v in versions:
            report["versions"].append({"name": v.name, "note": v.note, **self.score(crops, runs[v.name])})
        for i, c in enumerate(crops):
            report["items"].append({"id": c.id, "detected": c.item["label"], "truth": c.truth,
                                    "runs": {v.name: runs[v.name][i] for v in versions}})
        return report

    @staticmethod
    def _right(result: dict, truth: dict, colour: bool) -> bool:
        if result["type"] != truth["type"]:
            return False
        return not colour or truth["colour"] in result["colours"]

    def score(self, crops: list[Crop], runs: list[dict]) -> dict:
        n = len(crops) or 1
        count = lambda f: round(100 * sum(1 for c, r in zip(crops, runs) if f(c.truth, r)) / n)
        return {
            "type": count(lambda t, r: t["type"] in r["searched"]),
            "colour": count(lambda t, r: r["colour"] == t["colour"]),
            "colour_unknown": count(lambda t, r: r["colour"] is None),
            "top3_type": count(lambda t, r: any(self._right(x, t, False) for x in r["results"][:3])),
            "top3_both": count(lambda t, r: any(self._right(x, t, True) for x in r["results"][:3])),
            "first_both": count(lambda t, r: bool(r["results"]) and self._right(r["results"][0], t, True)),
        }


def evaluator_from_scan_service() -> Evaluator | None:
    """The backend's own catalogue and CLIP model, so the page needs no second copy in memory."""
    from .deps import get_scan_service
    from .services.catalogue import CatalogueMatcher

    svc = get_scan_service()
    if not isinstance(svc.matcher, CatalogueMatcher):
        return None
    return Evaluator(svc.matcher.catalogue, svc.embedder.encoder)


def main() -> None:
    from .deps import get_feedback
    from .store import store
    from .services.catalogue import Catalogue
    from .services.embedder import ClipEmbedder
    from .settings import settings

    crops = labelled(get_feedback())
    if not crops:
        raise SystemExit("No labelled scans yet: label some at http://localhost:8100/label first.")
    ev = Evaluator(Catalogue(store, settings.match_weights), ClipEmbedder().encoder)
    report = ev.evaluate(crops)
    print(f"{report['crops']} labelled crops (percent)")
    cols = ["type", "colour", "colour_unknown", "top3_type", "top3_both", "first_both"]
    print(f"{'version':<16}" + "".join(f"{c:>15}" for c in cols))
    for v in report["versions"]:
        print(f"{v['name']:<16}" + "".join(f"{v[c]:>15}" for c in cols))


if __name__ == "__main__":
    main()
