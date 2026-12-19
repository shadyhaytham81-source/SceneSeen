"""Similar products: taxonomy-filtered vector search. Output is always labelled Similar; it can never become Exact.

The ranking model is `ai.ACTIVE_PRODUCT_MODEL`; every stored vector carries its model version (ProductImage.embedding_model,
SimilarMatch.model) and vectors of another version are never compared. Other installed models can be tried in the Similarity Lab
(`rank_with_model`): they embed the candidate photos on the fly (cached on disk) instead of reading the database column."""
from __future__ import annotations

import hashlib
import re

import numpy as np
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db.models import Brand, Organization, Product, ProductImage
from . import ai
from .storage import storage

# Cosine floor below which we say "no close match". NOT a probability. Per model, because cosine scales differ between models; chosen
# from the measured score distributions of right and wrong pairs (docs/EVALUATION_PLATFORM.md, reports/platform/similarity_models.json).
MIN_SIMILARITY_BY_MODEL = {"openclip-b32": 0.55, "dinov2-small": 0.50, "marqo-fashionclip": 0.60, "marqo-fashionsiglip": 0.70}
MIN_SIMILARITY = MIN_SIMILARITY_BY_MODEL[ai.ACTIVE_PRODUCT_MODEL]
# Crops cut out of a film frame or a photo of a screen sit in another domain than catalogue photos: the same garment scores far lower
# (median top-1 0.44 on 137 scene crops, 0.60 floor kept 1 of 156 labelled pairs). Measured on agent-labelled pairs (docs/EVALUATION_PLATFORM.md,
# "Unknown scene"): cosine did NOT separate wrong from acceptable matches there (median 0.45 wrong / 0.42 acceptable / 0.40 good), so this floor is
# a "nothing close at all" cut that keeps coverage, not a precision knob. Relevance comes from the type rule, the colour gate and the tailored-suit rule.
SCENE_MIN_SIMILARITY_BY_MODEL = {"openclip-b32": 0.35, "dinov2-small": 0.35, "marqo-fashionclip": 0.40, "marqo-fashionsiglip": 0.45}
# a suit / blazer query is not answered by a biker or field jacket: jackets qualify only when the title says they are tailored
TAILORED = re.compile(r"\b(blazer|suit|tailor(ed|ing)?|tuxedo|dinner jacket|sport ?coat|formal|trench)\b|بدلة|بليزر", re.I)
TAILORABLE = {"jacket", "coat", "overshirt", "vest"}
COLOR = {"same": .04, "near": .02, "different": -.04, "unknown": 0.0}


# Children's products look like the adult ones in miniature, so the picture alone cannot tell them apart; the title can.
CHILD = re.compile(r"\b(kids?|child(ren)?('?s)?|boys?|girls?|bab(y|ies)|toddlers?|infants?)\b|أطفال|اطفال|ولادي|بناتي", re.I)


def sellable():
    """Products a viewer may see."""
    return (Product.visible.is_(True), Product.moderation == "approved", Product.archived_at.is_(None), Brand.visible.is_(True), Organization.status == "approved")


def floor(model: str | None = None, scene: bool = False) -> float:
    model = model or ai.ACTIVE_PRODUCT_MODEL
    if scene:
        return SCENE_MIN_SIMILARITY_BY_MODEL.get(model, 0.40)
    return MIN_SIMILARITY if model == ai.ACTIVE_PRODUCT_MODEL else MIN_SIMILARITY_BY_MODEL.get(model, 0.55)


def _db_scores(db: Session, vec: np.ndarray, types: list[str] | None, brand_ids: list[str] | None, umbrella: str | None, hidden: bool, limit: int):
    """[(product id, cosine, candidate count)] from the pgvector column, current model version only."""
    dist = ProductImage.embedding.cosine_distance(vec.tolist())
    where = [ProductImage.embedding.is_not(None), ProductImage.embedding_model == ai.product_version()] + ([] if hidden else list(sellable()))
    if types is not None:
        where.append(Product.product_type.in_(types))
    if brand_ids:
        where.append(Product.brand_id.in_(brand_ids))
    if umbrella:
        where.append(Product.umbrella == umbrella)
    base = select(Product.id).join(ProductImage).join(Brand).join(Organization).where(*where)
    n = db.scalar(select(func.count()).select_from(base.group_by(Product.id).subquery()))
    rows = db.execute(select(Product.id, func.min(dist).label("d")).join(ProductImage).join(Brand).join(Organization).where(*where).group_by(Product.id)
                      .order_by("d").limit(limit)).all()
    return [(pid, 1 - d) for pid, d in rows], int(n or 0)


