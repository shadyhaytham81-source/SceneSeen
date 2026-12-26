"""How good is the quick question? On the labelled scans in data/fiftyone (see benchmark/README.md):

    python -m backend.eval_question

How often the right type is among the choices, how often people would be asked, and how many of the products shown are
then of the right type. It supposes people tap the right answer whenever it is offered. Nothing here is learned from the
labels, so no split is needed, except for SURE: it was picked looking at this table.
"""
from __future__ import annotations

import numpy as np

from .schemas import Box, DetectedItem
from .services import options


def main() -> None:
    from benchmark.__main__ import Runner
    from benchmark.parts import Bench
    from sceneseen.commercial.type_check import TypeCheck

    r = Runner(Bench())
    main_model = r.bench.get("embedder", "fashion_siglip")
    vectors = main_model.garments(r.items)
    app = r.rows.app
    app.type_check = TypeCheck(main_model.load())
    opinion = options.TypeOpinion(app)
    answer = dict(zip(r.rows.products, r.answer_types))
    chances, first, shown, told = [], [], [], []
    for g, v in zip(r.items, vectors):
        item = DetectedItem(category=g.category or g.true_type, label=g.label, confidence=g.score, box=Box(x=0, y=0, w=1, h=1))
        chances.append(opinion.chances(item, v))
        first.append(options.guess(item).types)
        right = lambda found: float(np.mean([answer.get(p.id) == g.true_type for p, _ in found[:6]])) if found else 0.0
        shown.append(right(app.search(v, item, 12)))
        told.append(right(app.search_chosen(v, item, g.true_type, None, 12)) if g.true_type in options.wearable_types() else 0.0)
    true = [g.true_type for g in r.items]
    pct = lambda x: f"{100 * np.mean(x):5.1f}"
    print(f"{len(true)} garments")
    print("right type first:       detector", pct([f[:1] == [t] for f, t in zip(first, true)]), "  three opinions", pct([next(iter(c), None) == t for c, t in zip(chances, true)]))
    print("right type in 3 choices: detector", pct([t in f[:3] for f, t in zip(first, true)]), "  three opinions", pct([t in list(c)[:3] for c, t in zip(chances, true)]))
    print("products of the right type today", pct(shown))
    print("\nsure at   asked   right answer offered   right without asking   right products after")
    for sure in (0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1.01):
        options.SURE = sure
        ask = [options.to_ask(c) for c in chances]
        asked = np.array([bool(a) for a in ask])
        offered = np.array([t in a for a, t in zip(ask, true)])
        clear = [next(iter(c), None) == t for c, t, a in zip(chances, true, asked) if not a]
        after = np.where(offered, told, shown)
        print(f"{sure:6.2f} {pct(asked):>8} {pct(offered[asked]) if asked.any() else '    -':>16} {pct(clear) if clear else '    -':>22} {pct(after):>22}")


if __name__ == "__main__":
    main()
