"""How far `match-catalogue --build-index` has got, for the page at http://localhost:8100/build.

The build writes data/build_progress.json (one entry per brand, at most every 2 seconds); the backend page reads it.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

from ..config import ROOT

PATH = ROOT / "data" / "build_progress.json"


def read(path: Path = PATH) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


class BuildProgress:
    def __init__(self, path: Path = PATH, every: float = 2.0):
        self.path, self.every, self._last = path, every, 0.0

    def _write(self, brand: str, entry: dict) -> None:
        data = read(self.path)
        data[brand] = {**data.get(brand, {}), **entry, "updated": time.time()}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=1), encoding="utf-8")
        tmp.replace(self.path)

    def update(self, brand: str, stage: str, done: int, total: int) -> None:
        now = time.time()
        entry = read(self.path).get(brand, {})
        if entry.get("stage") != stage or entry.get("state") != "running":    # a new stage: remember where it began
            self._write(brand, {"state": "running", "stage": stage, "done": done, "total": total,
                                "stage_started": now, "stage_start_done": done, "message": ""})
            self._last = now
        elif now - self._last >= self.every or done >= total:
            self._write(brand, {"done": done, "total": total})
            self._last = now

    def finish(self, brand: str, message: str, failed: bool = False) -> None:
        self._write(brand, {"state": "failed" if failed else "done", "message": message})
