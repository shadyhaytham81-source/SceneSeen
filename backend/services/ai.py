"""One place that loads models. Lazily, once per process, behind a lock; SCENESEEN_AI=off disables all of them."""
from __future__ import annotations

import os
import threading
from functools import lru_cache

import numpy as np
from PIL import Image

from ..errors import ApiError
from ..settings import get_settings

lock = threading.RLock()                      # one inference at a time: one GPU, 16 GB of memory
FRAME_MODEL = "facebook/dinov2-small"
FRAME_VERSION = "dinov2-small/ed25f3a3/cls-v1"


def ensure_on() -> None:
    if get_settings().ai != "on":
        raise ApiError(503, "Image recognition is switched off on this server. You can choose the show and episode yourself.")


@lru_cache
def _cfg():
    from sceneseen.config import load_config
    return load_config()


# ---------------------------------------------------------------- product / crop embeddings: a small registry of installed models
# Every entry has a license that was checked on the model card (all permissive). `dim` must match the pgvector column (models.PRODUCT_DIM)
# to be stored in the database; any model can still be compared in the Similarity Lab, which embeds on the fly.
PRODUCT_MODELS: dict[str, dict] = {
    "openclip-b32": dict(kind="openclip", name="ViT-B-32", pretrained="laion2b_s34b_b79k", repo="laion/CLIP-ViT-B-32-laion2B-s34B-b79K", dim=512, license="MIT"),
    "marqo-fashionclip": dict(kind="openclip", name="hf-hub:Marqo/marqo-fashionCLIP", pretrained=None, repo="Marqo/marqo-fashionCLIP", dim=512, license="Apache-2.0"),
    "marqo-fashionsiglip": dict(kind="openclip", name="hf-hub:Marqo/marqo-fashionSigLIP", pretrained=None, repo="Marqo/marqo-fashionSigLIP", dim=768, license="Apache-2.0"),
    "dinov2-small": dict(kind="dinov2", repo=FRAME_MODEL, dim=384, license="Apache-2.0"),
}
# What product images, object crops and similar matches are stored with. Chosen on reports/platform/similarity_models.json
# (docs/EVALUATION_PLATFORM.md); SCENESEEN_PRODUCT_MODEL=openclip-b32 goes back to the previous model, then run the re-embed jobs.
ACTIVE_PRODUCT_MODEL = os.environ.get("SCENESEEN_PRODUCT_MODEL", "marqo-fashionclip")


def _need(model: str) -> dict:
    if model not in PRODUCT_MODELS:
        raise ApiError(422, f"Unknown model '{model}'. Choose one of: {', '.join(PRODUCT_MODELS)}.")
    return PRODUCT_MODELS[model]


def installed_product_models() -> list[str]:
    """Models whose weights are already on this machine (nothing is downloaded at request time)."""
    from huggingface_hub import try_to_load_from_cache
    out = []
    for k, m in PRODUCT_MODELS.items():
        names = ("model.safetensors", "pytorch_model.bin") if m["kind"] == "dinov2" else ("open_clip_model.safetensors", "open_clip_pytorch_model.bin")
        if any(isinstance(try_to_load_from_cache(m["repo"], n), str) for n in names):
            out.append(k)
    return out


@lru_cache
def product_encoder(model: str = ACTIVE_PRODUCT_MODEL):
    from sceneseen.commercial.matching import ClipEncoder
    m = _need(model)
    if model == "openclip-b32":
        c = _cfg().catalogue
        return ClipEncoder(c.model, c.pretrained, c.device)
    return ClipEncoder(m["name"], m["pretrained"], "auto")


def product_version(model: str | None = None) -> str:
    """Written next to every stored product / crop embedding. Changing the model or the crop padding makes older rows stale."""
    model = model or ACTIVE_PRODUCT_MODEL
    c = _cfg().catalogue
    if model == "openclip-b32":
        return f"openclip/{c.model}/{c.pretrained}/pad{c.crop_pad}"
    m = _need(model)
    return f"{m['kind']}/{m['repo']}/pad{c.crop_pad}"


def embed_products(images: list[Image.Image], model: str | None = None) -> np.ndarray:
    ensure_on()
    model = model or ACTIVE_PRODUCT_MODEL
    if _need(model)["kind"] == "dinov2":
        return embed_frames(images)
    with lock:
        return product_encoder(model).embed(images)


