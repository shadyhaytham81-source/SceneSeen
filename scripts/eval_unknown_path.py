"""Unknown content: when recognition rejects a photo, does the scan still return detected items with similar products, and does it
claim no show, episode or scene?  Real models, the real database and the real response builder (viewer._scan_out); nothing is written
(the Scan object is built but never added).  Frames come from videos that are NOT indexed (data/videos, data/uploads; evaluation only).

Usage: python scripts/eval_unknown_path.py [frames=12]      Writes reports/platform/unknown_path.json"""
from __future__ import annotations

import io
import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

R = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(R))
import cv2  # noqa: E402

from backend.db.models import Scan  # noqa: E402
from backend.db.session import session_scope  # noqa: E402
from backend.routes import viewer  # noqa: E402
from backend.services import ai, recognition  # noqa: E402
from backend.services import similar  # noqa: E402

N = int(sys.argv[1]) if len(sys.argv) > 1 else 12
rng = np.random.default_rng(3)
demo = {round(cv2.VideoCapture(str(p)).get(7) / max(cv2.VideoCapture(str(p)).get(5), 1)) for p in (R / "data/synthetic").glob("*.mp4")}
files = [p for p in sorted(list((R / "data/videos").iterdir()) + list((R / "data/uploads").iterdir())) if p.suffix.lower() in (".mp4", ".mov")]
pool = []
for p in files:
    c = cv2.VideoCapture(str(p))
    d = c.get(7) / max(c.get(5), 1)
    c.release()
    if d > 20 and round(d) not in demo:                     # a copy of a demo episode is the same content, not an unknown
        pool.append((p, d))
picks = [pool[i] for i in rng.choice(len(pool), min(N, len(pool)), replace=False)]
rows = []
with session_scope() as db:
    for p, d in picks:
        c = cv2.VideoCapture(str(p))
        c.set(cv2.CAP_PROP_POS_MSEC, float(rng.uniform(.1, .9)) * d * 1000)
        ok, fr = c.read()
        c.release()
        if not ok:
            continue
        im = Image.fromarray(fr[..., ::-1])
        im.thumbnail((1600, 1600))
        t = time.perf_counter()
        r = recognition.recognise(db, im)
        s = Scan(outcome=r["outcome"], candidates=r["candidates"], detail={"reason": r.get("reason")})
        err = None
        try:
            s.items = viewer._objects(db, im)
        except Exception as e:                                # report it, never hide it
            s.items, err = [], f"{type(e).__name__}: {e}"
        out = viewer._scan_out(db, s)                         # the public response, built exactly as the endpoint does (never stored)
        ms = (time.perf_counter() - t) * 1000
        items = out["detected_items"]
        text = json.dumps(out, default=str).lower()
        rows.append(dict(video=p.name[:40], outcome=out["outcome"], candidates=len(out["candidates"]), episode=out["episode"], scene=out["scene"], detected_items=len(items),
                         items=[{"label": i["label"], "similar": [(m["product"]["title"], m["similarity"], m["label"]) for m in i["similar"][:3]], "message": i["message"]} for i in items],
                         claims_exact="exact" in text.replace("detected_items", ""), error=err, ms=round(ms)))
        print(rows[-1]["video"], rows[-1]["outcome"], "items", len(items), "with similar", sum(bool(i["similar"]) for i in items), flush=True)
rep = {"note": __doc__, "model": ai.product_version(), "similarity_floor": similar.MIN_SIMILARITY, "frames": len(rows),
       "rejected": sum(r["outcome"] == "unknown" for r in rows), "claimed_a_show_or_scene": sum(bool(r["episode"] or r["scene"] or r["candidates"]) for r in rows),
       "with_detected_items": sum(r["detected_items"] > 0 for r in rows), "with_similar_products": sum(any(i["similar"] for i in r["items"]) for r in rows),
       "any_exact": sum(r["claims_exact"] for r in rows), "errors": [r["error"] for r in rows if r["error"]], "median_ms": float(np.median([r["ms"] for r in rows])), "rows": rows}
print({k: v for k, v in rep.items() if k not in ("rows", "note")})
o = R / "reports/platform"
o.mkdir(parents=True, exist_ok=True)
(o / "unknown_path.json").write_text(json.dumps(rep, indent=1, default=str))
