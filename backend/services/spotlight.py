"""The scanned photo with one garment standing out: everything else is grey, and a white line runs around the garment.

SAM 2.1 (tiny, about 160 MB, downloaded on first use) finds the outline from the box the detector already gave. All
garments of a scan take about 0.3 s together on a Mac, in the background after the results are ready, so a scan does not
get slower. What is sent to the app is only the grey part, with a hole where the garment is: the app fades it in over the
viewer's own photo, which is always shown whole.

A scan is a frame of a show, so nothing here is written to disk: the last few scans are kept in memory. No outline (an old
scan, no model, an unsure one) means a 404, and the app shows the plain photo with a dot.
"""
from __future__ import annotations

import io
import logging
import threading
from collections import OrderedDict
from concurrent.futures import Future, ThreadPoolExecutor
from contextlib import nullcontext

import numpy as np
from PIL import Image

from ..schemas import Box, DetectedItem
from .imaging import decode

log = logging.getLogger("sceneseen.backend.spotlight")
MODEL = "facebook/sam2.1-hiera-tiny"
KEEP = 40                     # scans in memory, about 0.5 MB each
SIDE = 1000                   # longest side of the picture the app gets
SURE = 0.6                    # the model's own score for an outline; below it there is none
ROOM = 0.04                   # an outline may leave the detector's box by this much of its size: a sweater, not the skirt too
LINE = 0.0045                 # the white line, as a part of the longest side


class Outliner:
    """Photo and boxes -> for every box an outline (a small map, above 0 inside the garment) and how sure it is."""

    def __init__(self, device: str = "auto"):
        self.device, self._model, self._processor = device, None, None

    def load(self) -> None:
        if self._model is None:
            from transformers import Sam2Model, Sam2Processor

            from sceneseen.commercial.detector import pick_device

            self.device = pick_device(self.device)
            self._processor = Sam2Processor.from_pretrained(MODEL)
            self._model = Sam2Model.from_pretrained(MODEL).to(self.device).eval()

    def outlines(self, im: Image.Image, boxes: list[Box]) -> list[tuple[np.ndarray, float]]:
        import torch

        self.load()
        w, h = im.size
        corners = [[b.x * w, b.y * h, (b.x + b.w) * w, (b.y + b.h) * h] for b in boxes]
        inputs = self._processor(images=im, input_boxes=[corners], return_tensors="pt")
        inputs = {k: (v.float() if v.is_floating_point() else v).to(self.device) for k, v in inputs.items() if k != "original_sizes"}
        with torch.no_grad():
            out = self._model(**inputs, multimask_output=True)
        maps, scores = out.pred_masks[0].float().cpu().numpy(), out.iou_scores[0].float().cpu().numpy()
        best = scores.argmax(1)                         # three readings of every box; the one it is surest of
        return [(maps[n, k], float(scores[n, k])) for n, k in enumerate(best)]


def apart(outlines: list[np.ndarray]) -> list[np.ndarray]:
    """A garment whose outline swallowed another one (a sweater with the skirt below it) gives that part back.

    Nearly the same outline twice is one garment under two names, and a small thing on it (a necklace) may stay."""
    inside = [o > 0 for o in outlines]
    out = []
    for n, mine in enumerate(inside):
        o = outlines[n]
        for m, other in enumerate(inside):
            if m != n and 0.08 * mine.sum() < other.sum() < 0.6 * mine.sum() and (mine & other).sum() > 0.8 * other.sum():
                o = np.minimum(o, -outlines[m])
        out.append(o)
    return out


def garment_mask(outline: np.ndarray, box: Box, width: int, height: int) -> np.ndarray | None:
    """0..1 for every pixel of the photo, soft at the edge. None when it is not a believable garment."""
    import cv2

    big = cv2.resize(outline.astype(np.float32), (width, height), interpolation=cv2.INTER_CUBIC)
    mask = 1 / (1 + np.exp(-np.clip(big * 1.5, -20, 20)))
    dx, dy = max(3.0, box.w * width * ROOM), max(3.0, box.h * height * ROOM)
    x1, y1 = int(max(0, box.x * width - dx)), int(max(0, box.y * height - dy))
    x2, y2 = int(min(width, (box.x + box.w) * width + dx)) + 1, int(min(height, (box.y + box.h) * height + dy)) + 1
    inside = np.zeros_like(mask)
    inside[y1:y2, x1:x2] = 1
    mask *= inside
    count, parts, stats, _ = cv2.connectedComponentsWithStats((mask > 0.5).astype(np.uint8))
    if count < 2:
        return None
    areas = stats[1:, cv2.CC_STAT_AREA]
    if areas.sum() < 0.05 * box.w * width * box.h * height:
        return None
    specks = [n + 1 for n, a in enumerate(areas) if a < 0.02 * areas.max()]
    if specks:
        mask[np.isin(parts, specks)] = 0
    return mask


def grey_out(im: Image.Image, mask: np.ndarray) -> bytes:
    """The photo in flat grey with a hole for the garment and a white line around it (WebP)."""
    import cv2

    line = max(2, round(max(im.size) * LINE))
    wide = cv2.dilate((mask > 0.5).astype(np.float32), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * line + 1, 2 * line + 1)))
    wide = cv2.GaussianBlur(wide, (0, 0), 0.8)
    grey = np.asarray(im.convert("L"), np.float32) * 0.5 + 62            # neither black nor white: both stand out against it
    out = np.empty((*grey.shape, 4), np.uint8)
    out[..., :3] = (grey * (1 - wide) + 255 * wide)[..., None]
    out[..., 3] = (255 * (1 - mask)).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(out).save(buf, "WEBP", quality=80, method=3)
    return buf.getvalue()


class Spotlight:
    def __init__(self, outliner: Outliner | None = None, lock=None):
        self.outliner = outliner or Outliner()
        self.gpu = lock or nullcontext()                # shared with the scans: one model at a time
        self._scans: OrderedDict[str, Future] = OrderedDict()
        self._lock = threading.Lock()
        self._worker = ThreadPoolExecutor(1, thread_name_prefix="spotlight")

    def load(self) -> None:
        self.outliner.load()

    def remember(self, scan_id: str, image: bytes, items: list[DetectedItem]) -> None:
        """Start on a new scan; returns at once."""
        if not items:
            return
        with self._lock:
            self._scans[scan_id] = self._worker.submit(self._find, image, items)
            while len(self._scans) > KEEP:
                self._scans.popitem(last=False)

    def _find(self, image: bytes, items: list[DetectedItem]):
        im = decode(image)
        with self.gpu:
            found = self.outliner.outlines(im, [i.box for i in items])
        sure = [(i, o) for i, (o, score) in zip(items, found) if score >= SURE]
        im.thumbnail((SIDE, SIDE))
        small = io.BytesIO()
        im.save(small, "JPEG", quality=90)
        return small.getvalue(), {i.id: (o.astype(np.float16), i.box) for (i, _), o in zip(sure, apart([o for _, o in sure]))}

    def picture(self, scan_id: str, item_id: str, patience: float = 10) -> bytes | None:
        with self._lock:
            work = self._scans.get(scan_id)
        if work is None:
            return None
        try:
            image, outlines = work.result(patience)
        except Exception as e:                          # no internet for the first download, not enough memory, too slow ...
            log.warning("no outline for scan %s: %s: %s", scan_id, type(e).__name__, e)
            return None
        if item_id not in outlines:
            return None
        im = decode(image)
        mask = garment_mask(*outlines[item_id], *im.size)
        return None if mask is None else grey_out(im, mask)
