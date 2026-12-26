"""Yes, Mid or No from what is wrong with a result, so two people who see the same thing give the same rating.

The wording is in docs/LABELLING_RULES.md. A person says what is off; this works out the rating:
    Yes   type, colour and style are right
    Mid   two of them are right (a type that is off must be a close one)
    No    anything else
"""
from __future__ import annotations

from ..schemas import Verdict

REASONS = {                                      # id: (group, what the page shows)
    "close_type": ("Type", "Close type"),
    "wrong_type": ("Type", "Wrong type"),
    "colour": ("Colour", "Different colour"),
    "pattern": ("Style", "Pattern"),
    "sleeves": ("Style", "Sleeves"),
    "fit": ("Style", "Length or fit"),
    "neckline": ("Style", "Neckline or closure"),
    "material": ("Style", "Material"),
}
SMALL = {"sleeves", "fit", "neckline", "material"}      # one of these alone is still the same style

CLOSE_TYPES = [("shirt", "overshirt"), ("overshirt", "jacket"), ("jacket", "blazer"), ("jacket", "coat"),
               ("sweater", "cardigan"), ("sweater", "sweatshirt"), ("sweater", "knit_top"), ("sweatshirt", "hoodie"),
               ("tshirt", "polo"), ("tshirt", "long_sleeve_tee"), ("tank_top", "top"), ("trousers", "jeans"),
               ("trousers", "sweatpants"), ("shorts", "denim_shorts")]


def close_to(product_type: str) -> list[str]:
    return [b if a == product_type else a for a, b in CLOSE_TYPES if product_type in (a, b)]


def verdict(reasons: set[str]) -> Verdict:
    unknown = reasons - REASONS.keys()
    if unknown:
        raise ValueError(f"unknown reasons: {', '.join(sorted(unknown))}")
    if {"close_type", "wrong_type"} <= reasons:
        raise ValueError("a type is either close or wrong")
    if "wrong_type" in reasons:
        return Verdict.no
    style_off = "pattern" in reasons or len(reasons & SMALL) >= 2
    off = ("close_type" in reasons) + ("colour" in reasons) + style_off
    return (Verdict.yes, Verdict.mid, Verdict.no)[min(off, 2)]
