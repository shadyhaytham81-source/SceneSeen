"""Objects in an arbitrary scene photo (Path B: content SceneSeen has never seen).

One OWLv2 pass (the detector the platform already loads) answers the whole taxonomy plus extra clothing prompts and "person".
Clothing is then found in three ways and merged:

  1. clothing boxes OWLv2 itself is sure about (as before),
  2. weaker clothing boxes (score >= PROPOSE) and per-person upper / lower body regions: PROPOSALS,
  3. every proposal is looked at by the product embedding model (FashionCLIP) that is needed for "Similar" anyway: its crop vector is
     compared with text prompts (zero-shot) so that "not clothing" (face, skin, hair, background) is rejected and the garment type
     is named. No extra model, one batched image pass.

Non-clothing objects (accessories, electronics, furniture ...) keep the original per-type thresholds.
Each detection keeps its own identity and box (two jackets stay two). The crop embedding is returned so the caller does not embed twice.

Measured: docs/EVALUATION_PLATFORM.md ("Unknown scene"), scripts/eval_unknown_scene.py."""
from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache

import numpy as np
from PIL import Image

from . import ai

# ---------------------------------------------------------------- scene garment classes: id -> (label, zero-shot prompts)
GARMENTS: dict[str, tuple[str, tuple[str, ...]]] = {
    "tshirt": ("T-shirt", ("a photo of a t-shirt", "a photo of a crew neck t-shirt worn by a person")),
    "shirt": ("Shirt", ("a photo of a button-up collared shirt", "a photo of a dress shirt worn by a person")),
    "polo": ("Polo shirt", ("a photo of a polo shirt",)),
    "hoodie": ("Hoodie", ("a photo of a hoodie with a hood",)),
    "sweater": ("Sweater", ("a photo of a knitted sweater", "a photo of a sweatshirt")),
    "jacket": ("Jacket", ("a photo of a casual jacket", "a photo of a bomber jacket", "a photo of a leather jacket")),
    "suit": ("Suit", ("a photo of a suit jacket", "a photo of a blazer")),
    "coat": ("Coat", ("a photo of a long coat", "a photo of an overcoat")),
    "dress": ("Dress", ("a photo of a dress",)),
    "skirt": ("Skirt", ("a photo of a skirt",)),
    "trousers": ("Trousers", ("a photo of a pair of trousers", "a photo of a pair of jeans")),
    "shorts": ("Shorts", ("a photo of a pair of shorts",)),
    "sneakers": ("Sneakers", ("a photo of sneakers",)),
    "shoes": ("Shoes", ("a photo of leather shoes", "a photo of boots")),
}
# classes that mean "this crop is not a product": a face, bare skin, hair, a background
NEGATIVES = ("a photo of a person's face", "a close-up photo of bare skin, a neck or a hand", "a photo of a person's hair",
             "a photo of a blurry background", "a photo of a wall, a window or a piece of furniture", "a photo of a crowd of people",
             "a photo of a dark empty frame")
UPPER = ("tshirt", "shirt", "polo", "hoodie", "sweater", "jacket", "suit", "coat", "dress")
LOWER = ("trousers", "shorts", "skirt", "dress", "coat")
FOOT = ("sneakers", "shoes")

# OWLv2 prompt -> garment class (the garment prompts are the proposers; the CLASSIFIER names the type)
OWL_GARMENT_PROMPTS: dict[str, str] = {
    "shirt": "shirt", "t-shirt": "tshirt", "jacket": "jacket", "suit jacket": "suit", "dress": "dress", "trousers": "trousers",
    "sneakers": "sneakers", "shoes": "shoes", "hoodie": "hoodie", "blazer": "suit", "coat": "coat", "jeans": "trousers", "polo shirt": "polo",
    "sweater": "sweater", "dress shirt": "shirt", "skirt": "skirt", "shorts": "shorts", "boots": "shoes", "leather jacket": "jacket",
}
EXTRA_PROMPTS = ("person", "hoodie", "blazer", "coat", "jeans", "polo shirt", "sweater", "dress shirt", "skirt", "shorts", "boots", "leather jacket")

PROPOSE = 0.15            # OWLv2 score from which a clothing box is only a proposal (the classifier decides)
TRUST = 0.40              # at or above this OWLv2 alone is enough (the previous tier for clothing) if the classifier does not object
PERSON_MIN = 0.15
PERSON_MIN_AREA = 0.02
CLOTHING_MARGIN = -1.0    # "is this clothing": best garment prompt minus best negative prompt, in logit units (measured: AUC 0.95)
TRUST_MARGIN = -3.0       # a box OWLv2 is sure about (>= TRUST) is only dropped when the crop is clearly a face / skin / background
BODY_MARGIN = 0.0         # body regions are guesses: the classifier must prefer a garment outright
MAX_PROPOSALS = 18
MAX_OBJECTS = 10


