"""Move this computer's scan crops, ratings and labels (data/feedback/) to Supabase, so the team shares them.

    python -m backend.upload_feedback

Run it once, after backend/db/004_shared_feedback.sql. Safe to run again: anything already uploaded is replaced, not
doubled. The local folder is left as it is. Ratings and labels are saved under SCENESEEN_NAME from .env.
"""
from __future__ import annotations

import io
import json
import sys

from PIL import Image

from .database import Database
from .services.feedback import CROP_SIDE, FeedbackLog
from .services.shared_feedback import SharedFeedbackLog
from .settings import settings


def main() -> None:
    if not settings.supabase_url:
        sys.exit("Supabase is not set up: fill in .env first (see backend/README.md).")
    if not settings.contributor:
        sys.exit("Set SCENESEEN_NAME=<your first name> in .env first, so your ratings and labels carry your name.")
    local = FeedbackLog(settings.feedback_dir)
    shared = SharedFeedbackLog(Database(settings.supabase_url, settings.supabase_secret_key), settings.feedback_cache,
                               settings.contributor)
    who, db = settings.contributor, shared.db

    crops = local.crops()
    for n, c in enumerate(crops, 1):
        with Image.open(local.crop_file(c["id"])) as im:                  # older crops were saved full size
            im = im.convert("RGB")
            im.thumbnail((CROP_SIDE, CROP_SIDE))
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=90)
        shared._upload(c["id"], buf.getvalue())
        meta = json.loads((local.items / f"{c['id']}.json").read_text())
        db.write("feedback_items", [{"id": c["id"], "scan_id": c["scan_id"], "item": meta["item"], "shown": meta["shown"],
                                     "contributor": who}])
        print(f"\rcrops: {n} of {len(crops)}", end="", flush=True)
    print()
    have = {c["id"] for c in crops}

    ratings: dict[tuple[str, str], dict] = {}
    if local.ratings.exists():
        for line in local.ratings.read_text().splitlines():
            r = json.loads(line)
            ratings[(r["item_id"], r["product_id"])] = r                  # the latest line counts
    rows = [{"item_id": r["item_id"], "product_id": r["product_id"], "contributor": who, "verdict": r["verdict"],
             "at": r["at"]} for r in ratings.values() if r["item_id"] in have]
    if rows:
        db.write("feedback_ratings", rows, key="item_id,product_id,contributor")
    print(f"ratings: {len(rows)}")

    truth = [{"item_id": t["item_id"], "contributor": who, "type": t.get("type"), "colour": t.get("colour"),
              "skip": bool(t.get("skip")), "at": t["at"]} for t in local.truth().values() if t["item_id"] in have]
    if truth:
        db.write("feedback_truth", truth, key="item_id,contributor")
    print(f"labels: {len(truth)}")
    print(f"Done. Supabase now holds {len(shared.crops())} crops from the team.")


if __name__ == "__main__":
    main()
