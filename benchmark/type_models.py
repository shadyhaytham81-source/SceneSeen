"""Which upper-body garment is it? A tree of questions, and the plain model it has to beat.

The app's detector still decides the easy part (clothing or not, which half of the body). Only garments it calls an
upper-body type are asked about here; the rest keep the app's name.

    flat      one choice between all 17 types: the control. Both see the same picture and learn from the same examples,
              so a difference between them comes from the tree and nothing else.
    tree      a choice at every split; a type's chance is the product of the choices on the way to it.

    by = "words"      compare the picture with sentences ("a garment with a hood"); nothing is learned
    by = "photos"     learn from the catalogue's photos (typed by the shop's words)
    by = "scans"      the same plus our labelled scans. Always scored on scenes it did not learn from.

    stop = "sure"     search the likeliest types until they cover `cover` of the chance (at most `most` types)
    stop = "split"    walk down the tree and stop at the first split that is not clear: search everything below it
    app_share         how much of the final chance comes from the app's own detector
"""
from __future__ import annotations

import numpy as np

from .data import Garment
from .parts import Name, part

# A split: {branch: (sentences that describe it, subtree or type)}. Written from docs/LABELLING_RULES.md before any score.
TREE = {
    "opens all the way down the front": (["a garment that opens all the way down the front", "an open front garment with buttons or a zip"], {
        "collar and buttons": (["a shirt with a collar and buttons"], {
            "thin": (["a thin button-up shirt or blouse"], "shirt"),
            "thick": (["a thick overshirt worn open over another top"], "overshirt")}),
        "knitted": (["a knitted cardigan with buttons"], "cardigan"),
        "no sleeves": (["a sleeveless vest or waistcoat worn over a top"], "vest"),
        "outerwear": (["a jacket, blazer or coat"], {
            "lapels": (["a tailored blazer with lapels"], "blazer"),
            "long": (["a long coat reaching the thighs or lower"], "coat"),
            "short": (["a short jacket ending at the waist or hip"], "jacket")})}),
    "closed front": (["a garment pulled on over the head", "a top with a closed front"], {
        "knitted": (["a knitted garment with visible stitches or ribs"], {
            "thick": (["a thick knitted sweater"], "sweater"),
            "thin": (["a thin close-fitting knit top"], "knit_top")}),
        "sweatshirt fabric": (["a garment in thick soft sweatshirt fabric"], {
            "hood": (["a hoodie with a hood"], "hoodie"),
            "no hood": (["a sweatshirt without a hood"], "sweatshirt")}),
        "light fabric": (["a light jersey top or t-shirt"], {
            "collar": (["a polo shirt with a collar and a short button opening"], "polo"),
            "no sleeves": (["a sleeveless tank top"], "tank_top"),
            "short sleeves": (["a short-sleeved t-shirt without a collar"], "tshirt"),
            "long sleeves": (["a long-sleeved t-shirt"], "long_sleeve_tee"),
            "sports kit": (["a football jersey or sports kit top"], "jersey"),
            "fashion top": (["a corset, off-shoulder or wrap top"], "top")})}),
}


def leaves(node) -> list[str]:
    return [node] if isinstance(node, str) else [t for _, sub in node.values() for t in leaves(sub)]


TYPES = leaves(TREE)


def _sentences(node, out: dict) -> dict:
    for says, sub in node.values():
        if isinstance(sub, str):
            out[sub] = says
        else:
            _sentences(sub, out)
    return out


SAYS = _sentences(TREE, {})                       # type -> its sentences, for the plain model


def softmax(x: np.ndarray) -> np.ndarray:
    e = np.exp(x - x.max(1, keepdims=True))
    return e / e.sum(1, keepdims=True)


def grouped_folds(groups: np.ndarray, folds: int = 5, seed: int = 0) -> np.ndarray:
    """Which fold each garment is in; a scene is never split between learning and scoring."""
    ids = np.random.default_rng(seed).permutation(np.unique(groups))
    where = {g: i % folds for i, g in enumerate(ids)}
    return np.array([where[g] for g in groups])


class Chooser:
    """Chances over the branches of one split (or over all types, for the plain model)."""

    def __init__(self, options: list[list[str]], sentences: list[list[str]], by: str, embed_text):
        self.options, self.by = options, by
        if by == "words":
            self.text = [embed_text(s) for s in sentences]

    def learn(self, x: np.ndarray, types: np.ndarray, weight: np.ndarray) -> None:
        from sklearn.linear_model import LogisticRegression

        side = {t: i for i, o in enumerate(self.options) for t in o}
        use = np.isin(types, list(side))
        y, w = np.array([side[t] for t in types[use]]), weight[use].copy()
        for c in np.unique(y):                               # every branch counts the same, however common in the shops
            w[y == c] /= w[y == c].sum()
        self.model = LogisticRegression(C=10.0, max_iter=300).fit(x[use], y, sample_weight=w * use.sum() / len(self.options))

    def chances(self, x: np.ndarray) -> np.ndarray:
        if self.by == "words":
            return softmax(100.0 * np.stack([(x @ t.T).max(1) for t in self.text], 1))
        return self.model.predict_proba(x)


