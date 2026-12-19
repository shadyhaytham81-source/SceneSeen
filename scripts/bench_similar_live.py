"""Latency of similar.live() for one scene (6 objects) against N synthetic products, inside a transaction that is ROLLED BACK (the real
database is not changed). Usage: python scripts/bench_similar_live.py [N=1300 ...]   Writes reports/platform/similar_live_latency.json"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import numpy as np

R = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(R))
os.environ.update(SCENESEEN_VAR=tempfile.mkdtemp(prefix="sceneseen-bench-"), DATABASE_URL="", SCENESEEN_ENV="development", JWT_SECRET="b" * 48)   # a throw-away database
from sqlalchemy import select, text  # noqa: E402

from backend.db import models as M  # noqa: E402
from backend.db.session import factory  # noqa: E402
from backend.services import ai, similar  # noqa: E402

from backend.db import session as DB  # noqa: E402

DB.migrate()
rng = np.random.default_rng(1)
TYPES = ["shirt", "t-shirt", "jacket", "hoodie", "jeans", "sneakers", "dress", "watch", "handbag", "sunglasses"]
out = {}
for n in [int(a) for a in sys.argv[1:]] or [1300, 20000]:
    db = factory()()
    try:
        o = M.Organization(kind="brand", name="Bench", slug="bench", status="approved")
        db.add(o)
        db.flush()
        b = M.Brand(org_id=o.id, name="Bench", slug="bench")
        db.add(b)
        db.flush()
        ver = ai.product_version()
        t = time.perf_counter()
        for i in range(0, n, 2000):
            ps = [M.Product(brand_id=b.id, source_id=f"bench{j}", title=f"Bench {j}", product_type=TYPES[j % len(TYPES)], umbrella="tops", colors=[], url="https://x.example/p")
                  for j in range(i, min(n, i + 2000))]
            db.add_all(ps)
            db.flush()
            v = rng.normal(size=(len(ps), 512)).astype(np.float32)
            v /= np.linalg.norm(v, axis=1, keepdims=True)
            for p, x in zip(ps, v):
                db.add(M.ProductImage(product_id=p.id, embedding=x.tolist(), embedding_model=ver))
            db.flush()
        db.execute(text("ANALYZE product_images"))
        ins = time.perf_counter() - t
        ts = []
        for _ in range(8):                                   # 8 scenes x 6 objects
            qs = rng.normal(size=(6, 512)).astype(np.float32)
            t = time.perf_counter()
            for q in qs:
                similar.live(db, vector=q, type_id="shirt", label="Shirt", color=None, k=6, )
            ts.append((time.perf_counter() - t) * 1000)
        plan = db.execute(text("EXPLAIN SELECT product_id FROM product_images ORDER BY embedding <=> (SELECT embedding FROM product_images LIMIT 1) LIMIT 24")).all()
        out[n] = {"scene_6_objects_ms_p50": float(np.percentile(ts, 50)), "scene_p95": float(np.percentile(ts, 95)), "per_object_ms_p50": float(np.percentile(ts, 50)) / 6,
                  "insert_s": round(ins, 1), "plain_knn_plan": [r[0] for r in plan][:4]}
        print(n, out[n], flush=True)
    finally:
        db.rollback()
        db.close()
o = R / "reports/platform"
(o / "similar_live_latency.json").write_text(json.dumps(out, indent=1))
