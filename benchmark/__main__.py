"""python -m benchmark [run | check | speed | list | labels | combined]     see README.md"""
from __future__ import annotations

import argparse
import json
import logging
from datetime import date

import numpy as np

from .data import CACHE, LABELS, ROOT, SCANS, CatalogueRows, Garment, garments
from .parts import KINDS, Bench, Pipeline
from .score import METRICS, TOP, difference, honest_best, outcomes, taste

REPORT = ROOT / "reports" / "model_benchmark"


CHECKED = CACHE / "checked_types.json"           # product id -> the type a person saw in its photos


def answer_types(rows) -> np.ndarray:
    """What every combination is marked by, whatever types it searched with: a person's answer, else the shop's words."""
    from .typings import BrandWords

    words = BrandWords(None, "", first=["tshirt"])
    words.prepare(rows)
    types = words.types.astype(object)
    if CHECKED.exists():
        for p, t in json.loads(CHECKED.read_text(encoding="utf-8")).items():
            if p in rows.position:
                types[rows.position[p]] = t
    return types


class Runner:
    """Runs combinations; what two combinations share (names, vectors, colours) is worked out once."""

    def __init__(self, bench: Bench, rows=None, items: list[Garment] | None = None):
        self.bench, self.rows = bench, rows or CatalogueRows()
        self.items = items if items is not None else garments(self.rows.ids_by_name)
        self.groups = np.array([g.group for g in self.items])
        self.answer_types = answer_types(self.rows)
        bench.rows, bench.answer_types = self.rows, self.answer_types
        self._names, self._similar, self._colours, self._words = {}, {}, {}, {}

    def names(self, n: str):
        if n not in self._names:
            self._names[n] = self.bench.get("namer", n).names(self.items)
        return self._names[n]

    def similar(self, e: str):
        if e not in self._similar:
            model = self.bench.get("embedder", e)
            self._similar[e] = (model.scores(self.items, self.rows) if hasattr(model, "scores") else
                                self.rows.similarity(model.garments(self.items), model.catalogue(self.rows)))
        return self._similar[e]

    def colours(self, c: str):
        if c not in self._colours:
            self._colours[c] = self.bench.get("colour", c).read(self.items)
        return self._colours[c]

    def words(self, w: str, e: str, c: str):
        if (w, e, c) not in self._words:
            self._words[(w, e, c)] = self.bench.get("words", w).points(self.items, self.rows, self.colours(c), self.similar(e)[0])
        return self._words[(w, e, c)]

    def typing(self, t: str):
        model = self.bench.get("typing", t)
        model.prepare(self.rows)
        return model

    def products(self, p: Pipeline) -> list[list[int]]:
        """Per garment, the positions of the products shown."""
        score, best_row = self.similar(p.embedder)
        score = score + self.words(p.words, p.embedder, p.colour)
        search, out = self.bench.get("search", p.search), []
        typing = self.typing(p.typing)
        for i, (names, (colour, sure)) in enumerate(zip(self.names(p.namer), self.colours(p.colour))):
            total = score[i] + self.rows.colour_moves(colour)[best_row[i]] * min(max(sure, 0.0), 1.0)

            def best(types: tuple[str, ...], k: int) -> list[int]:
                sure_of = typing.belongs(types)
                allowed = np.where(sure_of > 0)[0]
                points = total[allowed] + (typing.strength or 0.0) * sure_of[allowed]
                return allowed[np.argsort(-points, kind="stable")[:k]].tolist()
            out.append(search.search(names, best, TOP))
        return out

    def run(self, p: Pipeline) -> dict[str, np.ndarray]:
        return outcomes(self.items, self.products(p), self.names(p.namer), self.colours(p.colour),
                        self.answer_types, self.rows.colours)


