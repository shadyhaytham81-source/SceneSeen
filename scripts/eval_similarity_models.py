"""Which image model should rank similar products?  AUTOMATIC PROXY benchmark; there are no human labels, so every number below is a proxy:

 1. Catalogue self-retrieval (IN YOUR SHOE, 130 products with local photos): query = one photo of a product that has several, target =
    the same product's other photo(s). Gallery = every other photo. Measures photo-to-photo identity, not TV-crop-to-product.
 2. Crop to own product (Cairo demo): query = a detected crop of a garment from a DIFFERENT moment than the one used as the product photo
    (the product photo is a crop of the same object, so the right answer is true by construction); the gallery holds all demo products
    plus the IN YOUR SHOE catalogue as distractors. Tiny (see n) and an easy near-duplicate case.
 3. Type consistency: share of the top-k products whose catalogue type is compatible with the query type (no type filter applied).
Both "full photo" and "garment crop" (the platform's own OWLv2 garment cropping) galleries are measured. Run with HF_HOME set to the cache that holds the weights.

Usage: python scripts/eval_similarity_models.py        Writes reports/platform/similarity_models.json"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
from PIL import Image

R = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(R))
from sqlalchemy import select  # noqa: E402

from backend.db.models import ObjectInstance, ObjectOccurrence, Product, ProductImage  # noqa: E402
from backend.db.session import session_scope  # noqa: E402
from backend.services import ai, catalogue  # noqa: E402
from backend.services.storage import storage  # noqa: E402
from sceneseen.commercial.product_taxonomy import load_taxonomy  # noqa: E402

CACHE = R / "data/platform/eval_cache"
CACHE.mkdir(parents=True, exist_ok=True)
CAT = R / "data/catalogues/in_your_shoe"
TAX = load_taxonomy()
MODELS = [m for m in ("openclip-b32", "dinov2-small", "marqo-fashionclip", "marqo-fashionsiglip") if m in ai.installed_product_models()]
print("installed:", MODELS)


def rss_mb() -> float:
    return int(subprocess.run(["ps", "-o", "rss=", "-p", str(os.getpid())], capture_output=True, text=True).stdout or 0) / 1024


# ---------------------------------------------------------------- galleries
items = []        # one per photo: dict(src, product, type, path/image bytes)
for line in (CAT / "catalogue.jsonl").read_text().splitlines():
    r = json.loads(line)
    info = catalogue.describe(r["name"], r.get("category") or r.get("product_type") or "", [])
    for rel in r.get("local_images") or []:
        f = CAT / rel
        if f.exists():
            items.append(dict(src="iys", product="iys:" + r["handle"], type=info.product_type, umbrella=info.umbrella, title=r["name"], path=f))
queries_cairo = []
with session_scope() as db:
    for p in db.scalars(select(Product)):
        for im in db.scalars(select(ProductImage).where(ProductImage.product_id == p.id)):
            if im.storage_key and storage().exists(im.storage_key):
                items.append(dict(src="demo", product=f"demo:{p.id}", type=p.product_type, umbrella=p.umbrella, title=p.title, path=storage().local(im.storage_key),
                                  sha=im.sha256))
    # Cairo: crops of the same object at other moments
    for p in db.scalars(select(Product).where(Product.source_id.like("cairo-%"))):
        iid = p.source_id.removeprefix("cairo-")
        pim = db.scalar(select(ProductImage).where(ProductImage.product_id == p.id))
        occ = db.scalars(select(ObjectOccurrence).where(ObjectOccurrence.instance_id == iid, ObjectOccurrence.crop_key.is_not(None))).all()
        for o in occ:
            if storage().exists(o.crop_key) and pim:
                queries_cairo.append(dict(product=f"demo:{p.id}", type_id=db.get(ObjectInstance, iid).type_id, label=db.get(ObjectInstance, iid).label, path=storage().local(o.crop_key),
                                          pkey=pim.storage_key))
    all_crops = [dict(path=storage().local(o.crop_key), type_id=i.type_id, label=i.label, instance=i.id) for o, i in db.execute(
        select(ObjectOccurrence, ObjectInstance).join(ObjectInstance, ObjectInstance.id == ObjectOccurrence.instance_id).where(ObjectOccurrence.crop_key.is_not(None)))
        if storage().exists(o.crop_key)]
in_gallery = {it["product"] for it in items if it["src"] == "demo"}
queries_cairo = [q for q in queries_cairo if q["product"] in in_gallery]
# the product photo is the best occurrence crop re-encoded: that near-identical photo is excluded per query (cosine > .985) inside evaluate()
print(len(items), "gallery photos;", len(queries_cairo), "Cairo crops;", len(all_crops), "crops overall")


def crop_variant(it):
    """The garment-cropped version of a gallery photo, cached as JPEG."""
    key = hashlib.sha1(str(it["path"]).encode()).hexdigest()[:16] + f"_{it['type']}"
    f = CACHE / f"garment_{key}.jpg"
    if f.exists():
        return Image.open(f).convert("RGB")
    im = Image.open(it["path"]).convert("RGB")
    c, _ = ai.garment_crop(im, it["type"])
    c.save(f, "JPEG", quality=90)
    return c


def load(path):
    return Image.open(path).convert("RGB")


t = time.perf_counter()
FULL = [load(it["path"]) for it in items]
CROP = [crop_variant(it) for it in items]
print(f"garment crops ready in {time.perf_counter() - t:.0f}s", flush=True)
if os.environ.get("CROPS_ONLY"):
    sys.exit(0)                                       # only warm the garment-crop cache (OWLv2 is the slow part)
QCAIRO = [load(q["path"]) for q in queries_cairo]
# the occurrence that WAS cut out as the product photo is the photo itself: not a query (compare pixels, so no model decides this)
def _is_photo(img, pkey):
    a = np.asarray(img.resize((64, 64)), np.float32)
    b = np.asarray(load(storage().local(pkey)).resize((64, 64)), np.float32)
    return float(np.abs(a - b).mean()) < 6
_keep = [not _is_photo(im, q["pkey"]) for im, q in zip(QCAIRO, queries_cairo)]
print("Cairo crops that are the product photo itself, dropped:", _keep.count(False))
queries_cairo = [q for q, k in zip(queries_cairo, _keep) if k]
QCAIRO = [im for im, k in zip(QCAIRO, _keep) if k]
QCROPS = [load(c["path"]) for c in all_crops]
# padded crops a model sees at query time are the stored crops as they are (they already carry the 8 % padding)

prod_of = np.array([it["product"] for it in items])
type_of = np.array([it["type"] for it in items])
prods = sorted(set(prod_of))
pidx = {p: i for i, p in enumerate(prods)}
ptype = {it["product"]: it["type"] for it in items}
pumb = {it["product"]: it["umbrella"] for it in items}
photo_prod = np.array([pidx[p] for p in prod_of])


def product_scores(sim: np.ndarray, exclude: np.ndarray | None = None) -> np.ndarray:
    """[Q, P] best photo similarity per product (exclude: [Q, G] boolean photos to ignore)."""
    if exclude is not None:
        sim = np.where(exclude, -9, sim)
    out = np.full((sim.shape[0], len(prods)), -9.0, np.float32)
    for g in range(sim.shape[1]):
        out[:, photo_prod[g]] = np.maximum(out[:, photo_prod[g]], sim[:, g])
    return out


def at_k(rank_prods: np.ndarray, truth: np.ndarray, ks=(1, 5, 10)):
    return {f"recall@{k}": float(np.mean([truth[i] in rank_prods[i, :k] for i in range(len(truth))])) for k in ks}


grid = [round(x, 2) for x in np.arange(.45, .91, .05)]
pct = lambda a, p: float(np.percentile(a, p)) if len(a) else None


def evaluate(model: str, mode: str, G: np.ndarray, Qiys: np.ndarray, Qcairo: np.ndarray, Qall: np.ndarray) -> dict:
    out = {}
    # 1. IYS self-retrieval: each IYS photo of a product that has >= 2 photos
    iys = [i for i, it in enumerate(items) if it["src"] == "iys"]
    counts = defaultdict(int)
    for i in iys:
        counts[prod_of[i]] += 1
    qs = [i for i in iys if counts[prod_of[i]] >= 2]
    sim = G[qs] @ G.T
    ex = np.zeros_like(sim, bool)
    for r, i in enumerate(qs):
        ex[r, i] = True                                   # never itself
    ps = product_scores(sim, ex)
    rank = np.argsort(-ps, 1)[:, :20]
    truth = np.array([pidx[prod_of[i]] for i in qs])
    out["iys_self"] = {"n": len(qs)} | at_k(rank, truth)
    # same, with the platform's strict-type-first rule: only products of the query's own type are candidates
    tp = np.array([ptype[p] for p in prods])
    typed = []
    for r, i in enumerate(qs):
        keep = tp == ptype[prod_of[i]]
        s = np.where(keep, ps[r], -9)
        typed.append(np.argsort(-s)[:10])
    out["iys_self_typed"] = at_k(np.array(typed), truth)
    # type precision@k over the unfiltered ranking, excluding the true product (does the model keep types apart?)
    for k in (1, 5, 10):
        v = []
        for r, i in enumerate(qs):
            others = [p for p in rank[r] if p != pidx[prod_of[i]] and ps[r, p] > -9][:k]
            v.append(np.mean([tp[p] == ptype[prod_of[i]] for p in others]) if others else 0)
        out.setdefault("iys_type_precision", {})[f"p@{k}"] = float(np.mean(v))
    # 2. Cairo crops -> own product, gallery = all products (demo + IYS)
    if len(Qcairo):
        sim = Qcairo @ G.T
        ps2 = product_scores(sim)
        rank2 = np.argsort(-ps2, 1)[:, :20]
        truth2 = np.array([pidx[q["product"]] for q in queries_cairo])
        out["cairo_crop_to_product"] = {"n": len(truth2)} | at_k(rank2, truth2)
        typed = []
        for r, q in enumerate(queries_cairo):
            strict = set(TAX.detection_query(q["label"], q["type_id"], None).strict_types)
            keep = np.array([t in strict for t in tp])
            typed.append(np.argsort(-np.where(keep, ps2[r], -9))[:10])
        out["cairo_crop_to_product_typed"] = at_k(np.array(typed), truth2)
        cpos, cneg, by_type = [], [], defaultdict(list)
        for r, q in enumerate(queries_cairo):
            strict = set(TAX.detection_query(q["label"], q["type_id"], None).strict_types)
            keep = np.array([t in strict for t in tp])
            s2 = np.where(keep, ps2[r], -9)
            own = ps2[r, pidx[q["product"]]]
            cpos.append(float(own))
            cneg += [float(x) for x in s2[np.arange(len(prods)) != pidx[q["product"]]] if x > -9]
            by_type[q["type_id"]].append(bool(np.argmax(ps2[r]) == pidx[q["product"]]))
        out["cairo_scores"] = {"correct": sorted(round(x, 3) for x in cpos), "wrong_same_type_p50_p95_max": [pct(cneg, 50), pct(cneg, 95), max(cneg)] if cneg else None,
                               "floor_table": {str(g): {"correct_kept": float(np.mean([x >= g for x in cpos])), "wrong_kept": float(np.mean([x >= g for x in cneg])) if cneg else None} for g in grid}}
        out["cairo_top1_by_type"] = {k: [int(sum(v)), len(v)] for k, v in by_type.items()}
    # 3. type consistency of the unfiltered top-k for every crop that has a compatible product in the gallery
    sim = Qall @ G.T
    ps3 = product_scores(sim)
    rank3 = np.argsort(-ps3, 1)[:, :10]
    res = {k: [] for k in (1, 5, 10)}
    for r, c in enumerate(all_crops):
        strict = set(TAX.detection_query(c["label"], c["type_id"], None).strict_types)
        if not any(t in strict for t in tp):
            continue
        for k in res:
            res[k].append(np.mean([tp[p] in strict for p in rank3[r, :k]]))
    out["crop_type_consistency"] = {"crops": len(res[1])} | {f"p@{k}": float(np.mean(v)) for k, v in res.items()}
    # 4. score distributions (for the similarity floor): best product score of correct vs wrong top-1, type-filtered
    pos, neg = [], []
    for r, i in enumerate(qs):
        s = np.where(tp == ptype[prod_of[i]], ps[r], -9)
        top = int(np.argmax(s))
        (pos if top == pidx[prod_of[i]] else neg).append(float(s[top]))
        # every wrong same-type product's score counts as an incorrect pair
        neg += [float(x) for x in s[(tp == ptype[prod_of[i]]) & (np.arange(len(prods)) != pidx[prod_of[i]])] if x > -9][:5]
    out["iys_floor_table"] = {str(g): {"correct_kept": float(np.mean([x >= g for x in pos])) if pos else None, "wrong_kept": float(np.mean([x >= g for x in neg])) if neg else None} for g in grid}
    out["iys_scores_typed"] = {"correct_top1_n": len(pos), "correct_p05_p25_p50": [pct(pos, 5), pct(pos, 25), pct(pos, 50)], "wrong_n": len(neg), "wrong_p50_p75_p95": [pct(neg, 50), pct(neg, 75), pct(neg, 95)]}
    return out


report = {"note": __doc__, "hardware": "Apple M4 (MPS)", "gallery_photos": len(items), "products": len(prods), "models": {}}
EM = {}
for m in MODELS:
    base = rss_mb()
    t = time.perf_counter()
    ai.embed_products([FULL[0]], m)                    # load + warm up
    load_s = time.perf_counter() - t
    mem = rss_mb() - base
    lat = []
    for im in FULL[:20]:
        t = time.perf_counter()
        ai.embed_products([im], m)
        lat.append((time.perf_counter() - t) * 1000)
    t = time.perf_counter()
    GF = ai.embed_products(FULL, m)
    thr = len(FULL) / (time.perf_counter() - t)
    GC = ai.embed_products(CROP, m)
    QC = ai.embed_products(QCAIRO, m) if QCAIRO else np.zeros((0, GF.shape[1]), np.float32)
    QA = ai.embed_products(QCROPS, m)
    EM[m] = dict(GF=GF, GC=GC, QC=QC, QA=QA)
    spec = ai.PRODUCT_MODELS[m]
    report["models"][m] = {"dim": int(GF.shape[1]), "license": spec["license"], "load_s": round(load_s, 1), "rss_added_mb": round(mem), "latency_ms_single_median": round(float(np.median(lat)), 1),
                           "throughput_img_s_batch": round(thr, 1), "bytes_per_vector": int(GF.shape[1] * 4),
                           "gallery_full": evaluate(m, "full", GF, GF, QC, QA), "gallery_garment_crop": evaluate(m, "crop", GC, GC, QC, QA)}
    print(m, json.dumps({k: v for k, v in report["models"][m].items() if not k.startswith("gallery")}), flush=True)
    for g in ("gallery_full", "gallery_garment_crop"):
        r = report["models"][m][g]
        print("  ", g, "iys", r["iys_self"], "typed", r["iys_self_typed"], "cairo", r.get("cairo_crop_to_product"), "type", r["crop_type_consistency"], flush=True)

# fusion: mean of cosine similarities of two models (concatenating unit vectors)
combos = [("openclip-b32", "dinov2-small"), ("marqo-fashionclip", "dinov2-small"), ("openclip-b32", "marqo-fashionclip"), ("marqo-fashionsiglip", "dinov2-small")]
for a, b in combos:
    if a in EM and b in EM:
        cat = lambda k: np.concatenate([EM[a][k], EM[b][k]], 1) / np.sqrt(2)
        report["models"][f"{a}+{b}"] = {"dim": int(EM[a]["GF"].shape[1] + EM[b]["GF"].shape[1]), "fusion": "concat of unit vectors / sqrt(2) = mean cosine",
                                        "gallery_full": evaluate("", "full", cat("GF"), cat("GF"), cat("QC"), cat("QA")),
                                        "gallery_garment_crop": evaluate("", "crop", cat("GC"), cat("GC"), cat("QC"), cat("QA"))}
        print(a, "+", b, report["models"][f"{a}+{b}"]["gallery_garment_crop"]["iys_self"], report["models"][f"{a}+{b}"]["gallery_garment_crop"].get("cairo_crop_to_product"), flush=True)
o = R / "reports/platform"
o.mkdir(parents=True, exist_ok=True)
(o / "similarity_models.json").write_text(json.dumps(report, indent=1, default=lambda x: round(float(x), 4)))
print("written")