def _cached_vec(model: str, im_row: ProductImage) -> np.ndarray | None:
    from ..settings import get_settings
    if not im_row.storage_key or not storage().exists(im_row.storage_key):
        return None
    d = get_settings().var_dir / "embcache" / model
    d.mkdir(parents=True, exist_ok=True)
    f = d / (hashlib.sha1(f"{im_row.storage_key}|{im_row.crop_box}".encode()).hexdigest() + ".npy")
    if f.exists():
        return np.load(f)
    im = Image.open(storage().local(im_row.storage_key)).convert("RGB")
    if im_row.crop_box:
        im = ai.crop(im, im_row.crop_box)
    v = ai.embed_products([im], model)[0]
    np.save(f, v)
    return v


def _mem_scores(db: Session, model: str, vec: np.ndarray, types: list[str] | None, brand_ids: list[str] | None, umbrella: str | None, hidden: bool, limit: int):
    """The same ranking for ANY installed model, computed in memory (Similarity Lab; slow the first time, cached afterwards)."""
    st = select(ProductImage).join(Product).join(Brand).join(Organization).where(*([] if hidden else list(sellable())))
    if types is not None:
        st = st.where(Product.product_type.in_(types))
    if brand_ids:
        st = st.where(Product.brand_id.in_(brand_ids))
    if umbrella:
        st = st.where(Product.umbrella == umbrella)
    best: dict[str, float] = {}
    for row in db.scalars(st):
        v = _cached_vec(model, row)
        if v is not None:
            s = float(np.dot(vec, v))
            best[row.product_id] = max(best.get(row.product_id, -1.0), s)
    return sorted(best.items(), key=lambda x: -x[1])[:limit], len(best)


def find(db: Session, vec: np.ndarray, label: str, type_id: str | None, color: str | None, k: int = 6, brand_id: str | None = None,
         min_similarity: float | None = None, *, brand_ids: list[str] | None = None, umbrella: str | None = None, model: str | None = None,
         unfiltered: bool = False, include_hidden: bool = False, stats: dict | None = None, scene: bool = False) -> tuple[list[dict], str | None]:
    """([{product, similarity, tier}], message). Strict types only; broader compatible types when there is nothing else.
    `unfiltered` (Lab only) skips the type rule and ranks every product. `stats`, when given, receives candidate counts.
    `scene`: the query vector is a crop of a film frame / photo of a screen: uses the scene floor and two extra relevance rules (a clearly different
    single colour is dropped; a suit is only answered by blazers or tailored-looking jackets)."""
    from sceneseen.commercial.product_taxonomy import ProductInfo, load_taxonomy

    model = model or ai.ACTIVE_PRODUCT_MODEL
    floor_ = floor(model, scene) if min_similarity is None else min_similarity
    brands = list(brand_ids or ([brand_id] if brand_id else [])) or None
    tax = load_taxonomy()
    q = tax.detection_query(label, type_id, color)
    if unfiltered:
        tiers = [("any", None)]
    else:
        if not q.strict_types and not q.broad_types:
            return [], "No catalogue on SceneSeen sells this kind of object yet."
        tiers = [("strict", list(q.strict_types)), ("broad", list(q.broad_types))]
    out, used = [], set()
    cand = 0
    for tier, types in tiers:
        if out or (types is not None and not types):             # a hoodie is not an alternative to a tee while tees exist
            continue
        if model == ai.ACTIVE_PRODUCT_MODEL:
            scored_rows, n = _db_scores(db, vec, types, brands, umbrella, include_hidden, k * 4)
        else:
            scored_rows, n = _mem_scores(db, model, vec, types, brands, umbrella, include_hidden, k * 4)
        cand += n
        rows = [(pid, s) for pid, s in scored_rows if pid not in used and s >= floor_]
        prods = {p.id: p for p in db.scalars(select(Product).where(Product.id.in_([r[0] for r in rows])).options(
            selectinload(Product.images), selectinload(Product.brand)))}
        scored = []
        for pid, s in rows:
            p = prods[pid]
            if CHILD.search(p.title) and not CHILD.search(label):
                continue
            rel = tax.color_relation(q.color, ProductInfo(p.product_type, p.umbrella, tuple(p.colors)))
            if scene and rel == "different" and len(p.colors) == 1:
                continue
            if scene and q.detection_type == "suit" and p.product_type in TAILORABLE and not TAILORED.search(p.title):
                continue
            adj = COLOR[rel] * (.25 if rel == "different" and len(p.colors) > 1 else 1)
            scored.append((s + adj, s, p))
        for _, s, p in sorted(scored, key=lambda x: -x[0])[:k - len(out)]:
            used.add(p.id)
            out.append({"product": p, "similarity": round(float(s), 4), "tier": tier})
    if stats is not None:
        stats.update(candidates=cand, model=ai.product_version(model), floor=floor_)
    return out, None if out else "No close match yet."


