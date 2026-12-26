"""Product photos with the background removed, for the app's coloured tiles.

Made the first time somebody needs one, by a small Swift program (backend/tools/cutout.swift) that uses the Mac's own
Vision framework, and kept in data/cutouts/. Nothing is downloaded and no photo leaves the computer. On another system,
or when a cut-out would look bad, there is none and the app shows the normal photo.

Only catalogue photos: a scan is a frame of a show and is always shown as it is.
"""
from __future__ import annotations

import hashlib
import logging
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

log = logging.getLogger("sceneseen.backend.cutouts")
SOURCE = Path(__file__).resolve().parents[1] / "tools" / "cutout.swift"
SIDE = 900                              # longest side of the photo that is cut
SOLID = 128                             # alpha from here counts as "in the cut-out"


def looks_good(alpha: np.ndarray) -> bool:
    """Not a close-up, not a scrap: the subject is a good part of the photo, with background left on both sides."""
    solid = alpha >= SOLID
    share = float(solid.mean())
    if not 0.06 <= share <= 0.72:
        return False
    if solid[:, 0].mean() > 0.35 or solid[:, -1].mean() > 0.35 or solid[0].mean() > 0.35:
        return False                                    # cut off by the edge of the photo: a flat side looks wrong
    soft = float(((alpha > 20) & (alpha < 235)).sum()) / max(float(solid.sum()), 1.0)
    return soft < 0.12                                  # mostly half see-through: the edge was not found


class Cutouts:
    def __init__(self, folder: Path):
        self.folder = Path(folder)
        self._build, self._slots = threading.Lock(), threading.Semaphore(3)
        self._tool: Path | None = None
        self._tried = False

    def tool(self) -> Path | None:
        with self._build:
            if not self._tried:
                self._tried = True
                self._tool = self._compile()
            return self._tool

    def _compile(self) -> Path | None:
        if sys.platform != "darwin" or not shutil.which("swiftc"):
            log.info("no cut-outs on this computer: the app shows normal photos")
            return None
        self.folder.mkdir(parents=True, exist_ok=True)
        out = self.folder / f"cutout-{hashlib.sha1(SOURCE.read_bytes()).hexdigest()[:8]}"
        if not out.exists():
            part = out.with_suffix(".part")
            r = subprocess.run(["swiftc", "-O", "-o", str(part), str(SOURCE)], capture_output=True, text=True, timeout=180)
            if r.returncode:
                log.warning("the cut-out tool could not be built: %s", r.stderr[-300:])
                return None
            part.replace(out)
        return out

    def get(self, photo: Path) -> Path | None:
        """The cut-out of a catalogue photo; None when there is no good one."""
        stat = photo.stat()
        key = hashlib.sha1(f"{photo}|{stat.st_mtime_ns}|{SIDE}".encode()).hexdigest()[:20]
        done, bad = self.folder / f"{key}.webp", self.folder / f"{key}.none"
        if done.is_file():
            return done
        if bad.is_file() or not self.tool():
            return None
        with self._slots:
            if not done.is_file():
                try:
                    made = self._cut(photo, done)
                except (OSError, subprocess.SubprocessError) as e:
                    log.warning("no cut-out for %s: %s", photo.name, e)
                    return None                         # may work next time
                if not made:
                    bad.touch()
                    return None
        return done

    def _cut(self, photo: Path, done: Path) -> bool:
        with tempfile.TemporaryDirectory(dir=self.folder) as tmp:
            small = Path(tmp) / "photo.jpg"
            with Image.open(photo) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                im.thumbnail((SIDE, SIDE))
                im.save(small, "JPEG", quality=92)
            out = Path(tmp) / "out"
            out.mkdir()
            subprocess.run([str(self._tool), str(out), str(small)], capture_output=True, timeout=30, check=True)
            png = out / "photo.png"
            if not png.is_file():
                return False
            with Image.open(png) as cut:
                cut = cut.convert("RGBA")
            alpha = np.asarray(cut.getchannel("A"))
            if not looks_good(alpha):
                return False
            rows, cols = np.where((alpha >= 20).any(1))[0], np.where((alpha >= 20).any(0))[0]
            cut = cut.crop((int(cols[0]), int(rows[0]), int(cols[-1]) + 1, int(rows[-1]) + 1))
            part = Path(tmp) / "done.webp"
            cut.save(part, "WEBP", quality=86, method=4)
            part.replace(done)
        return True
