"""A short video of the screen in, a few still frames out: more than one look at each garment.

Frames come from the first shot only. If the scene cuts while filming, everything after the cut is dropped: the
earlier shot is what the viewer pointed at. Blurry frames (the phone moving) are dropped too.
"""
from __future__ import annotations

import os
import tempfile

import cv2
import numpy as np
from PIL import Image

from .imaging import BadImage

FRAMES = 6              # looked at, spread over the clip
KEEP = 4                # used, at most
SECONDS = 4.0           # longer clips: only the start is read (the app stops at 3 s)
SAME_SHOT = 0.8         # colour likeness to the first frame; below it the scene has cut (tuned on show clips)
SHARP = 0.4             # a frame less than 40% as sharp as the sharpest one is blurred by movement


def _colours(frame: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(cv2.resize(frame, (160, 90)), cv2.COLOR_BGR2HSV)
    h = cv2.calcHist([hsv], [0, 1, 2], None, [16, 8, 8], [0, 180, 0, 256, 0, 256])
    return cv2.normalize(h, h).flatten()


def _sharpness(frame: np.ndarray) -> float:
    grey = cv2.cvtColor(cv2.resize(frame, (640, 360)), cv2.COLOR_BGR2GRAY)
    return float(cv2.Laplacian(grey, cv2.CV_64F).var())


def same_shot(frames: list[np.ndarray]) -> list[np.ndarray]:
    """The frames up to the first cut."""
    first = _colours(frames[0])
    kept = [frames[0]]
    for f in frames[1:]:
        if cv2.compareHist(first, _colours(f), cv2.HISTCMP_CORREL) < SAME_SHOT:
            break
        kept.append(f)
    return kept


def sharp(frames: list[np.ndarray]) -> list[np.ndarray]:
    """The frames not blurred by movement, sharpest first, at most KEEP."""
    scored = sorted(((_sharpness(f), i) for i, f in enumerate(frames)), reverse=True)
    best = scored[0][0]
    return [frames[i] for s, i in scored[:KEEP] if s >= SHARP * best]


def read(data: bytes) -> list[np.ndarray]:
    """Evenly spaced frames (BGR) from the start of a video. Raises BadImage if it isn't one."""
    fd, path = tempfile.mkstemp(suffix=".mp4")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        cap = cv2.VideoCapture(path)                       # turns phone videos upright by itself
        fps, total = cap.get(cv2.CAP_PROP_FPS) or 30.0, int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        span = min(total, int(fps * SECONDS))
        if span <= 0:
            raise BadImage("not a readable video")
        out = []
        for k in range(FRAMES):
            cap.set(cv2.CAP_PROP_POS_FRAMES, int((k + 0.5) * span / FRAMES))
            ok, frame = cap.read()
            if ok:
                out.append(frame)
        cap.release()
        if not out:
            raise BadImage("not a readable video")
        return out
    finally:
        os.unlink(path)


def stills(data: bytes) -> list[Image.Image]:
    """What a video scan looks at: sharp frames from the first shot, sharpest first."""
    return [Image.fromarray(cv2.cvtColor(f, cv2.COLOR_BGR2RGB)) for f in sharp(same_shot(read(data)))]
