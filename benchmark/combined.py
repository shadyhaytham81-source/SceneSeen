"""python -m benchmark combined: one ranking from many weak opinions, scored on scenes it never saw.

The app today picks one type, throws every other type away, then ranks by looks. Here nothing is thrown away. Several
simple models each give chances for the garment's type and colour, their average is taken, and every PHOTO gets

    points = chance that its type is right + chance that its colour is right + how alike it looks     (as logarithms)

A product counts as its best photo, and that is the photo to show. Scoring photos matters: a product sold in ten colours
is "right" for any colour by the shop's list, and then shows up in the wrong one.

How much each term counts is learned in one of two ways:

    labels    the weights that put the most products of the right type, shown in the right colour, in the six
    ratings   a small model that predicts Yes / Mid / No from the terms. Only products the app chose were rated, nearly
              all of one type per garment, so it learns little about how much a wrong type matters.
    both      the first picks a shortlist of 24 products, the second picks the six from it

Split: scenes are dealt into 5 parts. Each part is the validation set once, and everything (the type and colour models
and the weights) is learned on the other 4. The training garments' own chances come from an inner split, so the weights
are not learned from answers the models had already seen. Repeated with other deals, because 189 garments is little.
"""
from __future__ import annotations

import itertools
import re
from dataclasses import dataclass

import numpy as np

from .data import Garment
from .score import TOP, difference
from .type_models import TYPES, grouped_folds, softmax

LOWER = ["skirt", "shorts", "denim_shorts", "jeans", "sweatpants", "leggings", "trousers"]
WHOLE = ["abaya", "nightgown", "jumpsuit", "dress", "suit"]
FLOOR = 1e-4
WAYS = ("labels", "ratings", "both")
SHORTLIST = 24
WEIGHTS = list(itertools.product((0.5, 1.0, 1.5, 2.0), (0.05, 0.1, 0.25, 0.5)))      # colour, looks; type counts 1


def together(chances: list[np.ndarray]) -> np.ndarray:
    """The geometric mean of several models' chances."""
    return softmax(np.mean([np.log(c + 1e-6) for c in chances], 0))


class Learner:
    """Chances for one question, from catalogue photos and (weighed more) the scans of the training scenes."""

    def __init__(self, photos: np.ndarray, answers: np.ndarray, classes: list[str], scan_weight: float = 20.0, size: int = 192):
        self.classes, self.scan_weight = classes, scan_weight
        self.centre = photos.mean(0)
        _, way = np.linalg.eigh(np.cov((photos - self.centre).T))
        self.way = way[:, -size:]
        self.x, self.y = self._small(photos), np.array([classes.index(a) for a in answers])

    def _small(self, v: np.ndarray) -> np.ndarray:
        return (v - self.centre) @ self.way

    def chances(self, scans: np.ndarray, answers: np.ndarray, ask: np.ndarray) -> np.ndarray:
        from sklearn.linear_model import LogisticRegression

        known = np.isin(answers.astype(str), self.classes)
        x = np.vstack([self.x, self._small(scans[known])])
        y = np.concatenate([self.y, [self.classes.index(a) for a in answers[known]]]).astype(int)
        w = np.concatenate([np.ones(len(self.x)), np.full(known.sum(), self.scan_weight)])
        for c in np.unique(y):                              # every answer counts the same, however common in the shops
            w[y == c] /= w[y == c].sum()
        m = LogisticRegression(C=5.0, max_iter=150).fit(x, y, sample_weight=w * len(y) / len(np.unique(y)))
        out = np.full((len(ask), len(self.classes)), FLOOR)
        out[:, m.classes_] = np.maximum(m.predict_proba(self._small(ask)), FLOOR)
        return out / out.sum(1, keepdims=True)


def meaning(said: np.ndarray, answers: np.ndarray, ask: np.ndarray, classes: list[str]) -> np.ndarray:
    """What the detector's word turned out to be in the training scenes ("Top" is often a tank top)."""
    y = np.array([classes.index(a) if a in classes else -1 for a in answers])
    usual = np.bincount(y[y >= 0], minlength=len(classes)) + 0.5
    usual = usual / usual.sum()
    out = np.array([np.bincount(y[(y >= 0) & (said == s)], minlength=len(classes)) + 3 * usual for s in ask])
    return out / out.sum(1, keepdims=True)