def iou(a, b) -> float:
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    i = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u > 0 else 0.0


def inter_over_min(a, b) -> float:
    x1, y1, x2, y2 = max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3])
    i = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    m = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return i / m if m > 0 else 0.0


@dataclass
class Proposal:
    box: list[float]
    source: str                      # owl | person-upper | person-lower
    score: float                     # OWLv2 score (person score for body regions)
    prompt: str = ""
    owl_class: str | None = None
    probs: dict[str, float] = field(default_factory=dict)
    margin: float = -9.0
    vec: np.ndarray | None = None


def body_regions(person_box: list[float]) -> list[tuple[str, list[float]]]:
    """Upper-body (below the head, down to the hips) and lower-body (hips to feet) boxes of one person box."""
    x1, y1, x2, y2 = person_box
    h = y2 - y1
    return [("person-upper", [x1, y1 + .14 * h, x2, y1 + .58 * h]), ("person-lower", [x1, y1 + .50 * h, x2, y2])]


def person_proposals(dets: list[tuple[str, float, list[float]]], size: tuple[int, int]) -> list[Proposal]:
    persons = []
    for p, s, b in sorted(dets, key=lambda d: -d[1]):
        if p != "person" or s < PERSON_MIN:
            continue
        w, h = b[2] - b[0], b[3] - b[1]
        if w * h < PERSON_MIN_AREA or h < 0.12:
            continue
        if any(iou(b, k[2]) > .55 for k in persons):
            continue
        persons.append((p, s, b))
    out = []
    for _, s, b in persons:
        for src, rb in body_regions(b):
            out.append(Proposal(rb, src, s * .8, "person"))
    return out


def owl_proposals(dets: list[tuple[str, float, list[float]]]) -> list[Proposal]:
    out = []
    for p, s, b in dets:
        cls = OWL_GARMENT_PROMPTS.get(p)
        w, h = b[2] - b[0], b[3] - b[1]
        if cls is None or s < PROPOSE or w * h < 0.004 or w * h > 0.9:
            continue
        out.append(Proposal(b, "owl", s, p, cls))
    return out


def merge_proposals(props: list[Proposal]) -> list[Proposal]:
    """Highest score first (OWLv2 boxes before body regions: they are tighter); a box that overlaps a kept one (IoU > .5) is the same garment."""
    kept: list[Proposal] = []
    for p in sorted(props, key=lambda x: -(x.score + (1.0 if x.source == "owl" else 0.0))):
        if not any(iou(p.box, k.box) > .5 for k in kept):
            kept.append(p)
    return kept[:MAX_PROPOSALS]


def drop_covered_regions(props: list[Proposal]) -> list[Proposal]:
    """A body region is redundant if an OWLv2 clothing box already covers a good part of it (the box is the tighter proposal)."""
    owl = [p for p in props if p.source == "owl"]
    out = []
    for p in props:
        if p.source != "owl":
            area = (p.box[2] - p.box[0]) * (p.box[3] - p.box[1])
            if any(inter_over_min(p.box, o.box) > .7 and (o.box[2] - o.box[0]) * (o.box[3] - o.box[1]) > .3 * area for o in owl):
                continue
        out.append(p)
    return out


# ---------------------------------------------------------------- zero-shot classification with the product embedding model
@lru_cache
def _bank():
    """(class ids, text matrix, logit scale): one row per prompt, the negatives last."""
    import open_clip
    import torch

    enc = ai.product_encoder()
    enc.load()
    texts, ids = [], []
    for cid, (_, ps) in GARMENTS.items():
        for p in ps:
            texts.append(p)
            ids.append(cid)
    for p in NEGATIVES:
        texts.append(p)
        ids.append("_neg")
    tok = open_clip.get_tokenizer(enc.model_name)
    with torch.no_grad():
        e = enc._model.encode_text(tok(texts).to(enc.device)).float()
        e = (e / e.norm(dim=-1, keepdim=True)).cpu().numpy()
    return np.array(ids), e.astype(np.float32), float(enc._model.logit_scale.exp())


