"""The six swappable parts of matching, and the registry that finds them by name.

    namer      garment crop -> what it is                    (which product types are searched)
    embedder   image -> vector                               (which products look alike)
    colour     garment -> colour and how sure                (moves products up or down)
    typing     product -> what type it is                    (which products each name may bring up)
    words      product name -> does it fit the garment      (moves products up or down)
    search     names + similarities + colour -> products     (how the names are used)

A new model is one class with @part("namer", "my_model") and one entry in config.toml.
"""
from __future__ import annotations

import tomllib
from dataclasses import dataclass
from pathlib import Path

CONFIG = Path(__file__).with_name("config.toml")
KINDS = {"namer": "namers", "embedder": "embedders", "colour": "colours", "typing": "typings", "words": "words", "search": "searches"}
_CLASSES: dict[tuple[str, str], type] = {}


@dataclass(frozen=True)
class Name:
    """One guess at what a garment is, as catalogue types: `strict` are searched first, `broad` only fill gaps."""
    label: str
    score: float
    strict: tuple[str, ...]
    broad: tuple[str, ...] = ()


@dataclass(frozen=True)
class Pipeline:
    namer: str
    embedder: str
    colour: str
    search: str
    typing: str = "brand"
    words: str = "none"

    @property
    def title(self) -> str:
        return " + ".join((self.namer, self.embedder, self.colour, self.search, self.typing, self.words))


def part(kind: str, use: str):
    if kind not in KINDS:
        raise ValueError(f"unknown part '{kind}'")

    def register(cls):
        _CLASSES[(kind, use)] = cls
        return cls
    return register


class Bench:
    """Builds each configured part once, when first asked for."""

    def __init__(self, config: dict | Path = CONFIG):
        from . import colours, embedders, namers, searches, type_models, typings, words  # noqa: F401  (they register themselves)

        self.config = config if isinstance(config, dict) else tomllib.loads(config.read_text(encoding="utf-8"))
        self._built: dict[tuple[str, str], object] = {}
        self.rows = self.answer_types = None           # set by the runner, for parts that learn from the catalogue

    def get(self, kind: str, name: str):
        if (kind, name) not in self._built:
            entries = self.config.get(KINDS[kind], {})
            if name not in entries:
                raise KeyError(f"no {kind} called '{name}' in the config (there are: {', '.join(entries) or 'none'})")
            options = dict(entries[name])
            use = options.pop("use")
            if (kind, use) not in _CLASSES:
                raise KeyError(f"{kind} '{name}' uses '{use}', which no class registers")
            self._built[(kind, name)] = _CLASSES[(kind, use)](self, name, **options)
        return self._built[(kind, name)]

    @property
    def app(self) -> Pipeline:
        return Pipeline(**self.config["app"])

    def grid(self, **only: list[str] | None) -> list[Pipeline]:
        """Every combination of the parts in [grid], the app's own first. `only` narrows a part, e.g. namer=["app"]."""
        pick = {k: only.get(k) or self.config["grid"][many] for k, many in KINDS.items()}
        out = [self.app]
        for n in pick["namer"]:
            for e in pick["embedder"]:
                for c in pick["colour"]:
                    for s in pick["search"]:
                        for t in pick["typing"]:
                            for w in pick["words"]:
                                p = Pipeline(n, e, c, s, t, w)
                                if p not in out:
                                    out.append(p)
        return out
