"""Re-run the product classifier (catalogue.describe) over stored products, report what would change, optionally apply.

Fixes rows classified by an older taxonomy (e.g. "T-shirt" read as shirt) without a re-import. Products keep their images; those whose type
changed are re-embedded (the garment crop depends on the type). A product the classifier no longer recognises keeps its type.
A change of product type is part of a product's identity: placements that used it are re-opened for review (docs/SECURITY.md)."""
from __future__ import annotations

from collections import Counter

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db.models import Placement, Product, ProductImage
from . import catalogue, jobs


def plan(db: Session, brand_id: str | None = None, include_archived: bool = False, apply: bool = False, user=None, sample: int = 100, batch: int = 500) -> dict:
    st = select(Product.id).order_by(Product.id)
    if brand_id:
        st = st.where(Product.brand_id == brand_id)
    if not include_archived:
        st = st.where(Product.moderation != "archived")
    ids = list(db.scalars(st))
    scanned = changed = kept = colour_only = reopened = 0
    moves: Counter = Counter()
    rows, brands = [], set()
    for i in range(0, len(ids), batch):
        for p in db.scalars(select(Product).where(Product.id.in_(ids[i:i + batch])).options(selectinload(Product.images))):
            scanned += 1
            info = catalogue.describe(p.title, p.category or "", list(p.colors or []))
            new_type, new_umb, new_cols = info.product_type, info.umbrella, list(info.colors)
            if new_type is None and p.product_type is not None:
                kept += 1                                   # never throw away a type because the rules no longer see it
                new_type, new_umb = p.product_type, p.umbrella
            type_changed, umb_changed = new_type != p.product_type, new_umb != p.umbrella
            cols_changed = sorted(new_cols) != sorted(p.colors or [])
            if not (type_changed or umb_changed or cols_changed):
                continue
            changed += 1
            colour_only += not type_changed
            uses = db.scalar(select(func.count()).select_from(Placement).where(Placement.product_id == p.id, Placement.status == "approved")) \
                if type_changed else 0
            if type_changed:
                moves[(p.product_type, new_type)] += 1
            if len(rows) < sample:
                rows.append({"product_id": p.id, "brand_id": p.brand_id, "title": p.title, "category": p.category, "from_type": p.product_type, "to_type": new_type,
                             "from_colors": list(p.colors or []), "to_colors": new_cols, "placements_reopened": uses})
            if apply:
                before = catalogue.identity(p)
                p.product_type, p.umbrella, p.colors = new_type, new_umb, new_cols
                if type_changed:
                    for im in p.images:
                        im.embedding = None
                    brands.add(p.brand_id)
                    catalogue.recheck(db, p, before, user)
                    reopened += uses
        if apply:
            db.flush()
    queued = []
    if apply:
        for b in sorted(brands):
            queued.append(jobs.enqueue(db, "embed_brand", brand_id=b, user=user).id)
    return {"dry_run": not apply, "applied": apply, "scanned": scanned, "changed": changed, "type_changes": changed - colour_only, "colour_only_changes": colour_only,
            "kept_unrecognised": kept, "placements_reopened": reopened,
            "transitions": [{"from": a, "to": b, "count": n} for (a, b), n in moves.most_common()], "sample": rows, "embed_jobs": queued}
