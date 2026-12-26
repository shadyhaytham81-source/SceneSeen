"""What the viewer app looks for in a photo, and which of the detector's guesses it keeps.

The studio (sceneseen/commercial/taxonomy.py) wants few false finds, so it only trusts confident detections. A viewer
wants every garment in the shot, so this list asks for more kinds of clothing and accepts weaker guesses, as long as
somebody is wearing them. To find more or less, change the `least` values.
"""
from __future__ import annotations

from dataclasses import dataclass

Boxed = tuple[str, float, list[float]]            # prompt, score, [x1, y1, x2, y2] as fractions of the photo


@dataclass(frozen=True)
class Wear:
    prompt: str                   # what the detector is asked for
    label: str                    # what the viewer reads
    category: str                 # product type searched in the catalogues (sceneseen/commercial/product_taxonomy.json)
    slot: str                     # garments in one slot compete for the same place on the body
    least: float                  # weakest detection kept
    colour: bool = True           # name the colour ("Red blouse")


def _slot(slot: str, least: float, *rows: tuple[str, str, str], colour: bool = True) -> list[Wear]:
    return [Wear(prompt, label, category, slot, least, colour) for prompt, label, category in rows]


WARDROBE: dict[str, Wear] = {w.prompt: w for w in [
    *_slot("top", 0.20,
           ("shirt", "Shirt", "shirt"), ("button-down shirt", "Shirt", "shirt"), ("blouse", "Blouse", "shirt"),
           ("t-shirt", "T-shirt", "tshirt"), ("polo shirt", "Polo shirt", "polo"), ("tank top", "Tank top", "tank_top"),
           ("sweater", "Sweater", "sweater"), ("hoodie", "Hoodie", "hoodie"), ("cardigan", "Cardigan", "cardigan"),
           ("jacket", "Jacket", "jacket"), ("coat", "Coat", "coat"), ("vest", "Vest", "vest"),
           ("suit jacket", "Suit jacket", "suit"), ("blazer", "Blazer", "suit"), ("dress", "Dress", "dress"),
           ("robe", "Robe", "dress"), ("pajamas", "Pajamas", "pajama_set"),
           ("uniform", "Top", "tshirt"), ("clothing", "Top", "tshirt")),
    *_slot("bottom", 0.22,
           ("trousers", "Trousers", "trousers"), ("jeans", "Jeans", "jeans"), ("shorts", "Shorts", "shorts"),
           ("skirt", "Skirt", "skirt")),
    *_slot("feet", 0.30,
           ("shoes", "Shoes", "shoes"), ("sneakers", "Sneakers", "sneakers"), ("boots", "Boots", "shoes"),
           ("sandals", "Sandals", "shoes"), ("high heels", "Heels", "shoes")),
    *_slot("head", 0.30, ("headscarf", "Headscarf", "bandana"), ("hat", "Hat", "hat"), ("baseball cap", "Cap", "hat")),
    *_slot("bag", 0.35, ("handbag", "Handbag", "handbag"), ("backpack", "Backpack", "backpack")),
    *_slot("eyes", 0.42, ("eyeglasses", "Eyeglasses", "eyeglasses"), ("sunglasses", "Sunglasses", "sunglasses"), colour=False),
    *_slot("wrist", 0.50, ("wristwatch", "Watch", "watch"), ("bracelet", "Bracelet", "jewelry"), colour=False),
    *_slot("jewellery", 0.50, ("necklace", "Necklace", "jewelry"), ("earrings", "Earrings", "jewelry"), colour=False),
]}
NO_COLOUR = {w.label for w in WARDROBE.values() if not w.colour}
GENERIC = {"uniform", "clothing"}                 # sure it is worn, not sure what it is
PEOPLE = ("person", "woman", "man")
# Asked for so that they claim their own boxes instead of becoming false garments.
DECOYS = ("sofa", "armchair", "chair", "bed", "pillow", "blanket", "curtain", "table", "lamp", "television", "car",
          "smartphone", "bottle", "mug", "face", "hair")
PROMPTS: list[str] = [*WARDROBE, *PEOPLE, *DECOYS]

SURE = 0.40                       # from here a garment counts even if nobody seems to wear it (a coat on a hanger)
PROMINENT = 0.03                  # share of the photo a person must fill to be given a weak guess
SMALLEST = {"top": 0.004, "bottom": 0.004}        # share of the photo; smaller ones are people far in the background
BACKGROUND = 0.2                  # someone under a fifth the size of the biggest person is in the background
STRAY = 0.05                      # nobody wears it and it is this small next to the biggest garment: a poster, a picture


