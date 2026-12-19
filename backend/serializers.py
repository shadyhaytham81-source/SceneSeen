"""JSON shapes shared by routes. Anything public goes through here, so private fields cannot leak by accident."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from .db.models import Brand, Episode, ObjectInstance, Organization, Placement, Product, Season, Show
from .services.similar import sellable
from .services.storage import public_url, sign


def brand(b: Brand) -> dict:
    return {"id": b.id, "name": b.name, "slug": b.slug, "description": b.description, "website": b.website, "logo_url": public_url(b.logo_key),
            "price_tier": b.price_tier, "partner_verified": bool(b.partner_verified)}


def product(p: Product, full: bool = False) -> dict:
    im = next((public_url(i.storage_key) for i in p.images if i.storage_key), None)
    d = {"id": p.id, "title": p.title, "price": p.price, "compare_at_price": p.compare_at_price, "currency": p.currency, "available": p.available,
         "category": p.category, "product_type": p.product_type, "umbrella": p.umbrella, "colors": list(p.colors or []), "image_url": im,
         "brand": {"id": p.brand.id, "name": p.brand.name, "slug": p.brand.slug, "partner_verified": bool(p.brand.partner_verified)}}
    if full:
        d |= {"description": p.description, "images": [public_url(i.storage_key) for i in p.images if i.storage_key], "sku": p.sku,
              "variants": [{"id": v.id, "name": v.name, "color": v.color, "size": v.size, "price": v.price, "sku": v.sku} for v in p.variants]}
    return d


def products_by_id(db: Session, ids) -> dict[str, Product]:
    """Only products viewers may see."""
    ids = [i for i in set(ids) if i]
    if not ids:
        return {}
    return {p.id: p for p in db.scalars(select(Product).join(Brand).join(Organization).where(Product.id.in_(ids), *sellable())
                                        .options(selectinload(Product.images), selectinload(Product.brand)))}


def show(s: Show) -> dict:
    return {"id": s.id, "title": s.title, "title_ar": s.title_ar, "slug": s.slug, "kind": s.kind, "synopsis": s.synopsis, "year": s.year,
            "poster_url": public_url(s.poster_key), "credit": s.credit}


def episode_line(e: Episode, season: int) -> dict:
    return {"id": e.id, "season": season, "number": e.number, "title": e.title, "duration": e.duration}


def placement(p: Placement) -> dict:
    return {"id": p.id, "instance_id": p.instance_id, "status": p.status, "brand_id": p.brand_id, "brand": p.brand.name if p.brand else p.brand_text,
            "product": {"id": p.product.id, "title": p.product.title} if p.product else None,
            "variant": {"id": p.variant.id, "name": p.variant.name} if p.variant else None, "evidence_kind": p.evidence_kind,
            "evidence": p.evidence, "notes": p.notes, "submitted_by": p.submitted_by, "reviewed_by": p.reviewed_by,
            "reviewed_at": p.reviewed_at, "created_at": p.created_at}


def snapshot_public(db: Session, snap: dict, scene_id: str | None = None) -> list[dict]:
    """Scenes of a publication with live product data. Revoked identities and hidden products drop out at once."""
    from .services.publishing import exact_in_scene

    from .services import livesim
    scenes = [s for s in snap["scenes"] if scene_id is None or s["scene_id"] == scene_id]
    live = livesim.for_objects(db, [o for s in scenes for o in s["objects"]])
    prods = products_by_id(db, [o["exact"]["product_id"] for s in scenes for o in s["objects"] if o["exact"]]
                           + [m["product_id"] for ms in live.values() for m in ms])
    out = []
    for s in scenes:
        objs, ok = [], exact_in_scene(db, s)
        for o in s["objects"]:
            ex = o["exact"] if o["exact"] and o["exact"]["placement_id"] in ok else None
            exact = brand_known = None
            if ex:
                who = {"brand": ex["brand"], "brand_id": ex["brand_id"], "verified_by": ex["verified_by"], "verified_at": ex["verified_at"]}
                p = prods.get(ex["product_id"])
                if p:
                    exact = {"label": "Exact", **who, "variant": ex["variant"], "product": product(p)}
                elif ex["brand"]:                 # the maker is verified, the item is not (or is no longer offered): never called Exact
                    brand_known = {"label": "Brand confirmed", **who}
            sim = [{"label": "Similar", "similarity": m["similarity"], "product": product(prods[m["product_id"]])} for m in live.get(o["instance_id"], [])
                   if m["product_id"] in prods and not (ex and exact and m["product_id"] == ex["product_id"])][:6]
            # A machine guess with nothing to offer stays hidden; an object a person confirmed is shown even without a product
            # ("no close match yet"), so the viewer can still select it and the platform learns what is missing.
            if not exact and not sim and not brand_known and o.get("review") != "confirmed":
                continue
            objs.append({"instance_id": o["instance_id"], "label": o["label"], "category": o["category"], "crop_url": public_url(o["crop_key"]),
                         "first_seen": o["first_seen"], "last_seen": o["last_seen"], "appearances": o["appearances"], "exact": exact, "brand_known": brand_known, "similar": sim,
                         "spots": [{"frame_url": public_url(x["frame_key"]), "time": x["time"], "box": x["box"]} for x in o.get("spots", [])]})
        out.append({"id": s["scene_id"], "number": s["number"], "start": s["start"], "end": s["end"], "title": s["title"],
                    "thumb_url": public_url(s["thumb_key"]), "objects": objs, "exact_count": sum(1 for o in objs if o["exact"]),
                    "similar_count": sum(1 for o in objs if not o["exact"])})
    return out


def private(key: str | None) -> str | None:
    return sign(key) if key else None


def instance(i: ObjectInstance, p: Placement | None = None, pending: Placement | None = None, full: bool = False) -> dict:
    obs = [o for o in i.occurrences if o.observed]
    best = max(obs or i.occurrences, key=lambda o: o.detection_score or 0, default=None)
    d = {"id": i.id, "type_id": i.type_id, "label": i.label, "category": i.category, "color": i.color, "origin": i.origin, "review": i.review,
         "commercial_relevance": round(i.relevance, 3), "detection_confidence": round(best.detection_score, 3) if best and best.detection_score else None,
         "crop_url": private(best.crop_key) if best else None, "appearances": len(i.occurrences), "observed": len(obs),
         "first_seen": min((o.start for o in i.occurrences), default=None), "last_seen": max((o.end for o in i.occurrences), default=None),
         "shot_ids": sorted({o.shot_id for o in i.occurrences}), "placement": placement(p) if p else None, "pending": placement(pending) if pending else None}
    if full:
        d["occurrences"] = [{"id": o.id, "shot_id": o.shot_id, "start": o.start, "end": o.end, "box": o.box, "observed": o.observed,
                             "detection_confidence": o.detection_score, "crop_url": private(o.crop_key)} for o in i.occurrences]
    return d


def season_of(db: Session, e: Episode) -> tuple[Season, Show]:
    return db.execute(select(Season, Show).join(Show, Show.id == Season.show_id).where(Season.id == e.season_id)).one()