def refresh_labels() -> None:
    """Copy the team's current labels and reasoned ratings, so runs until the next copy measure the same thing."""
    from backend.deps import get_feedback

    log = get_feedback()
    labels = {i: {k: t.get(k) for k in ("type", "colour", "skip")} for i, t in log.truth().items()}
    checks = [{k: c[k] for k in ("item_id", "product_id", "contributor", "reasons", "verdict")} for c in log.checks()]
    CACHE.mkdir(parents=True, exist_ok=True)
    LABELS.write_text(json.dumps({"date": str(date.today()), "labels": labels, "ratings": checks}, indent=1), encoding="utf-8")
    known = {r["id"] for r in json.loads((SCANS / "scans.json").read_text(encoding="utf-8"))}
    new = sum(i not in known and not t["skip"] for i, t in labels.items())
    print(f"{len(labels)} labels and {len(checks)} ratings copied to {LABELS}")
    if new:
        print(f"{new} labelled garments were scanned after the export in {SCANS}: export again to include them")


def check(runner: Runner) -> None:
    """Does the "app" combination give exactly the products the app's own code gives?"""
    from backend.eval_scans import VERSIONS, Crop, Evaluator

    theirs = Evaluator(runner.rows.app, runner.bench.get("embedder", runner.bench.app.embedder).load())
    version, ours, same, firsts = VERSIONS[0], runner.products(runner.bench.app), 0, 0
    for g, mine in zip(runner.items, ours):
        item = {"label": g.label, "category": g.category, "colour": None}
        r = theirs.run(version, Crop(g.id, g.image(), g.inner, item, {}))
        want = [x["product_id"] for x in r["results"]]
        got = [str(runner.rows.products[p]) for p in mine]
        same += want == got
        firsts += want[:3] == got[:3]
    n = len(runner.items)
    print(f"same six products in the same order: {same}/{n}; same top 3: {firsts}/{n}")
    if firsts < 0.98 * n:
        raise SystemExit("The benchmark does not reproduce the app: fix this before trusting any comparison.")


def speed(runner: Runner) -> dict[str, float]:
    cfg, out = runner.bench.config["grid"], {}
    for kind in ("namer", "embedder"):
        for name in cfg[KINDS[kind]]:
            model = runner.bench.get(kind, name)
            if hasattr(model, "milliseconds"):
                out[name] = model.milliseconds(runner.items)
                print(f"{kind} {name}: {out[name]} ms per garment", flush=True)
    return out


def distinct(runner: Runner, pipelines: list[Pipeline]) -> list[Pipeline]:
    """Without the combinations that show exactly what an earlier one shows (two_names when a namer only gives one)."""
    seen: dict[tuple, Pipeline] = {}
    for p in pipelines:
        shown = tuple(map(tuple, runner.products(p)))
        seen.setdefault((p.namer, p.embedder, p.colour, p.typing, p.words, shown), p)
    return list(seen.values())


