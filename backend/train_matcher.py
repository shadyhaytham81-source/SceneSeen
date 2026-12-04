"""Improve the matching from viewers' ratings.

    python -m backend.train_matcher            learn, and keep the result only if it ranks better
    python -m backend.train_matcher --reset    go back to plain cosine similarity

Plain matching compares two embeddings with cosine similarity, where all 512 numbers count equally. This learns how
much each number should count, so that suggestions rated Yes score higher than those rated No. It is tested on scans
it did not learn from, and is saved only when it beats plain cosine there. Restart the backend to use the new weights.
"""
from __future__ import annotations

import argparse
import json
from collections import Counter

import numpy as np

from .schemas import Verdict, now
from .settings import settings

TARGET = {Verdict.yes: 1.0, Verdict.mid: 0.5, Verdict.no: 0.0}
MIN_RATINGS, MIN_SCANS, FOLDS = 100, 20, 10
SCALE = 20.0                      # how sharply similarity turns into "good match"
PULL_TO_COSINE = 2e-4             # higher: stay closer to plain cosine when there are few ratings


def fit(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """x: (ratings, 512) products of the two embeddings, so x.sum(1) is their cosine similarity."""
    from scipy.optimize import minimize
    from scipy.special import expit

    def loss(p):
        w, cut = p[:-1], p[-1]
        z = SCALE * (x @ w - cut)
        err = (expit(z) - y) / len(y)
        value = np.mean(np.logaddexp(0, z) - y * z) + PULL_TO_COSINE * np.sum((w - 1) ** 2)
        return value, np.append(SCALE * (x.T @ err) + 2 * PULL_TO_COSINE * (w - 1), -SCALE * err.sum())

    start = np.append(np.ones(x.shape[1]), np.median(x.sum(1)))
    w = minimize(loss, start, jac=True, method="L-BFGS-B", bounds=[(0, None)] * x.shape[1] + [(None, None)]).x[:-1]
    return w * (x.sum(1).mean() / max((x @ w).mean(), 1e-9))     # same average score, so the match cutoff keeps its meaning


def ranking_accuracy(score: np.ndarray, y: np.ndarray) -> float:
    """How often the better-rated of two suggestions has the higher score (0.5 = chance)."""
    better = y[:, None] > y[None, :]
    diff = score[:, None] - score[None, :]
    return float(((diff > 0) + 0.5 * (diff == 0))[better].mean()) if better.any() else float("nan")


def cross_validate(x: np.ndarray, y: np.ndarray, scans: np.ndarray) -> tuple[float, float, float]:
    """(plain cosine, learned, share of rounds learned won), all on scans left out of the learning."""
    names = np.random.default_rng(0).permutation(np.unique(scans))
    plain, learned = [], []
    for part in np.array_split(names, FOLDS):
        test = np.isin(scans, part)
        a = ranking_accuracy(x[test].sum(1), y[test])
        if not np.isnan(a):
            plain.append(a)
            learned.append(ranking_accuracy(x[test] @ fit(x[~test], y[~test]), y[test]))
    if not plain:
        return float("nan"), float("nan"), 0.0
    return float(np.mean(plain)), float(np.mean(learned)), float(np.mean(np.array(learned) > np.array(plain)))


def is_better(plain: float, learned: float, wins: float) -> bool:
    """A small average gain can be luck; winning most rounds as well rarely is."""
    return learned > plain + 0.02 and wins >= 0.8


def main() -> None:
    ap = argparse.ArgumentParser(description="Improve the matching from viewers' ratings")
    ap.add_argument("--reset", action="store_true", help="go back to plain cosine similarity")
    if ap.parse_args().reset:
        settings.match_weights.unlink(missing_ok=True)
        return print("Back to plain cosine similarity. Restart the backend.")

    from PIL import Image

    from . import deps

    labels = deps.get_feedback().labels()
    count, scans = Counter(x.verdict.value for x in labels), {x.scan_id for x in labels}
    print(f"{len(labels)} ratings from {len(scans)} scans: {count['yes']} yes, {count['mid']} mid, {count['no']} no")
    if len(labels) < MIN_RATINGS or len(scans) < MIN_SCANS or min(count["yes"], count["no"]) < 10:
        return print(f"Not enough to learn from yet. Needed: {MIN_RATINGS} ratings from {MIN_SCANS} scans, with 10+ yes and 10+ no.")

    catalogue, encoder = deps.get_catalogue(), deps.get_scan_service().embedder.encoder
    labels = [x for x in labels if x.product_id in catalogue.rows]           # products may have left the catalogue
    crops = {x.item_id: x.crop for x in labels}
    vectors = dict(zip(crops, encoder.embed([Image.open(f) for f in crops.values()])))
    x = np.stack([vectors[r.item_id] * catalogue.closest_photo(r.product_id, vectors[r.item_id]) for r in labels]).astype(np.float64)
    y = np.array([TARGET[r.verdict] for r in labels])
    plain, learned, wins = cross_validate(x, y, np.array([r.scan_id for r in labels]))
    print(f"Better-rated suggestion scores higher: plain cosine {plain:.1%}, learned {learned:.1%} (on unseen scans)")
    if not is_better(plain, learned, wins):
        return print("No clear improvement, so nothing was changed.")
    settings.match_weights.write_text(json.dumps({
        "model": encoder.model_name, "pretrained": encoder.pretrained, "trained_at": now().isoformat(), "ratings": len(labels),
        "plain": round(plain, 4), "learned": round(learned, 4), "weights": [round(float(v), 5) for v in fit(x, y)]}))
    print(f"Saved to {settings.match_weights}. Restart the backend to use it.")


if __name__ == "__main__":
    main()