PATTERN = re.compile(r"strip|check|plaid|floral|print|pattern|leopard|zebra|gingham|argyle|polka|jacquard|tie.?dye|camo|مقلم|كارو", re.I)


@dataclass
class Terms:
    """[garment, photo] parts of the points."""
    type: np.ndarray
    close: np.ndarray
    colour: np.ndarray
    looks: np.ndarray

    def stack(self, i, p) -> np.ndarray:
        return np.stack([self.type[i, p], self.close[i, p], self.colour[i, p], self.looks[i, p]], -1)

    def by_weights(self, colour: float, looks: float) -> np.ndarray:
        return self.type + colour * self.colour + looks * self.looks


class Combined:
    def __init__(self, runner, embedders: tuple[str, ...] = ("fashion_siglip",)):
        from sceneseen.commercial.clip_colour import ClipColour

        from .embedders import _unit, adjustment

        self.r, self.items, rows = runner, runner.items, runner.rows
        self.rows, get = rows, runner.bench.get
        items = self.items
        self.types = [t for t in [*TYPES, *LOWER, *WHOLE] if (runner.answer_types == t).sum() >= 3]
        self.colours = [*rows.tax.data["colors"], "multi"]
        main = get("embedder", "fashion_siglip")
        scans = {e: get("embedder", e).garments(items) for e in embedders}
        photos = {e: get("embedder", e).catalogue(rows) for e in embedders}
        read = ClipColour(main.load())
        seen = np.array([c for c, _ in read.read(photos["fashion_siglip"])], object)       # the colour in each photo
        same = np.unique([f"{p}|{c}" for p, c in zip(rows.row_product, seen)], return_inverse=True)[1]
        w = adjustment(photos["fashion_siglip"].astype(np.float64), same, 3.0)
        scans["adjusted"], photos["adjusted"] = _unit(scans["fashion_siglip"] @ w), _unit(photos["fashion_siglip"] @ w)
        self.scans = scans

        self.body = np.array([g.slot in ("top", "bottom") for g in items])
        self.true_type = np.array([g.true_type for g in items], object)
        self.true_colour = np.array([g.true_colour for g in items], object)
        self.said = np.array([g.label for g in items], object)
        self.groups = runner.groups

        rng, of_row = np.random.default_rng(0), runner.answer_types[rows.row_product]
        self.of_row = of_row
        few = lambda mask: rng.permutation(np.where(mask)[0])[:250]
        pick = np.concatenate([few(of_row == t) for t in self.types])
        one = np.array([sorted(c)[0] if len(c) == 1 else "multi" if "multi" in c else "" for c in rows.colours], object)[rows.row_product]
        cpick = np.concatenate([few((one == c) & ((seen == c) | (c == "multi"))) for c in self.colours])
        self.type_learners = {e: Learner(photos[e][pick], of_row[pick], self.types) for e in photos}
        self.colour_learners = {e: Learner(photos[e][cpick], one[cpick], self.colours) for e in photos}

        # What needs no learning: the detector, the closest products' types, the colour words.
        looks, _ = rows.similarity(scans["adjusted"], photos["adjusted"])
        self.app = runner.names("app")
        self.ready_type = [self._detector(), self._neighbours(looks)]
        said = runner.colours("fashion_siglip")
        n = len(self.colours)
        self.ready_colour = [np.array([[s if c == name else (1 - s) / (n - 1) for name in self.colours] if c else [1 / n] * n
                                       for c, s in said]) + 1e-3]
        self.at = np.array([self.types.index(t) if t in self.types else -1 for t in of_row])
        self.listed = np.array([[c in cs for c in self.colours] for cs in rows.colours], float)[rows.row_product]
        self.photo_colour = self._photo_colours(read, photos["fashion_siglip"])
        near = scans["adjusted"] @ photos["adjusted"].T
        self.looks = ((near - near.mean(1, keepdims=True)) / near.std(1, keepdims=True)).astype(np.float32)
        seen_as = self.photo_colour.argmax(1)
        self.right = np.array([(of_row == t) & (seen_as == self.colours.index(c)) for t, c in zip(self.true_type, self.true_colour)])

    def _photo_colours(self, read, photos: np.ndarray) -> np.ndarray:
        """[photo, colour] chances, the last one for a pattern. The shop's list only makes a colour more likely."""
        from sklearn.linear_model import LogisticRegression

        text, family = read._prompts()
        sims = photos @ text.T
        plain = softmax(np.stack([sims[:, family == j].max(1) for j in range(len(read.families))], 1) * 100.0)
        rows, rng = self.rows, np.random.default_rng(0)
        named = np.array([bool(PATTERN.search(n)) for n in rows.names])[rows.row_product]
        single = np.array([len(c) == 1 for c in rows.colours])[rows.row_product]
        a, b = (rng.permutation(np.where(m)[0])[:3000] for m in (named, single & ~named))
        m = LogisticRegression(C=5.0, max_iter=200).fit(photos[np.r_[a, b]], np.r_[np.ones(len(a)), np.zeros(len(b))])
        pattern = m.predict_proba(photos)[:, 1:]
        plain = plain * np.where(self.listed[:, :-1] > 0, 1.0, 0.2)
        return np.hstack([plain / plain.sum(1, keepdims=True) * (1 - pattern), pattern])

    def _detector(self) -> np.ndarray:
        out = np.full((len(self.items), len(self.types)), 1e-2)
        for i, names in enumerate(self.app):
            for a in names or []:
                known = [t for t in a.strict if t in self.types]
                for t in known:
                    out[i, self.types.index(t)] += a.score / len(known)
        return out / out.sum(1, keepdims=True)

    def _neighbours(self, looks: np.ndarray, k: int = 40) -> np.ndarray:
        of = self.r.answer_types
        common = np.array([(of == t).sum() for t in self.types]) ** 0.5
        out = np.full((len(self.items), len(self.types)), 1e-3)
        for i, s in enumerate(looks):
            for p in np.argsort(-s)[:k]:
                if of[p] in self.types:
                    j = self.types.index(of[p])
                    out[i, j] += np.exp(30 * (s[p] - s.max())) / common[j]
        return out / out.sum(1, keepdims=True)

    def chances(self, learn: np.ndarray, ask: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Type and colour chances of the garments `ask`, having seen the answers of the garments `learn` only."""
        assert not set(self.groups[learn]) & set(self.groups[ask]), "a scene is in both training and validation"
        b = learn[self.body[learn]]
        t = [m[ask] for m in self.ready_type] + [meaning(self.said[b], self.true_type[b], self.said[ask], self.types)]
        t += [m.chances(self.scans[e][b], self.true_type[b], self.scans[e][ask]) for e, m in self.type_learners.items()]
        c = [m[ask] for m in self.ready_colour]
        c += [m.chances(self.scans[e][learn], self.true_colour[learn], self.scans[e][ask]) for e, m in self.colour_learners.items()]
        return together(t), together(c)

    def terms(self, ask: np.ndarray, t: np.ndarray, c: np.ndarray) -> Terms:
        from backend.services.rating_rules import close_to

        near = np.array([[b in close_to(a) for b in self.types] for a in self.types], float)
        of = lambda p: np.where(self.at >= 0, np.log(p[:, np.maximum(self.at, 0)] + FLOOR), np.log(FLOOR))
        types, close = of(t), of(t @ near.T)
        for k, i in enumerate(ask):                       # shoes, bags, jewellery ...: the detector's word stands
            if not self.body[i]:
                strict = self.app[i][0].strict if self.app[i] else ()
                types[k] = np.where(np.isin(self.of_row, strict), 0, np.log(FLOOR))
                close[k] = np.log(FLOOR)
        return Terms(types, close, np.log(c @ self.photo_colour.T + 1e-3), self.looks[ask])

    def best(self, points: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """[garment, product] points of each product's best photo, and that photo's row."""
        rows, top = self.rows, np.maximum.reduceat(points, self.rows.start, axis=1)
        everywhere = np.arange(points.shape[1])
        photo = np.stack([np.minimum.reduceat(np.where(p == t[rows.row_product], everywhere, len(everywhere)), rows.start)
                          for p, t in zip(points, top)])
        return top, photo

    def six(self, points: np.ndarray) -> np.ndarray:
        """[garment, 6] the photos shown."""
        top, photo = self.best(points)
        return np.take_along_axis(photo, first(top), 1)


class Taste:
    """How likely is a Yes or Mid (and a Yes)? Learned from the ratings of the training scenes."""

    def __init__(self, x: np.ndarray, verdict: np.ndarray):
        from sklearn.linear_model import LogisticRegression

        self.mean, self.std = x.mean(0), x.std(0) + 1e-9
        z = (x - self.mean) / self.std
        self.models = [LogisticRegression(C=0.3, max_iter=500).fit(z, verdict >= v) for v in (1, 2)]

    def points(self, x: np.ndarray) -> np.ndarray:
        """0 = surely a No, 1 = surely a Yes; a Mid is worth half."""
        z = (x - self.mean) / self.std
        return sum(1 / (1 + np.exp(-(z @ m.coef_[0] + m.intercept_[0]))) for m in self.models) / 2


def first(points: np.ndarray, k: int = TOP) -> np.ndarray:
    return np.argsort(-points, 1, kind="stable")[:, :k]


def one_deal(c: Combined, seed: int, ratings: list[tuple[int, int, int]], folds: int = 5) -> dict:
    """Every garment is validated once. ratings: (garment, photo that was rated, verdict).
    Returns the six photos each way picks, and points for every rated photo."""
    n = len(c.items)
    fold, rated = grouped_folds(c.groups, folds, seed), np.array(ratings)
    top = {w: np.zeros((n, TOP), int) for w in WAYS}
    points = {w: np.zeros(len(rated)) for w in top}
    chosen, type_chance, colour_chance = [], np.zeros((n, len(c.types))), np.zeros((n, len(c.colours)))
    for f in range(folds):
        learn, ask = np.where(fold != f)[0], np.where(fold == f)[0]
        t, k = np.zeros((n, len(c.types))), np.zeros((n, len(c.colours)))
        inner = grouped_folds(c.groups[learn], 4, seed + 100)
        for g in range(4):
            t[learn[inner == g]], k[learn[inner == g]] = c.chances(learn[inner != g], learn[inner == g])
        t[ask], k[ask] = c.chances(learn, ask)
        type_chance[ask], colour_chance[ask] = t[ask], k[ask]
        a, b = c.terms(learn, t[learn], k[learn]), c.terms(ask, t[ask], k[ask])
        hits = [np.take_along_axis(c.right[learn], c.six(a.by_weights(*w)), 1).mean() for w in WEIGHTS]
        chosen.append(WEIGHTS[int(np.argmax(hits))])
        where = np.full(n, -1)
        where[learn] = np.arange(len(learn))
        mine = np.isin(rated[:, 0], learn)
        taste = Taste(a.stack(where[rated[mine, 0]], rated[mine, 1]), rated[mine, 2])
        s = {"labels": b.by_weights(*chosen[-1]), "ratings": taste.points(b.stack(slice(None), slice(None)))}
        products, _ = c.best(s["labels"])
        listed = np.zeros(products.shape, bool)
        np.put_along_axis(listed, first(products, SHORTLIST), True, 1)
        s["both"] = s["ratings"] + 10 * listed[:, c.rows.row_product]
        where[:] = -1
        where[ask] = np.arange(len(ask))
        for w, v in s.items():
            top[w][ask] = c.six(v)
            points[w][~mine] = v[where[rated[~mine, 0]], rated[~mine, 1]]
    return {"top": top, "taste": taste.models[0].coef_[0].round(2), "points": points, "weights": chosen, "type": type_chance, "colour": colour_chance}


def pairs_right(ratings: list[tuple[int, int, int]], points: np.ndarray) -> tuple[float, int]:
    """Of two products rated differently for one garment, how often the better-rated one has more points."""
    won, n = 0.0, 0
    for i in {r[0] for r in ratings}:
        mine = [(r[2], p) for r, p in zip(ratings, points) if r[0] == i]
        for (v, p), (w, q) in itertools.combinations(mine, 2):
            if v != w:
                n += 1
                won += 0.5 if p == q else float((p > q) == (v > w))
    return 100 * won / max(n, 1), n


def scores(c: Combined, top: np.ndarray) -> dict[str, np.ndarray]:
    """top: photos; -1 where fewer than six are shown."""
    hit = np.take_along_axis(c.right, np.maximum(top, 0), 1) & (top >= 0)
    kind = np.array([[p >= 0 and c.of_row[p] == t for p in row] for row, t in zip(top, c.true_type)])
    return {"share of the six right": hit.mean(1), "one right in the top 3": hit[:, :3].any(1).astype(float),
            "all six right": hit.all(1).astype(float), "none right": (~hit.any(1)).astype(float), "right type": kind.mean(1)}


def report(runner, deals: int = 3, embedders: tuple[str, ...] = ("fashion_siglip",)) -> dict:
    from .data import raters

    c = Combined(runner, embedders)
    where = {g.id: i for i, g in enumerate(c.items)}
    people, claude = ([(where[g], c.rows.start[c.rows.position[p]], v) for g, p, v in rs if g in where and p in c.rows.position] for rs in raters())
    ratings = people + claude
    runs = [one_deal(c, s, ratings) for s in range(deals)]
    looks, closest = runner.similar("fashion_siglip")
    app = np.array([([closest[i, p] for p in ps] + [-1] * TOP)[:TOP] for i, ps in enumerate(runner.products(runner.bench.app))])
    today = scores(c, app)
    print(f"{len(c.items)} garments, {len(np.unique(c.groups))} scenes; {len(people)} ratings by people, {len(claude)} by Claude. "
          f"Every score is on scenes left out of the learning, averaged over {deals} deals.\n")
    print(f"{'':26}{'today':>8}" + "".join(f"{'learned from ' + w:>36}" for w in WAYS))
    for m in today:
        line = f"{m:26}{100 * today[m].mean():8.1f}"
        for w in WAYS:
            mine = np.mean([scores(c, r["top"][w])[m] for r in runs], 0)
            d, lo, hi = difference(today[m], mine, c.groups)
            line += f"{100 * mine.mean():.1f}  {d:+.1f} ({lo:+.1f} to {hi:+.1f})".rjust(36)
        print(line)
    looks = np.array([looks[i, c.rows.row_product[p]] for i, p, _ in ratings])
    print("\nOf two rated products of one garment, how often the better one is put first (50 = a coin toss):")
    for who, a, b in (("people", 0, len(people)), ("Claude", len(people), len(ratings))):
        mine = [np.mean([pairs_right(ratings[a:b], r["points"][w][a:b])[0] for r in runs]) for w in WAYS]
        alone, n = pairs_right(ratings[a:b], looks[a:b])
        print(f"  {who:8} looks alone {alone:.0f}, " + ", ".join(f"{w} {m:.0f}" for w, m in zip(WAYS, mine)) + f"   ({n} pairs)")
    at = np.array([c.types.index(t) if t in c.types else -1 for t in c.true_type])
    print(f"\ntype right first {100 * np.mean([(r['type'].argmax(1) == at)[c.body].mean() for r in runs]):.0f}, "
          f"colour right first {100 * np.mean([(np.array(c.colours, object)[r['colour'].argmax(1)] == c.true_colour).mean() for r in runs]):.0f}; "
          f"weights chosen (colour, looks): {[w for r in runs for w in r['weights']]}")
    print("what the ratings model listens to (type, close type, colour in the photo, looks):", runs[0]["taste"])
    return {"combined": c, "runs": runs, "app": app, "ratings": ratings, "people": len(people)}
