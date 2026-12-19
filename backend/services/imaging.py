"""Untrusted images: size limits, real decoding, EXIF stripped by re-encoding, and TV-screen rectification."""
from __future__ import annotations

import hashlib
import io

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from ..errors import ApiError
from .storage import storage

Image.MAX_IMAGE_PIXELS = 40_000_000
ALLOWED = {"JPEG", "PNG", "WEBP", "GIF"}         # GIF: shops still use them; only the first frame is kept, re-encoded as JPEG


def decode(data: bytes, max_mb: int = 8, min_side: int = 32) -> Image.Image:
    if not data:
        raise ApiError(400, "The image is empty.")
    if len(data) > max_mb * 1024 * 1024:
        raise ApiError(413, f"The image is larger than {max_mb} MB.")
    try:
        im = Image.open(io.BytesIO(data))
        if im.format not in ALLOWED:
            raise ApiError(415, "Use a JPEG, PNG or WebP image.")
        if im.width * im.height > 40_000_000:
            raise ApiError(413, "The image has too many pixels.")
        im = ImageOps.exif_transpose(im).convert("RGB")
    except ApiError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError) as e:
        raise ApiError(415, "This file is not a readable image.") from e
    if min(im.size) < min_side:
        raise ApiError(422, "The image is too small.")
    return im


def jpeg(im: Image.Image, long_side: int = 1280, quality: int = 84) -> bytes:
    im = im.copy()
    im.thumbnail((long_side, long_side))
    b = io.BytesIO()
    im.save(b, "JPEG", quality=quality, optimize=True)
    return b.getvalue()


def store_public(im: Image.Image, folder: str, long_side: int = 1280) -> tuple[str, str]:
    """Re-encoded (no metadata) and stored under its own hash. Returns (key, sha256)."""
    data = jpeg(im, long_side)
    h = hashlib.sha256(data).hexdigest()
    key = f"media/{folder}/{h[:2]}/{h[:40]}.jpg"
    if not storage().exists(key):
        storage().put(key, data)
    return key, h


def phash64(im: Image.Image) -> int:
    from sceneseen.similarity import phash_bits

    g = np.asarray(im.convert("L").resize((64, 64), Image.BILINEAR), np.float32)
    v = 0
    for b in np.asarray(phash_bits(g)).ravel()[:64]:
        v = (v << 1) | int(bool(b))
    return v - (1 << 64) if v >= (1 << 63) else v       # signed, fits BIGINT


def trim_bars(im: Image.Image, thr: int = 14) -> Image.Image:
    """Remove letterbox / pillarbox bars."""
    a = np.asarray(im.convert("L"))
    rows, cols = np.where(a.mean(1) > thr)[0], np.where(a.mean(0) > thr)[0]
    if len(rows) < a.shape[0] * .4 or len(cols) < a.shape[1] * .4:
        return im
    return im.crop((int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1))


def find_screens(im: Image.Image, limit: int = 2, quads_out: list | None = None) -> list[Image.Image]:
    """Quadrilaterals that could be a TV/laptop screen, straightened. Empty when none is convincing.
    `quads_out`, when given, receives each detected corner set as [[x, y] * 4] in the coordinates of `im` (diagnostics)."""
    import cv2

    rgb = np.asarray(im)
    s = 800 / max(rgb.shape[:2])
    small = cv2.resize(rgb, None, fx=s, fy=s) if s < 1 else rgb
    s = min(s, 1)
    g = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_RGB2GRAY), (5, 5), 0)
    H, W = g.shape
    quads = []
    _, otsu = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    for mask in (cv2.dilate(cv2.Canny(g, 40, 120), np.ones((3, 3), np.uint8)), otsu, cv2.morphologyEx(
            (g > 35).astype(np.uint8) * 255, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))):
        cs, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for c in sorted(cs, key=cv2.contourArea, reverse=True)[:8]:
            if cv2.contourArea(c) < .12 * W * H:
                break
            hull = cv2.convexHull(c)
            for eps in (.02, .04, .06):
                q = cv2.approxPolyDP(hull, eps * cv2.arcLength(hull, True), True)
                if len(q) == 4 and cv2.isContourConvex(q):
                    quads.append((cv2.contourArea(q) / (W * H), q.reshape(4, 2).astype(np.float32)))
                    break
    out, seen = [], []
    for area, q in sorted(quads, key=lambda x: -x[0]):
        if area > .97:
            continue
        c = q.mean(0)
        q = q[np.argsort(np.arctan2(q[:, 1] - c[1], q[:, 0] - c[0]))]         # clockwise from top-left-ish
        q = np.roll(q, -int(np.argmin(q.sum(1))), axis=0)
        w = (np.linalg.norm(q[1] - q[0]) + np.linalg.norm(q[2] - q[3])) / 2
        h = (np.linalg.norm(q[3] - q[0]) + np.linalg.norm(q[2] - q[1])) / 2
        if h < 20 or not 1.1 <= w / h <= 3.0 or any(np.abs(q - p).mean() < 12 for p in seen):
            continue
        seen.append(q)
        tw, th = 896, max(32, int(896 * h / w))
        M = cv2.getPerspectiveTransform(q / s, np.float32([[0, 0], [tw, 0], [tw, th], [0, th]]))
        out.append(Image.fromarray(cv2.warpPerspective(rgb, M, (tw, th))))
        if quads_out is not None:
            quads_out.append([[round(float(x), 1), round(float(y), 1)] for x, y in q / s])
        if len(out) >= limit:
            break
    return out
