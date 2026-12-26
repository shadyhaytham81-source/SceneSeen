"""Learn to read a garment's pattern from the catalogue's own photos.

    python -m backend.train_patterns

About a thousand products say their pattern in their name (Striped Polo, Leopard Skirt). Their photos teach a small
classifier on top of the embeddings we already have; the rest count as plain, though some of those are not. It is tested
on products it did not learn from and written to models/pattern_reader.json. Restart the backend to use it. Run it again
after adding many brands or changing the embedding model.
"""
from __future__ import annotations

import json

import numpy as np

from sceneseen.commercial.clip_pattern import PATTERNS, PLAIN, named, unclear

from .settings import settings

NOT_CLOTHES = {"home", "accessories", "socks", "bags", "footwear", "headwear"}
MOST = {PLAIN: 4000}                 # photos used per pattern
MOST_OTHERS = 1500


def examples(catalogue) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """(photo embeddings, pattern of each, product of each)"""
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    types, rng = load_taxonomy().types, np.random.default_rng(0)
    rows: dict[str, list] = {p: [] for p in PATTERNS}
    for n, pid in enumerate(catalogue.rows):
        p = catalogue.store.products[pid]
        if p.category in types and types[p.category]["umbrella"] not in NOT_CLOTHES and not unclear(p.title):
            rows[named(p.title) or PLAIN] += [(v, n) for v in catalogue._embeddings(pid)]
    x, y, g = [], [], []
    for pattern, photos in rows.items():
        for i in rng.permutation(len(photos))[:MOST.get(pattern, MOST_OTHERS)]:
            x.append(photos[i][0])
            y.append(PATTERNS.index(pattern))
            g.append(photos[i][1])
    return np.array(x, np.float32), np.array(y), np.array(g)


def fit(x: np.ndarray, y: np.ndarray):
    from sklearn.linear_model import LogisticRegression

    return LogisticRegression(C=3.0, max_iter=300, class_weight="balanced").fit(x, y)


def main() -> None:
    from sklearn.model_selection import GroupKFold

    from .services.catalogue import Catalogue
    from .store import Store

    catalogue = Catalogue(Store(), None)
    x, y, product = examples(catalogue)
    said = np.zeros(len(y), int)
    for learn, test in GroupKFold(3).split(x, y, product):
        said[test] = fit(x[learn], y[learn]).predict(x[test])
    print("on products it did not learn from (photos: found / of those called so, right)")
    for i, p in enumerate(PATTERNS):
        print(f"  {p:<13} {(y == i).sum():5d}: {100 * (said[y == i] == i).mean():3.0f} % / {100 * (y[said == i] == i).mean():3.0f} %")
    m = fit(x, y)
    settings.pattern_reader.write_text(json.dumps({
        "model": catalogue.cfg.model, "patterns": PATTERNS, "photos": len(y),
        "weights": np.round(m.coef_, 4).tolist(), "offsets": np.round(m.intercept_, 4).tolist()}))
    print("saved", settings.pattern_reader)


if __name__ == "__main__":
    main()