def _area(b: list[float]) -> float:
    return max(0.0, b[2] - b[0]) * max(0.0, b[3] - b[1])


def _shared(a: list[float], b: list[float]) -> float:
    return _area([max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])])


def _same_place(a: list[float], b: list[float]) -> float:
    """Intersection over union."""
    s = _shared(a, b)
    return s / (_area(a) + _area(b) - s) if s else 0.0


def pick(found: list[Boxed], most: int) -> list[tuple[Wear, float, list[float]]]:
    """The garments worth showing, most prominent first."""
    people = [b for p, s, b in found if p in PEOPLE and s >= 0.15]
    decoys = [(s, b) for p, s, b in found if p in DECOYS]
    kept: list[tuple[Wear, float, list[float]]] = []
    for prompt, score, box in sorted(found, key=lambda f: -f[1]):
        wear = WARDROBE.get(prompt)
        if wear is None or score < wear.least or _area(box) < SMALLEST.get(wear.slot, 0.0):
            continue
        worn = any(_shared(box, p) >= 0.6 * _area(box) for p in people)
        if score < SURE and not worn:
            continue
        if any(s > score and _same_place(box, b) > 0.7 for s, b in decoys):
            continue
        if any(_repeats(wear, score, box, k) for k in kept):
            continue
        kept.append((wear, score, box))
    kept += _undressed(found, kept)
    kept = _foreground(found, kept)
    kept = [(_specific(w, b, found), s, b) for w, s, b in kept]
    return sorted(kept, key=lambda k: -k[1] * _area(k[2]) ** 0.25)[:most]


def _foreground(found: list[Boxed], kept: list[tuple[Wear, float, list[float]]]) -> list[tuple[Wear, float, list[float]]]:
    """Leave out people far behind the main one (someone in the next room, a reflection), and small clothes nobody wears.

    Size is compared with the biggest person in the shot, not the whole photo: in a close-up, a person at the back
    is still big enough to pass SMALLEST."""
    people = [b for p, s, b in found if p in PEOPLE and s >= 0.15]
    main = max((_area(p) for p in people), default=0.0)
    biggest = max((_area(b) for _, _, b in kept), default=0.0)

    def near(box: list[float]) -> bool:
        wearers = [p for p in people if _shared(box, p) >= 0.6 * _area(box)]
        if wearers:
            return _area(min(wearers, key=_area)) >= BACKGROUND * main
        return _area(box) >= STRAY * biggest

    return [k for k in kept if near(k[2])]


def _undressed(found: list[Boxed], kept: list[tuple[Wear, float, list[float]]]) -> list[tuple[Wear, float, list[float]]]:
    """Everyone prominent wears something: whoever has no garment yet gets the best weak guess on them."""
    extra: list[tuple[Wear, float, list[float]]] = []
    people = [(s, b) for p, s, b in found if p in PEOPLE and s >= 0.25 and _area(b) >= PROMINENT]
    for _, person in sorted(people, key=lambda f: -f[0]):
        if any(w.slot in ("top", "bottom") and _shared(b, person) > 0.5 * _area(b) for w, _, b in kept + extra):
            continue
        guesses = [(WARDROBE[p], s, b) for p, s, b in found
                   if p in WARDROBE and WARDROBE[p].slot == "top" and _shared(b, person) > 0.7 * _area(b) > 0.1 * _area(person)]
        if guesses:
            extra.append(max(guesses, key=lambda g: g[1]))
    return extra


def _repeats(wear: Wear, score: float, box: list[float], other: tuple[Wear, float, list[float]]) -> bool:
    """The same garment again, or only a piece of it. A shirt under a jacket is a garment of its own."""
    worn, _, b = other
    if worn.slot != wear.slot:
        return _same_place(box, b) > 0.8
    if _same_place(box, b) > 0.5:
        return True
    if wear.slot == "feet":                       # left and right shoe are one item
        w, h = b[2] - b[0], b[3] - b[1]
        return _shared(box, [b[0] - w, b[1] - h, b[2] + w, b[3] + h]) > 0
    inside = _shared(box, b) / min(_area(box), _area(b)) > 0.7
    layer = score >= 0.28 and 0.15 < _area(box) / _area(b) < 1
    return inside and not layer


def _specific(wear: Wear, box: list[float], found: list[Boxed]) -> Wear:
    """A better name for a "clothing" box, if the detector also had one."""
    if wear.prompt not in GENERIC:
        return wear
    names = [(s, WARDROBE[p]) for p, s, b in found
             if p in WARDROBE and p not in GENERIC and WARDROBE[p].slot == wear.slot and _same_place(box, b) > 0.6]
    return max(names, key=lambda n: n[0])[1] if names else wear