def classify(vecs: np.ndarray) -> tuple[list[dict[str, float]], list[float]]:
    """Per crop: (zero-shot probability per garment class, clothing margin).
    margin = (best garment prompt - best negative prompt) x logit scale; > 0 means the crop looks more like a garment than like a face,
    skin, hair or a background. It separated clothing from non-clothing crops with AUC 0.95 (docs/EVALUATION_PLATFORM.md)."""
    ids, text, scale = _bank()
    classes = list(GARMENTS)
    sims = vecs @ text.T                                           # (n, prompts)
    g = np.stack([sims[:, ids == c].max(1) for c in classes], 1) * scale
    neg = sims[:, ids == "_neg"].max(1) * scale
    e = np.exp(g - g.max(1, keepdims=True))
    pr = e / e.sum(1, keepdims=True)
    return [dict(zip(classes, map(float, r))) for r in pr], [float(m) for m in g.max(1) - neg]


def decide(p: Proposal) -> tuple[str, float] | None:
    """(garment class, confidence 0-1) or None when the proposal is not accepted as clothing.
    OWLv2's own prompt names the type of its boxes (it was right on 88 % of garment crops vs 65 % for zero-shot FashionCLIP, group level);
    body regions have no prompt, so the classifier names those (restricted to what can be worn there)."""
    conf_clothing = 1 / (1 + np.exp(-p.margin))
    if p.source == "owl":
        if p.score >= TRUST:
            return (p.owl_class, max(p.score, float(conf_clothing))) if p.margin > TRUST_MARGIN else None
        return (p.owl_class, max(p.score, float(conf_clothing) * .7)) if p.margin > CLOTHING_MARGIN else None
    allowed = UPPER if p.source == "person-upper" else tuple(c for c in LOWER + FOOT if c not in ("dress", "coat"))
    cand = {c: v for c, v in p.probs.items() if c in allowed}
    if not cand or p.margin <= BODY_MARGIN:
        return None
    best = max(cand, key=cand.get)
    return best, float(conf_clothing) * .8


GROUP = {"tshirt": "top", "shirt": "top", "polo": "top", "hoodie": "top", "sweater": "top", "jacket": "outer", "suit": "outer", "coat": "outer",
         "dress": "dress", "skirt": "bottom", "trousers": "bottom", "shorts": "bottom", "sneakers": "foot", "shoes": "foot"}


def final_nms(items: list[dict], same: float = .5, cross: float = .75) -> list[dict]:
    """One garment is reported once. Same kind of garment (a top, an outer layer, a bottom ...): IoU > .5, or one box mostly inside the other
    and overlapping at least a third. Different kinds on virtually the same box (IoU > .75): the better one stays. A jacket over a shirt, or two
    jackets on two people, overlap less than that, so layers and separate garments stay separate."""
    kept: list[dict] = []
    for d in sorted(items, key=lambda x: -x["score"]):
        gd = GROUP.get(d["type_id"], d["type_id"])
        dup = False
        for k in kept:
            o = iou(d["box"], k["box"])
            if o > cross or (GROUP.get(k["type_id"], k["type_id"]) == gd and (o > same or (o > .33 and inter_over_min(d["box"], k["box"]) > .7))):
                dup = True
                break
        if not dup:
            kept.append(d)
    return kept


# ---------------------------------------------------------------- the whole scene
GARMENT_TYPES = {"shirt", "tshirt", "jacket", "suit", "dress", "trousers", "sneakers", "shoes"}   # taxonomy types the clothing path owns


def _prompts() -> list[str]:
    from sceneseen.commercial import taxonomy as T
    return list(dict.fromkeys([p for p, _ in T.detector_queries()] + list(EXTRA_PROMPTS)))


def owl(im: Image.Image) -> list[tuple[str, float, list[float]]]:
    """One OWLv2 pass on the photo: [(prompt, score, box)]; every taxonomy prompt, the clothing extras and "person"."""
    from sceneseen.commercial.detector import get_detector

    c = ai._cfg().commercial
    prompts = _prompts()
    with ai.lock:
        res = get_detector(c.detector, c.device, c.store_threshold, c.batch_size).detect([np.asarray(im)], prompts)[0]
    return [(prompts[i], float(s), [float(v) for v in b]) for i, s, b in res]


