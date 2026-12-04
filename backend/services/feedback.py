"""Viewers' Yes / Mid / No on suggestions, kept as labelled data for `python -m backend.train_matcher`.

    data/feedback/                (never in Git: the crops are frames from shows)
        items/<item id>.jpg       the garment as it was scanned, and nothing else of the photo
        items/<item id>.json      what was detected and what was suggested
        ratings.jsonl             one line per tap; the latest line for an (item, product) pair counts

Crops nobody rated are deleted after KEEP_DAYS.
"""
from __future__ import annotations

import io
import json
import threading
import time
from dataclasses import dataclass
from pathlib import Path

from ..schemas import DetectedItem, ItemResults, Verdict, now
from .imaging import decode

KEEP_DAYS = 30
PAD = 0.08                                    # same padding as the crops that are embedded


@dataclass(frozen=True)
class Label:
    item_id: str
    scan_id: str
    product_id: str
    verdict: Verdict
    crop: Path


class FeedbackLog:
    def __init__(self, root: Path):
        self.items, self.ratings = Path(root) / "items", Path(root) / "ratings.jsonl"
        self.items.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def remember(self, scan_id: str, image: bytes, results: list[ItemResults]) -> None:
        """Keep what a later rating will refer to."""
        shown = [r for r in results if r.matches]
        if not shown:
            return
        im = decode(image)
        for r in shown:
            self._crop(im, r.item).save(self.items / f"{r.item.id}.jpg", "JPEG", quality=95)
            (self.items / f"{r.item.id}.json").write_text(json.dumps({
                "scan_id": scan_id, "item": r.item.model_dump(),
                "shown": [{"product_id": m.product.id, "rank": m.rank, "similarity": m.similarity} for m in r.matches]}))

    @staticmethod
    def _crop(im, item: DetectedItem):
        from sceneseen.commercial.garment_crop import crop_fraction, pad_box

        b = item.box
        return crop_fraction(im, pad_box([b.x, b.y, b.x + b.w, b.y + b.h], PAD))

    def rate(self, item_id: str, product_id: str, verdict: Verdict | None) -> bool:
        """False when the scan is unknown or that product was not suggested for it."""
        f = self.items / f"{item_id}.json"
        if not f.is_file() or product_id not in {s["product_id"] for s in json.loads(f.read_text())["shown"]}:
            return False
        line = json.dumps({"item_id": item_id, "product_id": product_id, "verdict": verdict and verdict.value,
                           "at": now().isoformat()})
        with self._lock, self.ratings.open("a") as out:
            out.write(line + "\n")
        return True

    def labels(self) -> list[Label]:
        latest: dict[tuple[str, str], str | None] = {}
        if self.ratings.exists():
            for line in self.ratings.read_text().splitlines():
                r = json.loads(line)
                latest[(r["item_id"], r["product_id"])] = r["verdict"]
        out = []
        for (item, product), verdict in latest.items():
            meta = self.items / f"{item}.json"
            if verdict and meta.is_file():
                out.append(Label(item, json.loads(meta.read_text())["scan_id"], product, Verdict(verdict), meta.with_suffix(".jpg")))
        return out

    def delete_unrated(self) -> None:
        rated, limit = {x.item_id for x in self.labels()}, time.time() - KEEP_DAYS * 86400
        for f in self.items.iterdir():
            if f.stem not in rated and f.stat().st_mtime < limit:
                f.unlink()
