"""Simple visual attributes of a detected object. V1: dominant colour name ("white sneakers").

Deliberately conservative: a colour is only reported when one colour clearly dominates the
centre of the box; otherwise None. This describes appearance, it never identifies a product.
"""
from __future__ import annotations

import numpy as np


def dominant_color(rgb: np.ndarray, box: list[float], min_fraction: float = 0.55) -> str | None:
    name, share = dominant_color_share(rgb, box)
    return name if name is not None and share >= min_fraction else None


def dominant_color_share(rgb: np.ndarray, box: list[float]) -> tuple[str | None, float]:
    """Most common colour name in the centre of the box and the fraction of pixels it covers
    (how clear the colour is: 0.9 = one solid colour, 0.4 = mixed or printed)."""
    import cv2

    h, w = rgb.shape[:2]
    x1, y1, x2, y2 = box
    # central 60 % of the box: skips background at the edges
    mx, my = (x2 - x1) * 0.2, (y2 - y1) * 0.2
    xa, xb = int((x1 + mx) * w), int((x2 - mx) * w)
    ya, yb = int((y1 + my) * h), int((y2 - my) * h)
    if xb - xa < 4 or yb - ya < 4:
        return None, 0.0
    hsv = cv2.cvtColor(np.ascontiguousarray(rgb[ya:yb, xa:xb]), cv2.COLOR_RGB2HSV).reshape(-1, 3).astype(np.float32)
    hue, sat, val = hsv[:, 0] * 2.0, hsv[:, 1] / 255.0, hsv[:, 2] / 255.0
    names = np.full(len(hue), "", dtype=object)
    names[val < 0.18] = "black"
    grey = (names == "") & (sat < 0.16)
    names[grey & (val > 0.78)] = "white"
    names[grey & (val <= 0.78)] = "grey"
    col = names == ""
    for name, lo, hi in (("red", 0, 15), ("orange", 15, 40), ("yellow", 40, 70), ("green", 70, 165),
                         ("blue", 165, 260), ("purple", 260, 300), ("pink", 300, 340), ("red", 340, 361)):
        names[col & (hue >= lo) & (hue < hi)] = name
    warm = np.isin(names, ["orange", "yellow"])
    names[warm & (val < 0.55) & (hue < 50)] = "brown"
    names[warm & (sat < 0.35) & (val >= 0.55)] = "beige"
    vals, counts = np.unique(names, return_counts=True)
    k = int(np.argmax(counts))
    return str(vals[k]), float(counts[k] / len(names))


def _colour_names(rgb_pixels: np.ndarray) -> np.ndarray:
    """A colour name per pixel ((n, 3) uint8 RGB), with the same rules as dominant_color_share."""
    import cv2

    hsv = cv2.cvtColor(rgb_pixels.reshape(-1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2HSV).reshape(-1, 3).astype(np.float32)
    hue, sat, val = hsv[:, 0] * 2.0, hsv[:, 1] / 255.0, hsv[:, 2] / 255.0
    names = np.full(len(hue), "", dtype=object)
    names[val < 0.18] = "black"
    grey = (names == "") & (sat < 0.16)
    names[grey & (val > 0.78)] = "white"
    names[grey & (val <= 0.78)] = "grey"
    col = names == ""
    for name, lo, hi in (("red", 0, 15), ("orange", 15, 40), ("yellow", 40, 70), ("green", 70, 165),
                         ("blue", 165, 260), ("purple", 260, 300), ("pink", 300, 340), ("red", 340, 361)):
        names[col & (hue >= lo) & (hue < hi)] = name
    warm = np.isin(names, ["orange", "yellow"])
    names[warm & (val < 0.55) & (hue < 50)] = "brown"
    names[warm & (sat < 0.35) & (val >= 0.55)] = "beige"
    return names


def _skin(rgb_pixels: np.ndarray) -> np.ndarray:
    """True for pixels in the usual skin range (YCrCb), the faces, necks and arms inside garment boxes."""
    import cv2

    ycc = cv2.cvtColor(rgb_pixels.reshape(-1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2YCrCb).reshape(-1, 3)
    y, cr, cb = ycc[:, 0], ycc[:, 1], ycc[:, 2]
    return (y > 60) & (cr >= 138) & (cr <= 173) & (cb >= 77) & (cb <= 127)


def garment_colour(rgb: np.ndarray, box: list[float], k: int = 4) -> tuple[str | None, float]:
    """The garment's main colour in `box` (fractions of `rgb`) and how sure that is (0-1).

    Groups the box's pixels into k colour clusters (k-means in Lab), then drops clusters that are mostly skin or
    that are as common just outside the box as inside it (the wall, the sofa, the next person). Of what is left,
    the cluster nearest the middle of the box wins; the confidence is its share of the garment pixels. Unlike
    dominant_color it always answers when anything is left, so a mixed crop gives a colour with a low confidence
    instead of nothing."""
    import cv2

    h, w = rgb.shape[:2]
    x1, y1, x2, y2 = (int(round(v * s)) for v, s in zip(box, (w, h, w, h)))
    if x2 - x1 < 6 or y2 - y1 < 6:
        return None, 0.0
    step = max(1, int(((x2 - x1) * (y2 - y1) / 6000) ** 0.5))          # about 6000 pixels is plenty
    inside = np.ascontiguousarray(rgb[y1:y2:step, x1:x2:step])
    ih, iw = inside.shape[:2]
    px = inside.reshape(-1, 3)
    lab = cv2.cvtColor(inside, cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    k = min(k, len(px))
    cv2.setRNGSeed(0)                                                # same crop, same answer
    _, labels, centres = cv2.kmeans(lab, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0),
                                    2, cv2.KMEANS_PP_CENTERS)
    labels = labels.ravel()
    # what surrounds the box (outside it, inside the image) is background or someone else
    ring = np.ones((h, w), bool)
    ring[max(0, y1):y2, max(0, x1):x2] = False
    mx, my = max(2, (x2 - x1) // 6), max(2, (y2 - y1) // 6)
    near = np.zeros((h, w), bool)
    near[max(0, y1 - my):min(h, y2 + my), max(0, x1 - mx):min(w, x2 + mx)] = True
    around = rgb[near & ring][::max(1, step)]
    around_share = np.zeros(k)
    if len(around):
        a_lab = cv2.cvtColor(around.reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
        nearest = np.argmin(((a_lab[:, None, :] - centres[None]) ** 2).sum(-1), axis=1)
        around_share = np.bincount(nearest, minlength=k) / len(nearest)
    skin = _skin(px)
    yy, xx = np.mgrid[0:ih, 0:iw]
    centrality = 1.0 - np.hypot((xx.ravel() / max(iw - 1, 1)) - 0.5, (yy.ravel() / max(ih - 1, 1)) - 0.5) / 0.7071
    keep = []
    for c in range(k):
        m = labels == c
        share = m.mean()
        if share < 0.05 or skin[m].mean() > 0.5:
            continue
        if len(around) and around_share[c] > 1.5 * share and around_share[c] > 0.2:
            continue                                                 # mostly outside the box: background
        keep.append((share * (0.5 + centrality[m].mean()), c, share))
    if not keep:
        return None, 0.0
    def name_of(c: int) -> str:
        vals, counts = np.unique(_colour_names(px[labels == c]), return_counts=True)
        return str(vals[int(np.argmax(counts))])

    _, best, _ = max(keep)
    name = name_of(best)
    garment = sum(s for _, _, s in keep)
    same = sum(s for _, c, s in keep if c == best or name_of(c) == name)
    return name, float(min(1.0, same / garment))
