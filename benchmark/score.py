"""Scores of one combination, and whether a difference is more than luck."""
from __future__ import annotations

import numpy as np

from .data import Garment

TOP = 6                                           # results the app shows
METRICS = {"top3_both": "right type and colour in the top 3 (the main score)", "top3_type": "right type in the top 3",
           "first_both": "first result has the right type and colour", "top6_both": "right type and colour in the top 6",
           "share6_both": "share of the six products shown that have the right type and colour",
           "type": "right type is among those searched first", "colour": "colour named right"}


def outcomes(items: list[Garment], found: list[list[int]], names: list[list], colours: list, types, product_colours) -> dict:
    """metric -> one 0/1 per garment (share6_both: 0 to 1)."""
    def right(g: Garment, p: int, colour: bool) -> bool:
        return types[p] == g.true_type and (not colour or g.true_colour in product_colours[p])

    def within(k: int, colour: bool) -> np.ndarray:
        return np.array([any(right(g, p, colour) for p in ps[:k]) for g, ps in zip(items, found)], float)
    return {"top3_both": within(3, True), "top3_type": within(3, False), "first_both": within(1, True),
            "top6_both": within(TOP, True),
            "share6_both": np.array([sum(right(g, p, True) for p in ps[:TOP]) / max(len(ps[:TOP]), 1) for g, ps in zip(items, found)], float),
            "type": np.array([bool(n) and g.true_type in n[0].strict for g, n in zip(items, names)], float),
            "colour": np.array([c[0] == g.true_colour for g, c in zip(items, colours)], float)}


def by_scene(groups: np.ndarray) -> list[np.ndarray]:
    return [np.where(groups == g)[0] for g in np.unique(groups)]


def difference(a: np.ndarray, b: np.ndarray, groups: np.ndarray, rounds: int = 4000, seed: int = 0) -> tuple[float, float, float]:
    """b - a in points, with its 95 % range. Whole scenes are redrawn: garments of one scene are not independent."""
    scenes = by_scene(groups)
    d = np.array([(b[s] - a[s]).sum() for s in scenes])
    n = np.array([len(s) for s in scenes])
    pick = np.random.default_rng(seed).integers(0, len(scenes), (rounds, len(scenes)))
    draws = 100 * d[pick].sum(1) / n[pick].sum(1)
    return 100 * float((b - a).mean()), *(float(x) for x in np.percentile(draws, [2.5, 97.5]))


def honest_best(results: np.ndarray, groups: np.ndarray, folds: int = 5, repeats: int = 40, seed: int = 0) -> float:
    """What picking the winner really gives: choose the best row on 4/5 of the scenes, score it on the rest.

    The top score of many combinations flatters the winner, because some of its lead is luck."""
    rng, scenes, got = np.random.default_rng(seed), np.unique(groups), []
    folds = min(folds, len(scenes))
    for _ in range(repeats):
        right = 0.0
        for held in np.array_split(rng.permutation(scenes), folds):
            test = np.isin(groups, held)
            right += results[results[:, ~test].mean(1).argmax()][test].sum()
        got.append(right / results.shape[1])
    return 100 * float(np.mean(got))


def taste(items: list[Garment], similarity: np.ndarray, position: dict[str, int]) -> tuple[float, int]:
    """Of two products rated differently for one garment, how often the better-rated one looks closer (50 = a coin toss)."""
    won, pairs = 0.0, 0
    for g, s in zip(items, similarity):
        rated = [(position[p], v) for p, v in g.ratings if p in position]
        for i, (p, v) in enumerate(rated):
            for q, w in rated[i + 1:]:
                if v != w:
                    better, worse = (p, q) if v > w else (q, p)
                    won += 1.0 if s[better] > s[worse] else 0.5 if s[better] == s[worse] else 0.0
                    pairs += 1
    return (100 * won / pairs if pairs else float("nan")), pairs