@lru_cache
def _frame_model():
    import torch
    from transformers import AutoImageProcessor, AutoModel
    from sceneseen.features import resolve_device
    dev = resolve_device("auto")          # SCENESEEN_DEVICE=cpu in the API process (scripts/preview.py)
    return AutoModel.from_pretrained(FRAME_MODEL).eval().to(dev), AutoImageProcessor.from_pretrained(FRAME_MODEL), dev


def embed_frames(images: list[Image.Image], batch: int = 16) -> np.ndarray:
    import torch
    ensure_on()
    out = []
    with lock, torch.no_grad():
        m, p, dev = _frame_model()
        for i in range(0, len(images), batch):
            x = p(images=[im.convert("RGB") for im in images[i:i + batch]], return_tensors="pt").to(dev)
            e = m(**x).last_hidden_state[:, 0].float().cpu().numpy()
            out.append(e / np.linalg.norm(e, axis=1, keepdims=True))
    return np.concatenate(out).astype(np.float32) if out else np.zeros((0, 384), np.float32)


def detect_objects(im: Image.Image, trace: dict | None = None):
    """Objects in any scene photo (Path B): clothing worn by people (proposals checked by the product model) plus the taxonomy's accessories,
    electronics, furniture ... Each dict has type_id, label, category, score, box, color and `vec`, the product-model vector of its crop
    (so the caller does not embed twice). Details: services/scene_objects.py."""
    from . import scene_objects
    return scene_objects.detect(im, trace=trace)


def detect_objects_legacy(im: Image.Image):
    """The detector as it was before 4 Dec (one OWLv2 pass, per-type thresholds, no person regions). Kept so the evaluation can measure
    before / after (scripts/eval_unknown_scene.py); not used by the API."""
    from sceneseen.commercial import taxonomy as T
    from sceneseen.commercial.attributes import dominant_color_share
    from sceneseen.commercial.dedup import frame_nms
    from sceneseen.commercial.detector import get_detector
    from sceneseen.commercial.models import Detection

    ensure_on()
    c = _cfg().commercial
    q = T.detector_queries()
    a = np.asarray(im)
    with lock:
        res = get_detector(c.detector, c.device, c.store_threshold, c.batch_size).detect([a], [p for p, _ in q])[0]
    dets = []
    for i, score, box in res:
        obj = T.OBJECTS[q[i][1]]
        if score >= max(c.min_confidence, obj.min_confidence or 0):
            dets.append(Detection(type_id=obj.id, prompt=q[i][0], score=score, box=box, shot_id=0, position=0.5, frame_hash=""))
    out = []
    for d in frame_nms(dets):
        obj = T.OBJECTS[d.type_id]
        color = None
        if obj.describe_color:
            name, share = dominant_color_share(a, d.box)
            color = name if share >= .55 else None
        out.append(dict(type_id=d.type_id, label=f"{color.capitalize()} {obj.label.lower()}" if color else obj.label,
                        category=obj.category, score=float(d.score), box=[round(float(v), 4) for v in d.box], color=color))
    return out


def crop(im: Image.Image, box: list[float]) -> Image.Image:
    from sceneseen.commercial.garment_crop import crop_fraction, pad_box
    return crop_fraction(im, pad_box(list(box), _cfg().catalogue.crop_pad))


def garment_crop(im: Image.Image, product_type: str | None) -> tuple[Image.Image, list | None]:
    """The part of a catalogue photo that shows the product being sold (existing garment-crop logic); full photo otherwise."""
    from sceneseen.commercial import garment_crop as G
    from sceneseen.commercial.detector import get_detector
    from sceneseen.commercial.product_taxonomy import load_taxonomy

    parts = G.crop_spec(load_taxonomy(), product_type)
    if not parts:
        return im, None
    cfg = _cfg()
    opts = G.crop_options(load_taxonomy(), product_type)
    prompts = sorted({p for g in parts for p in g} | set(opts["outer"]))
    with lock:
        dets = G.detect_per_prompt(get_detector(cfg.commercial.detector, cfg.commercial.device), [im], prompts)[0]
    sel = G.select_crop(dets, parts, cfg.catalogue.crop_min_score, **opts)
    if sel.method == "full":
        return im, None
    return G.crop_fraction(im, G.pad_box(sel.box, cfg.catalogue.crop_pad)), list(sel.box)