class TypeModel:
    """type chances per picture, by a tree or by one flat choice."""

    def __init__(self, tree: bool, by: str, embed_text=None):
        self.tree, self.by, self.splits = tree, by, []
        if tree:
            self._add(TREE, embed_text)
        else:
            self.splits = [Chooser([[t] for t in TYPES], [SAYS[t] for t in TYPES], by, embed_text)]

    def _add(self, node, embed_text) -> None:
        self.splits.append(Chooser([leaves(sub) for _, sub in node.values()], [s for s, _ in node.values()], self.by, embed_text))
        for _, sub in node.values():
            if not isinstance(sub, str):
                self._add(sub, embed_text)

    def learn(self, x, types, weight) -> None:
        for s in self.splits:
            s.learn(x, types, weight)

    def chances(self, x: np.ndarray) -> np.ndarray:
        out = np.ones((len(x), len(TYPES)))
        for s in self.splits:
            p = s.chances(x)
            for i, o in enumerate(s.options):
                out[:, [TYPES.index(t) for t in o]] *= p[:, [i]]
        return out


def until_sure(p: np.ndarray, cover: float, most: int) -> list[str]:
    order = np.argsort(-p, kind="stable")
    need = int(np.searchsorted(np.cumsum(p[order]) / p.sum(), cover - 1e-9)) + 1
    return [TYPES[i] for i in order[:min(need, most)]]


def walk_down(p: np.ndarray, clear: float) -> list[str]:
    chance = lambda node: sum(p[TYPES.index(t)] for t in leaves(node))
    node = TREE
    while not isinstance(node, str):
        best = max((sub for _, sub in node.values()), key=chance)
        if chance(best) < clear * chance(node):
            break
        node = best
    return sorted(leaves(node), key=lambda t: -p[TYPES.index(t)])


@part("namer", "types")
class UpperBody:
    def __init__(self, bench, name: str, tree: bool, by: str, embedder: str, otherwise: str, stop: str = "sure",
                 app_share: float = 0.0, cover: float = 0.6, most: int = 4, clear: float = 0.6, scan_weight: float = 20.0):
        if by not in ("words", "photos", "scans") or stop not in ("sure", "split") or (stop == "split" and not tree):
            raise ValueError(f"namer '{name}': unknown `by` or `stop`")
        self.bench, self.tree, self.by, self.stop = bench, tree, by, stop
        self.embedder, self.otherwise = bench.get("embedder", embedder), otherwise
        self.app_share, self.cover, self.most, self.clear, self.scan_weight = app_share, cover, most, clear, scan_weight

    def _examples(self) -> tuple[np.ndarray, np.ndarray]:
        """At most 500 catalogue photos per type, a few per product."""
        rows = self.bench.rows
        types = self.bench.answer_types[rows.row_product]
        x, rng, pick = self.embedder.catalogue(rows), np.random.default_rng(0), []
        for t in TYPES:
            mine = rng.permutation(np.where(types == t)[0])
            pick += list(mine[:500])
        return x[pick], types[pick]

    def chances(self, items: list[Garment]) -> np.ndarray:
        x = self.embedder.garments(items)
        if self.by == "words":
            return TypeModel(self.tree, "words", self.embedder.load().embed_text).chances(x)
        cx, ct = self._examples()
        if self.by == "photos":
            m = TypeModel(self.tree, "photos")
            m.learn(cx, ct, np.ones(len(cx)))
            return m.chances(x)
        truth, fold = np.array([g.true_type for g in items], object), grouped_folds(np.array([g.group for g in items]))
        out = np.zeros((len(items), len(TYPES)))
        for f in np.unique(fold):
            known, m = fold != f, TypeModel(self.tree, "scans")
            m.learn(np.vstack([cx, x[known]]), np.concatenate([ct, truth[known]]),
                    np.concatenate([np.ones(len(cx)), np.full(known.sum(), self.scan_weight)]))
            out[~known] = m.chances(x[~known])
        return out

    def names(self, items: list[Garment]) -> list[list[Name]]:
        app, p, out = self.bench.get("namer", self.otherwise).names(items), self.chances(items), []
        for old, chance in zip(app, p):
            said = [t for t in old[0].strict if t in TYPES] if old else []
            if not said or old[0].strict[0] not in TYPES:         # not an upper-body garment: the app's name stands
                out.append(old)
                continue
            prior = np.array([t in said for t in TYPES], float) / len(said)
            chance = (1 - self.app_share) * chance / chance.sum() + self.app_share * prior
            found = until_sure(chance, self.cover, self.most) if self.stop == "sure" else walk_down(chance, self.clear)
            rest = tuple(t for t in dict.fromkeys([*old[0].strict, *old[0].broad]) if t not in found)
            out.append([Name(found[0], float(chance.max()), tuple(found), rest)])
        return out
