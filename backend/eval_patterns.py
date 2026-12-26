"""How much should the same pattern lift a product? On the labelled scans in data/fiftyone (see benchmark/README.md):

    python -m backend.eval_patterns

For several values of PATTERN_WEIGHT (services/catalogue.py): how many of the first 6 products share the garment's
pattern and its colour, and how often the better rated of two products comes first. A garment counts as patterned when a
person labelled it so, and otherwise by the app's own reading, so the first number is partly the app judging itself.
"""
from __future__ import annotations

import json

import numpy as np

from sceneseen.commercial.clip_colour import ClipColour
from sceneseen.commercial.clip_pattern import PATTERNS, PLAIN, ClipPattern
from sceneseen.commercial.product_taxonomy import load_taxonomy

from .schemas import Box, DetectedItem
from .services import catalogue as rules
from .settings import settings


def main() -> None:
    from benchmark.data import SCANS, raters
    from benchmark.__main__ import Runner
    from benchmark.parts import Bench

    r = Runner(Bench())
    model = r.bench.get("embedder", "fashion_siglip")
    vectors = model.garments(r.items)
    app = r.rows.app
    app.colour_reader, app.pattern_reader = ClipColour(model.load()), ClipPattern(model.load(), settings.pattern_reader)
    label = {x["id"]: x["true_colour"] for x in json.loads((SCANS / "scans.json").read_text())}
    read = [app.pattern_reader.sure(v) or PLAIN for v in vectors]
    pattern = [label.get(g.id) if label.get(g.id) in PATTERNS else p for g, p in zip(r.items, read)]
    types = load_taxonomy().types
    of = {g.id: n for n, g in enumerate(r.items)}
    people, claude = raters()
    quick = [(g.id, pid, y) for g in r.items for pid, y in g.ratings]
    rated = {"people": [x for x in {*people, *quick} if x[0] in of and x[1] in app.rows], "Claude": [x for x in claude if x[0] in of and x[1] in app.rows]}
    base, fit = {}, {}
    for who, rows in rated.items():
        base[who], fit[who] = [], []
        for i, pid, _ in rows:
            v = vectors[of[i]] / np.linalg.norm(vectors[of[i]])
            want = app._wanted(v, None)
            base[who].append(np.sort(app._embeddings(pid) @ v)[-2:].mean())
            fit[who].append(app._pattern_fit(pid, v, want))

    def order(who, w):
        """How often the better rated of two products for one garment scores higher."""
        s, won = np.array(base[who]) + w * np.array(fit[who]), []
        ids, y = np.array([x[0] for x in rated[who]]), np.array([x[2] for x in rated[who]])
        for i in set(ids):
            m = ids == i
            a, b = np.where(y[m][:, None] > y[m][None, :])
            won += list(s[m][a] > s[m][b])
        return 100 * np.mean(won) if won else float("nan"), len(won)

    print(f"{len(r.items)} garments, {sum(p != PLAIN for p in pattern)} with a pattern; pairs of ratings: people {order('people', 0)[1]}, Claude {order('Claude', 0)[1]}")
    print("weight   same pattern (patterned)   (plain)   same colour   better rated first: people   Claude")
    for w in (0.0, 0.02, 0.05, 0.1, 0.2):
        rules.PATTERN_WEIGHT = w
        some, plain, colour = [], [], []
        for g, v, p in zip(r.items, vectors, pattern):
            item = DetectedItem(category=g.category or g.true_type, label=g.label, confidence=g.score, box=Box(x=0, y=0, w=1, h=1))
            found = app.search_chosen(v, item, g.true_type, None, 6) if g.true_type in types else []
            if not found:
                continue
            k = PATTERNS.index(p)
            (plain if p == PLAIN else some).append(np.mean([app._patterns_of(q.id)[app.images[q.id].index(q.image_url)].argmax() == k for q, _ in found]))
            if g.true_colour in app.colour_reader.families:
                colour.append(np.mean([q.colour == g.true_colour for q, _ in found]))
        print(f"{w:5.2f} {100 * np.mean(some):18.1f} {100 * np.mean(plain):16.1f} {100 * np.mean(colour):12.1f} {order('people', w)[0]:20.1f} {order('Claude', w)[0]:15.1f}")


if __name__ == "__main__":
    main()