def report(runner: Runner, pipelines: list[Pipeline], save: bool) -> None:
    pipelines = distinct(runner, pipelines)
    results = {p: runner.run(p) for p in pipelines}
    app, n = results[runner.bench.app], len(runner.items)
    pct = lambda a: round(100 * float(a.mean()), 1)
    lines = [f"# Model benchmark, {date.today()}", "",
             f"{n} labelled garments from {len(np.unique(runner.groups))} scenes, {len(runner.rows.products):,} products. "
             "Percent of garments; the first row is the app today.", "",
             "| What is it | Looks like | Colour | Search | Product types | Product name | Type + colour, top 3 | Against the app (95 % range) | Type, top 3 | First result | Top 6 | Share of the six right | Colour named |",
             "|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    data = []
    ranked = sorted(pipelines[1:], key=lambda p: -results[p]["top3_both"].mean())
    for p in [pipelines[0], *ranked]:
        r, (d, lo, hi) = results[p], difference(app["top3_both"], results[p]["top3_both"], runner.groups)
        gain = "" if p == pipelines[0] else f"{d:+.1f} ({lo:+.1f} to {hi:+.1f})"
        lines.append(f"| {p.namer} | {p.embedder} | {p.colour} | {p.search} | {p.typing} | {p.words} | {pct(r['top3_both'])} | {gain} | {pct(r['top3_type'])} "
                     f"| {pct(r['first_both'])} | {pct(r['top6_both'])} | {pct(r['share6_both'])} | {pct(r['colour'])} |")
        data.append({**p.__dict__, **{m: pct(v) for m, v in r.items()}, "gain": round(d, 1), "low": round(lo, 1), "high": round(hi, 1)})
    honest = honest_best(np.array([results[p]["top3_both"] for p in pipelines]), runner.groups)
    lines += ["", f"Picking the winner on some scenes and scoring it on others gives **{honest:.1f}** (app: {pct(app['top3_both'])}). "
              "Trust this over the top row: the best of many is partly luck.", "", "## Yes / Mid / No ratings", "",
              "How often the better-rated of two products looks closer to the model (50 = a coin toss). The rated products "
              "were chosen by the app's model, so this is a rough guide.", ""]
    for e in dict.fromkeys(p.embedder for p in pipelines):
        t, pairs = taste(runner.items, runner.similar(e)[0], runner.rows.position)
        lines.append(f"- {e}: {t:.1f} ({pairs} pairs)")
        data.append({"embedder": e, "taste": round(t, 1), "pairs": pairs})
    a = runner.bench.app
    swapped = lambda kind, name: runner.run(Pipeline(**{**a.__dict__, kind: name}))
    lines += ["", "## One part swapped, everything else as in the app", "",
              "| Part | Instead of | Type + colour, top 3 | Change (95 % range) |", "|---|---|---|---|"]
    for kind in KINDS:
        for name in dict.fromkeys(getattr(p, kind) for p in pipelines):
            rival = runner.bench.config.get("rivals", {}).get(name, getattr(a, kind))
            if name != rival:
                x, y = swapped(kind, rival)["top3_both"], swapped(kind, name)["top3_both"]
                d, lo, hi = difference(x, y, runner.groups)
                lines.append(f"| {name} | {rival} ({pct(x)}) | {pct(y)} | {d:+.1f} ({lo:+.1f} to {hi:+.1f}) |")
    lines += ["", "## Right type in the top 3, by garment", ""]
    namers = list(dict.fromkeys(p.namer for p in pipelines))
    lines += ["| Garment | How many | " + " | ".join(namers) + " |", "|---|---|" + "---|" * len(namers)]
    per = {m: swapped("namer", m)["top3_type"] for m in namers}
    truth = np.array([g.true_type for g in runner.items])
    for t in sorted(set(truth), key=lambda t: -(truth == t).sum()):
        if (truth == t).sum() >= 3:
            lines.append(f"| {t} | {(truth == t).sum()} | " + " | ".join(f"{per[m][truth == t].sum():.0f}" for m in namers) + " |")
    lines += ["", "What the columns mean:", "", *(f"- {k}: {v}" for k, v in METRICS.items())]
    print("\n".join(lines))
    if save:
        REPORT.parent.mkdir(exist_ok=True)
        REPORT.with_suffix(".md").write_text("\n".join(lines) + "\n", encoding="utf-8")
        REPORT.with_suffix(".json").write_text(json.dumps({"date": str(date.today()), "garments": n, "picked_fairly": round(honest, 1),
                                                           "rows": data}, indent=1) + "\n", encoding="utf-8")
        print(f"\nsaved to {REPORT}.md and .json")


def main() -> None:
    a = argparse.ArgumentParser(prog="python -m benchmark", description=__doc__)
    a.add_argument("do", nargs="?", default="run", choices=["run", "check", "speed", "list", "labels", "combined"])
    for kind, many in KINDS.items():
        a.add_argument(f"--{kind}", nargs="+", metavar="NAME", help=f"only these {many} (default: [grid] in config.toml)")
    a.add_argument("--no-save", action="store_true", help="print the report without writing it to reports/")
    o = a.parse_args()
    logging.getLogger("sceneseen").setLevel(logging.ERROR)
    if o.do == "labels":
        return refresh_labels()
    bench = Bench()
    pipelines = bench.grid(**{k: getattr(o, k) for k in KINDS})
    if o.do == "list":
        print("\n".join(p.title for p in pipelines))
        return
    runner = Runner(bench)
    if o.do == "check":
        check(runner)
    elif o.do == "combined":
        from .combined import report as combined

        combined(runner)
    elif o.do == "speed":
        speed(runner)
    else:
        report(runner, pipelines, save=not o.no_save)


if __name__ == "__main__":
    main()
