"""Scan crops, Yes / Mid / No and /label answers in Supabase, so the whole team's scans end up in one place.

Same methods as FeedbackLog (feedback.py), used instead of it when SUPABASE_URL is set. Run backend/db/004_shared_feedback.sql
once first, and 006_rating_reasons.sql for the /label/rate page.
    feedback_items, feedback_ratings, feedback_truth, feedback_checks     tables (who added each row: SCENESEEN_NAME in .env)
    scan-crops                                           private storage bucket: <item id>.jpg
    data/feedback_cache/                                 crops this computer has scanned or looked at (not in Git)

Writes go through one queue in order (crop, then its row, then its ratings), so a scan never waits for the upload and a
rating never arrives before the garment it is about.
"""
from __future__ import annotations

import io
import logging
import queue
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

from ..database import Database
from ..schemas import ItemResults, Verdict, now
from .feedback import KEEP_DAYS, FeedbackLog, Label
from .imaging import decode

log = logging.getLogger("sceneseen.backend.shared_feedback")
BUCKET = "scan-crops"


class SharedFeedbackLog:
    def __init__(self, db: Database, cache: Path, contributor: str = ""):
        self.db, self.cache, self.contributor = db, Path(cache), contributor
        self.cache.mkdir(parents=True, exist_ok=True)
        self._shown: dict[str, set[str]] = {}            # item id -> products suggested, for items seen by this backend
        self._queue: queue.Queue = queue.Queue()
        threading.Thread(target=self._work, daemon=True).start()

    # ---- the write queue
    def _later(self, task: Callable[[], None], what: str) -> None:
        self._queue.put((task, what))

    def _work(self) -> None:
        while True:
            task, what = self._queue.get()
            try:
                task()
            except Exception:
                log.exception("could not save %s to Supabase", what)
            finally:
                self._queue.task_done()

    def flush(self) -> None:
        """Wait until everything queued has been sent."""
        self._queue.join()

    # ---- crops in the private bucket
    def _upload(self, item_id: str, jpeg: bytes) -> None:
        r = self.db.http.post(f"/storage/v1/object/{BUCKET}/{item_id}.jpg", content=jpeg,
                              headers={"Content-Type": "image/jpeg", "x-upsert": "true"})
        r.raise_for_status()

    def crop_file(self, item_id: str) -> Path | None:
        if not item_id.isalnum():
            return None
        f = self.cache / f"{item_id}.jpg"
        if f.is_file():
            return f
        r = self.db.http.get(f"/storage/v1/object/authenticated/{BUCKET}/{item_id}.jpg")
        if r.status_code in (400, 404):
            return None
        r.raise_for_status()
        tmp = f.with_suffix(".part")
        tmp.write_bytes(r.content)
        tmp.replace(f)
        return f

    def storage_bytes(self) -> int:
        """How much of the bucket the crops use."""
        return int(self.db.call("feedback_storage_bytes") or 0)

    # ---- scans and ratings
    def remember(self, scan_id: str, image: bytes, results: list[ItemResults]) -> None:
        """Keep what a later rating will refer to."""
        shown = [r for r in results if r.matches]
        if not shown:
            return
        im = decode(image)
        for r in shown:
            buf = io.BytesIO()
            FeedbackLog._crop(im, r.item).save(buf, "JPEG", quality=90)
            jpeg, iid = buf.getvalue(), r.item.id
            (self.cache / f"{iid}.jpg").write_bytes(jpeg)
            products = [{"product_id": m.product.id, "rank": m.rank, "similarity": m.similarity} for m in r.matches]
            self._shown[iid] = {p["product_id"] for p in products}
            row = {"id": iid, "scan_id": scan_id, "item": r.item.model_dump(mode="json"), "shown": products,
                   "contributor": self.contributor}

            def save(iid=iid, jpeg=jpeg, row=row):
                self._upload(iid, jpeg)
                self.db.write("feedback_items", [row])
            self._later(save, f"scan crop {iid}")

    def also_shown(self, item_id: str, matches) -> None:
        """After tap to fix: these products were shown for the garment too, so they can be rated."""
        have = self._suggested(item_id)
        if have is None:
            return
        new = [{"product_id": m.product.id, "rank": m.rank, "similarity": m.similarity}
               for m in matches if m.product.id not in have]
        if not new:
            return
        have.update(p["product_id"] for p in new)

        def save():
            rows = self.db.read("feedback_items", id=f"eq.{item_id}")
            if rows:
                row = rows[0]
                shown = row["shown"] + [p for p in new if p["product_id"] not in {s["product_id"] for s in row["shown"]}]
                self.db.write("feedback_items", [{k: row[k] for k in ("id", "scan_id", "item", "contributor")} | {"shown": shown}])
        self._later(save, f"products shown for {item_id}")

    def _suggested(self, item_id: str) -> set[str] | None:
        """The products suggested for this garment, or None if nobody on the team scanned it."""
        if item_id in self._shown:
            return self._shown[item_id]
        if not item_id.isalnum():
            return None
        rows = self.db.read("feedback_items", id=f"eq.{item_id}")
        if not rows:
            return None
        self._shown[item_id] = {s["product_id"] for s in rows[0]["shown"]}
        return self._shown[item_id]

    def rate(self, item_id: str, product_id: str, verdict: Verdict | None) -> bool:
        """False when the scan is unknown or that product was not suggested for it."""
        shown = self._suggested(item_id)
        if shown is None or product_id not in shown:
            return False
        row = {"item_id": item_id, "product_id": product_id, "contributor": self.contributor,
               "verdict": verdict and verdict.value, "at": now().isoformat()}
        self._later(lambda: self.db.write("feedback_ratings", [row], key="item_id,product_id,contributor"), "a rating")
        return True

    def labels(self) -> list[Label]:
        """Everyone's ratings (the latest per person), with the crop each is about."""
        ratings = self.db.read("feedback_ratings", order="at", verdict="not.is.null")
        scans = {r["id"]: r["scan_id"] for r in self.db.read("feedback_items", order="id")}
        out = []
        for r in ratings:
            crop = self.crop_file(r["item_id"]) if r["item_id"] in scans else None
            if crop:
                out.append(Label(r["item_id"], scans[r["item_id"]], r["product_id"], Verdict(r["verdict"]), crop))
        return out

    # ---- the /label/rate page
    def check(self, item_id: str, product_id: str, reasons: list[str], verdict: Verdict | None) -> bool:
        """Saved before it returns, so the page can say so if it was not. verdict None: cannot tell."""
        shown = self._suggested(item_id)
        if shown is None or product_id not in shown:
            return False
        self.db.write("feedback_checks", [{
            "item_id": item_id, "product_id": product_id, "contributor": self.contributor, "reasons": reasons,
            "verdict": verdict and verdict.value, "at": now().isoformat()}], key="item_id,product_id,contributor")
        return True

    def checks(self) -> list[dict]:
        """Everyone's answers, one per person and result."""
        return self.db.read("feedback_checks", order="at,item_id,product_id")

    def tapped(self) -> set[tuple[str, str]]:
        """(item, product) pairs somebody rated in the app."""
        return {(r["item_id"], r["product_id"])
                for r in self.db.read("feedback_ratings", order="at", verdict="not.is.null")}

    # ---- the /label page
    def crops(self) -> list[dict]:
        """Every saved crop on the team, newest first, with what was detected."""
        return [{"id": r["id"], "scan_id": r["scan_id"], "item": r["item"], "shown": r["shown"],
                 "contributor": r["contributor"]} for r in self.db.read("feedback_items", order="created_at.desc")]

    def set_truth(self, item_id: str, product_type: str | None, colour: str | None, skip: bool = False) -> bool:
        if self._suggested(item_id) is None:
            return False
        row = {"item_id": item_id, "contributor": self.contributor, "type": product_type, "colour": colour,
               "skip": skip, "at": now().isoformat()}
        self._later(lambda: self.db.write("feedback_truth", [row], key="item_id,contributor"), "a label")
        return True

    def truth(self) -> dict[str, dict]:
        """item id -> {"type", "colour", "skip", "contributor"}; when several people answered, the latest counts."""
        self.flush()                                      # include answers given a moment ago on this computer
        return {r["item_id"]: r for r in self.db.read("feedback_truth", order="at")}

    def answers(self) -> list[dict]:
        """Every person's answer, to see how often two people agree."""
        return self.db.read("feedback_truth", order="at")

    # ---- tidying
    def delete_unrated(self) -> None:
        """Crops nobody rated or labelled are deleted after KEEP_DAYS, in the background."""
        threading.Thread(target=self._delete_unrated, daemon=True).start()

    def _delete_unrated(self) -> None:
        try:
            limit = (datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)).isoformat()
            old = [r["id"] for r in self.db.read("feedback_items", order="id", created_at=f"lt.{limit}")]
            if not old:
                return
            kept = {r["item_id"] for r in self.db.read("feedback_ratings", order="item_id", verdict="not.is.null")}
            kept |= {r["item_id"] for r in self.db.read("feedback_truth", order="item_id")}
            gone = [i for i in old if i not in kept]
            for k in range(0, len(gone), 100):
                part = gone[k:k + 100]
                self.db.http.request("DELETE", f"/storage/v1/object/{BUCKET}",
                                     json={"prefixes": [f"{i}.jpg" for i in part]}).raise_for_status()
                self.db.delete("feedback_items", id=f"in.({','.join(part)})")
                for i in part:
                    (self.cache / f"{i}.jpg").unlink(missing_ok=True)
            log.info("deleted %d old crops nobody rated or labelled", len(gone))
        except Exception:
            log.exception("could not tidy old crops")