def detect(im: Image.Image, raw: list | None = None, trace: dict | None = None) -> list[dict]:
    """Objects in any scene photo: [{type_id, label, category, score, box, color, source, vec}] best first, `vec` = product-model crop vector.
    `trace` (Labs / evaluation) receives every proposal with its margin and the decision."""
    from sceneseen.commercial import taxonomy as T
    from sceneseen.commercial.attributes import dominant_color_share
    from sceneseen.commercial.dedup import frame_nms
    from sceneseen.commercial.models import Detection

    ai.ensure_on()
    c = ai._cfg().commercial
    a = np.asarray(im)
    raw = owl(im) if raw is None else raw
    # (1) non-clothing objects: the original per-type thresholds
    legacy = []
    for p, s, b in raw:
        for q, tid in ((q, t) for q, t in T.detector_queries() if q == p):
            o = T.OBJECTS[tid]
            if tid not in GARMENT_TYPES and s >= max(c.min_confidence, o.min_confidence or 0):
                legacy.append(Detection(type_id=tid, prompt=p, score=s, box=b, shot_id=0, position=0.5, frame_hash=""))
    legacy = frame_nms(legacy)
    # (2) clothing: proposals, looked at by the product model
    props = merge_proposals(drop_covered_regions(owl_proposals(raw) + person_proposals(raw, im.size)))
    crops = [ai.crop(im, p.box) for p in props] + [ai.crop(im, d.box) for d in legacy]
    vecs = ai.embed_products(crops) if crops else np.zeros((0, 512), np.float32)
    if props:
        probs, margins = classify(vecs[:len(props)])
        for p, v, pr, m in zip(props, vecs, probs, margins):
            p.vec, p.probs, p.margin = v, pr, m
    items = []
    for p in props:
        d = decide(p)
        if d:
            tid, conf = d
            items.append(dict(type_id=tid, label=GARMENTS[tid][0], category="fashion", score=float(conf), box=[round(float(v), 4) for v in p.box],
                              color=None, source=p.source, vec=p.vec))
    items = final_nms(items)
    for d, v in zip(legacy, vecs[len(props):]):
        items.append(dict(type_id=d.type_id, label=T.OBJECTS[d.type_id].label, category=T.OBJECTS[d.type_id].category, score=float(d.score),
                          box=[round(float(x), 4) for x in d.box], color=None, source="owl", vec=v))
    items = sorted(items, key=lambda x: -x["score"])[:MAX_OBJECTS]
    for it in items:
        if it["category"] == "fashion" or (it["type_id"] in T.OBJECTS and T.OBJECTS[it["type_id"]].describe_color):
            name, share = dominant_color_share(a, it["box"])
            if share >= .55:
                it["color"], it["label"] = name, f"{name.capitalize()} {it['label'].lower()}"
    if trace is not None:
        trace["proposals"] = [dict(box=[round(float(v), 4) for v in p.box], source=p.source, owl_score=round(p.score, 3), prompt=p.prompt, owl_class=p.owl_class,
                                   margin=round(p.margin, 2), accepted=decide(p) is not None, type_id=(decide(p) or (None,))[0]) for p in props]
    return items


# ---------------------------------------------------------------- a region the viewer drew (POST /scans/{id}/region)
def region(im: Image.Image, label: str | None = None) -> dict:
    """What is in a crop the viewer chose? {type_id|None, label, category|None, color, vec, searchable}.
    The viewer's own words win when they name a catalogue kind of thing ("jacket"); otherwise the crop is classified as clothing, otherwise
    OWLv2 looks for the taxonomy's other objects inside it. Nothing recognisable: type_id None (the caller answers honestly, no filler)."""
    from sceneseen.commercial import taxonomy as T
    from sceneseen.commercial.attributes import dominant_color_share
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    ai.ensure_on()
    im = im.convert("RGB")
    vec = ai.embed_products([im])[0]
    tax, text = load_taxonomy(), (label or "").strip()[:80]
    type_id, named = None, False
    if text:
        q = tax.detection_query(text, None, None)
        if q.strict_types:                                        # "jacket", "tank top": the catalogue kinds are known from the words
            type_id, named = q.detection_type if q.detection_type in tax.detections else None, True
    if not named and type_id is None:
        pr, margin = classify(vec[None])
        if margin[0] > CLOTHING_MARGIN:
            type_id = max(pr[0], key=pr[0].get)
    if not named and type_id is None:
        found = [d for d in detect(im, owl(im)) if d["category"] != "fashion"]
        if found:
            best = max(found, key=lambda d: d["score"] * (d["box"][2] - d["box"][0]) * (d["box"][3] - d["box"][1]))
            type_id = best["type_id"]
    if type_id is None:
        return dict(type_id=None, label=text or "Selected item", category="fashion" if named else None, color=None, vec=vec, searchable=named)
    nice = GARMENTS[type_id][0] if type_id in GARMENTS else T.OBJECTS[type_id].label if type_id in T.OBJECTS else type_id
    category = "fashion" if type_id in GARMENTS else T.OBJECTS[type_id].category if type_id in T.OBJECTS else None
    color = None
    if category == "fashion" or (type_id in T.OBJECTS and T.OBJECTS[type_id].describe_color):
        name, share = dominant_color_share(np.asarray(im), [0.1, 0.1, 0.9, 0.9])
        color = name if share >= .55 else None
    shown = text or (f"{color.capitalize()} {nice.lower()}" if color else nice)
    return dict(type_id=type_id, label=shown, category=category, color=color, vec=vec, searchable=True)