def reembed_stale(db: Session, brand_id: str | None = None) -> list[str]:
    """Brand ids that still hold product photos embedded with another model version; each needs an "embed_brand" job
    (catalogue.embed_brand re-embeds exactly the stale rows and stamps them with ai.product_version())."""
    st = (select(Product.brand_id).join(ProductImage).where(ProductImage.storage_key.is_not(None) | ProductImage.source_url.is_not(None),
                                                            ProductImage.embedding_model.is_distinct_from(ai.product_version())).group_by(Product.brand_id))
    if brand_id:
        st = st.where(Product.brand_id == brand_id)
    return list(db.scalars(st))


def live(db: Session, *, occurrence_ids: list[str] | None = None, vector: np.ndarray | None = None, type_id: str | None = None, label: str = "",
         color: str | None = None, brand_ids: list[str] | None = None, k: int = 6, model: str | None = None) -> list[dict]:
    """Similar products RIGHT NOW: ranked at request time from the current catalogue (what `sellable()` allows and has a vector of the
    active model), never from a stored result. A product imported or published a minute ago can be returned; an unpublished or archived one
    cannot. Relevance only (visual similarity, strict type first, colour nudge); nothing is boosted.

    Query vector: `vector`, or the mean of the stored object embeddings of `occurrence_ids` (all of one object instance).
    Returns [{"product_id", "similarity", "tier", "rank", "model_version"}], best first; [] when nothing is close (see `floor`).
    Callers may cache the answer briefly under their own catalogue version (bump it on publish, unpublish, archive, import, re-embed)."""
    from ..db.models import ObjectOccurrence

    if vector is None:
        if not occurrence_ids:
            raise ValueError("live() needs a vector or occurrence_ids")
        from ..db.models import Episode
        from .tasks import crops_current
        eps = db.scalars(select(Episode).where(Episode.id.in_(select(ObjectOccurrence.episode_id).where(ObjectOccurrence.id.in_(occurrence_ids))))).all()
        if model is None and any(not crops_current(e) for e in eps):
            # These vectors come from another model. Same length, different space: comparing them would give meaningless scores.
            # The worker re-describes such episodes (housekeeping); until then there is honestly nothing to suggest.
            return []
        vs = [np.asarray(v, np.float32) for v in db.scalars(select(ObjectOccurrence.embedding).where(ObjectOccurrence.id.in_(occurrence_ids),
                                                                                                         ObjectOccurrence.embedding.is_not(None)))]
        if not vs:
            return []
        vector = np.mean(vs, 0)
    vector = np.asarray(vector, np.float32)
    vector = vector / max(float(np.linalg.norm(vector)), 1e-9)
    found, _ = find(db, vector, label, type_id, color, k, brand_ids=brand_ids, model=model, scene=True)
    version = ai.product_version(model) if model else ai.product_version()
    return [{"product_id": m["product"].id, "similarity": m["similarity"], "tier": m["tier"], "rank": n, "model_version": version} for n, m in enumerate(found, 1)]
