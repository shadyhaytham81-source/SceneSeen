"""Viewers' Yes / Mid / No on suggestions, kept as labelled data for `python -m backend.train_matcher`.

This is the copy on one computer, used when Supabase is not set up. With SUPABASE_URL set, shared_feedback.py keeps the
same data in Supabase for the whole team instead.

    data/feedback/                (never in Git: the crops are frames from shows)
        items/<item id>.jpg       the garment as it was scanned, and nothing else of the photo
        items/<item id>.json      what was detected and what was suggested
        ratings.jsonl             one line per tap; the latest line for an (item, product) pair counts
        checks.jsonl              ratings with reasons, from the /label/rate page; the latest line per pair counts
        truth.jsonl               what each crop really is (type and colour), from the /label page; the latest line counts

Crops nobody rated or labelled are deleted after KEEP_DAYS.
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
CROP_SIDE = 384                               # longest side of a saved crop, in pixels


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
        self.truth_file, self.checks_file = Path(root) / "truth.jsonl", Path(root) / "checks.jsonl"
        self.items.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def remember(self, scan_id: str, image: bytes, results: list[ItemResults]) -> None:
        """Keep what a later rating will refer to."""
        shown = [r for r in results if r.matches]
        if not shown:
            return
        im = decode(image)
        for r in shown:
            self._crop(im, r.item).save(self.items / f"{r.item.id}.jpg", "JPEG", quality=90)
            (self.items / f"{r.item.id}.json").write_text(json.dumps({
                "scan_id": scan_id, "item": r.item.model_dump(),
                "shown": [{"product_id": m.product.id, "rank": m.rank, "similarity": m.similarity} for m in r.matches]}))

    def also_shown(self, item_id: str, matches) -> None:
        """After tap to fix: these products were shown for the garment too, so they can be rated."""
        f = self.items / f"{item_id}.json"
        if not f.is_file():
            return
        with self._lock:
            d = json.loads(f.read_text())
            have = {s["product_id"] for s in d["shown"]}
            d["shown"] += [{"product_id": m.product.id, "rank": m.rank, "similarity": m.similarity}
                           for m in matches if m.product.id not in have]
            f.write_text(json.dumps(d))

    @staticmethod
    def _crop(im, item: DetectedItem):
        from sceneseen.commercial.garment_crop import crop_fraction, pad_box

        b = item.box
        crop = crop_fraction(im, pad_box([b.x, b.y, b.x + b.w, b.y + b.h], PAD))
        crop.thumbnail((CROP_SIDE, CROP_SIDE))           # the model looks at 224 px; this keeps crops about 30 KB
        return crop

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

    # ---- ratings with reasons (the /label/rate page), kept apart from the quick taps in the app
    contributor = ""

    def check(self, item_id: str, product_id: str, reasons: list[str], verdict: Verdict | None) -> bool:
        """False when the scan is unknown or that product was not suggested for it. verdict None: cannot tell."""
        f = self.items / f"{item_id}.json"
        if not item_id.isalnum() or not f.is_file() or product_id not in {s["product_id"] for s in json.loads(f.read_text())["shown"]}:
            return False
        line = json.dumps({"item_id": item_id, "product_id": product_id, "contributor": self.contributor,
                           "reasons": reasons, "verdict": verdict and verdict.value, "at": now().isoformat()})
        with self._lock, self.checks_file.open("a") as out:
            out.write(line + "\n")
        return True

    def checks(self) -> list[dict]:
        latest = {}
        if self.checks_file.exists():
            for line in self.checks_file.read_text().splitlines():
                r = json.loads(line)
                latest[(r["item_id"], r["product_id"])] = r
        return list(latest.values())

    def tapped(self) -> set[tuple[str, str]]:
        """(item, product) pairs somebody rated in the app."""
        return {(x.item_id, x.product_id) for x in self.labels()}

    # ---- what each crop really is (the /label page), to measure the detector, colours and results
    def crops(self) -> list[dict]:
        """Every saved crop, newest scan first, with what was detected."""
        out = []
        for meta in sorted(self.items.glob("*.json"), key=lambda f: -f.stat().st_mtime):
            if meta.with_suffix(".jpg").is_file():
                d = json.loads(meta.read_text())
                out.append({"id": meta.stem, "scan_id": d["scan_id"], "item": d["item"], "shown": d["shown"]})
        return out

    def crop_file(self, item_id: str) -> Path | None:
        f = self.items / f"{item_id}.jpg"
        return f if item_id.isalnum() and f.is_file() else None

    def set_truth(self, item_id: str, product_type: str | None, colour: str | None, skip: bool = False) -> bool:
        if not self.crop_file(item_id):
            return False
        line = json.dumps({"item_id": item_id, "type": product_type, "colour": colour, "skip": skip, "at": now().isoformat()})
        with self._lock, self.truth_file.open("a") as out:
            out.write(line + "\n")
        return True

    def truth(self) -> dict[str, dict]:
        """item id -> {"type", "colour", "skip"}; the latest answer counts."""
        out: dict[str, dict] = {}
        if self.truth_file.exists():
            for line in self.truth_file.read_text().splitlines():
                r = json.loads(line)
                out[r["item_id"]] = r
        return out

    def delete_unrated(self) -> None:
        rated, limit = {x.item_id for x in self.labels()} | set(self.truth()), time.time() - KEEP_DAYS * 86400
        for f in self.items.iterdir():
            if f.stem not in rated and f.stat().st_mtime < limit:
                f.unlink()
