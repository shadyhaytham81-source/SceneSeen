"""Catalogue search in Supabase with pgvector (db/002_product_photos.sql), so nobody needs the catalogue files.

Same ranking as sceneseen.commercial.matching: product type first, then visual similarity, then a small colour adjustment.
"""
from __future__ import annotations

import json

import numpy as np

from ..database import Database, vector_text

POOL = 200                      # products the database returns before colour re-orders them


def search(db: Database, vector: np.ndarray, query, k: int, colour_weights: dict, colour_confidence: float) -> list[dict]:
    """Rows of match_products, best first. `query` is a product_taxonomy.DetectionQuery."""
    out: list[dict] = []
    for types in (query.strict_types, query.broad_types):       # broader types only fill up a short list
        if types and len(out) < k:
            rows = db.call("match_products", query=vector_text(vector), types=list(types), k=POOL)
            for r in rows:
                r["score"] += _colour_adjustment(r, query.color, colour_weights, colour_confidence)
            used = {r["product_id"] for r in out}
            rows = sorted((r for r in rows if r["product_id"] not in used), key=lambda r: -r["score"])
            out += rows[:k - len(out)]
    return out


def _colour_adjustment(row: dict, colour: str | None, weights: dict, confidence: float) -> float:
    from sceneseen.commercial.product_taxonomy import ProductInfo, load_taxonomy

    info = ProductInfo(None, None, tuple(row["colours"]))
    relation = load_taxonomy().color_relation(colour, info)
    if relation == "unknown":
        return 0.0
    if relation == "different" and info.multicolor:
        relation = "different_multicolor"
    return weights[relation] * min(max(confidence, 0.0), 1.0) * (0.5 if row["colour_from_photo"] else 1.0)


def photos(db: Database, product_id: str) -> list[dict]:
    return db.read("product_photos", product_id=f"eq.{product_id}")


def similar(db: Database, product_id: str, category: str, k: int) -> list[str]:
    """Ids of other products of the same type that look most like this one."""
    vectors = [json.loads(p["embedding"]) for p in photos(db, product_id)]
    if not vectors:
        return []
    mean = np.mean(vectors, axis=0)
    rows = db.call("match_products", query=vector_text(mean / np.linalg.norm(mean)), types=[category], k=k + 1)
    return [r["product_id"] for r in rows if r["product_id"] != product_id][:k]
