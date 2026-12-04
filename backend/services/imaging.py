"""Image bytes in, normalised image bytes out. The only place that decides what a scan looks like."""
from __future__ import annotations

import io
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PIXELS = 50_000_000


class BadImage(ValueError):
    """The upload is not an image we can read."""


def decode(data: bytes) -> Image.Image:
    try:
        im = Image.open(io.BytesIO(data))
        if im.width * im.height > MAX_PIXELS:
            raise BadImage("image has too many pixels")
        return im.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
        raise BadImage("not a readable image") from e


def normalise(data: bytes, long_side: int) -> bytes:
    """Upright (EXIF), RGB, at most `long_side` pixels, and without the photo's metadata (location etc.)."""
    try:
        im = Image.open(io.BytesIO(data))
        if im.width * im.height > MAX_PIXELS:
            raise BadImage("image has too many pixels")
        im = ImageOps.exif_transpose(im).convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as e:
        raise BadImage("not a readable image") from e
    im.thumbnail((long_side, long_side), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    im.save(out, "JPEG", quality=92)
    return out.getvalue()


def thumbnail(file: Path, width: int) -> bytes:
    """A still JPEG at most `width` pixels wide (the first frame of a GIF)."""
    with Image.open(file) as im:
        im = im.convert("RGB")
        im.thumbnail((width, width * 2), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        im.save(out, "JPEG", quality=84)
    return out.getvalue()
