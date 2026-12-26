"""Ways to turn the names into a list of products.

search(names, best) gives product positions, best first. best(types, k): the k best products of those types.
"""
from __future__ import annotations

from typing import Callable

from .parts import Name, part

Best = Callable[[tuple[str, ...], int], list[int]]


def _join(*lists: list[int], k: int) -> list[int]:
    return list(dict.fromkeys(x for some in lists for x in some))[:k]


@part("search", "first_name")
class FirstName:
    """Trust the first name; its broader types only fill empty places (what the app does)."""

    def __init__(self, bench, name: str):
        pass

    def search(self, names: list[Name], best: Best, k: int) -> list[int]:
        if not names:
            return []
        found = best(names[0].strict, k)
        return found if len(found) >= k else _join(found, best(names[0].broad, k), k=k)


@part("search", "two_names")
class TwoNames:
    """If a second name is nearly as likely, places 2 and up alternate: the first name, the second, the first ..."""

    def __init__(self, bench, name: str, nearly: float = 0.5):
        self.nearly, self.first = nearly, FirstName(bench, name)

    def search(self, names: list[Name], best: Best, k: int) -> list[int]:
        a = self.first.search(names, best, k)
        other = next((n for n in names[1:] if n.score >= self.nearly * names[0].score
                      and not set(n.strict) <= set(names[0].strict)), None)
        if other is None:
            return a
        b = best(tuple(t for t in other.strict if t not in names[0].strict), k)
        mixed = [x for pair in zip(a, b) for x in pair]
        return _join(mixed, a, b, k=k)
