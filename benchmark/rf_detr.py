"""Runs an RF-DETR checkpoint made with Roboflow's `rfdetr` package, using the copy of the model in `transformers`.

A .pth file can carry code that runs when it is opened. This one is read as plain weights only (weights_only=True), so
anything else in it is refused. Every weight must find its place in the model, or loading stops.
"""
from __future__ import annotations

import argparse
import re
from pathlib import Path

import numpy as np

UNUSED = {"_kp_active_mask"}                      # for body keypoints, which a garment model does not have


def config_from(weights: dict, args: dict):
    """The model's shape, from the training settings saved beside the weights and the weights themselves."""
    from transformers import RfDetrConfig
    from transformers.models.rf_detr.configuration_rf_detr import RfDetrDinov2Config

    def layers(pattern: str) -> int:
        return 1 + max(int(m.group(1)) for k in weights if (m := re.search(pattern, k)))
    size, patch = int(args["resolution"]), int(args["patch_size"])
    embeddings = next(k for k in weights if k.endswith("embeddings.position_embeddings"))
    side = round((weights[embeddings].shape[1] - 1) ** 0.5)
    hidden = weights[embeddings].shape[2]
    backbone = RfDetrDinov2Config(
        hidden_size=hidden, num_attention_heads=hidden // 64, num_hidden_layers=layers(r"encoder\.layer\.(\d+)\."),
        image_size=side * patch, patch_size=patch, num_windows=int(args["num_windows"]),
        out_features=[f"stage{i}" for i in args["out_feature_indexes"]])
    groups = int(args["group_detr"])
    config = RfDetrConfig(
        backbone_config=backbone, num_labels=weights["class_embed.weight"].shape[0],
        num_queries=weights["query_feat.weight"].shape[0] // groups, group_detr=groups,
        decoder_n_points=int(args["dec_n_points"]), decoder_self_attention_heads=int(args["sa_nheads"]),
        decoder_cross_attention_heads=int(args["ca_nheads"]),
        decoder_layers=layers(r"^transformer\.decoder\.layers\.(\d+)\."), d_model=weights["query_feat.weight"].shape[1])
    return config, size


class RfDetrDetector:
    def __init__(self, model, size: int, device: str):
        self.model, self.size, self.device = model.eval().to(device), size, device

    def detect(self, images: list, threshold: float) -> list[list[tuple[int, float, list[float]]]]:
        """Per image: (class id, score, [x1, y1, x2, y2] as fractions)."""
        import torch
        from torchvision.transforms.v2 import functional as F

        batch = torch.stack([F.normalize(F.resize(F.to_dtype(F.pil_to_tensor(im), torch.float32, scale=True),
                                                  [self.size, self.size]),
                                         [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) for im in images])
        with torch.no_grad():
            out = self.model(pixel_values=batch.to(self.device))
        scores, boxes = out.logits.sigmoid().float().cpu().numpy(), out.pred_boxes.float().cpu().numpy()
        found = []
        for s, b in zip(scores, boxes):
            corners = np.concatenate([b[:, :2] - b[:, 2:] / 2, b[:, :2] + b[:, 2:] / 2], 1).clip(0, 1)
            found.append([(int(c), float(s[q, c]), corners[q].tolist()) for q, c in zip(*np.where(s >= threshold))])
        return found


def load(file: Path) -> RfDetrDetector:
    import torch
    from transformers import RfDetrForInstanceSegmentation

    from sceneseen.commercial.detector import pick_device

    with torch.serialization.safe_globals([argparse.Namespace]):
        saved = torch.load(file, map_location="cpu", weights_only=True)
    weights = {k: v for k, v in saved["model"].items() if k not in UNUSED}
    config, size = config_from(weights, saved["model_config"])
    model, info = RfDetrForInstanceSegmentation.from_pretrained(
        None, config=config, state_dict=weights, output_loading_info=True)
    wrong = {k: sorted(map(str, v))[:5] for k, v in info.items() if v}
    if wrong:
        raise RuntimeError(f"{file.name} does not fit the RF-DETR model: {wrong}")
    return RfDetrDetector(model, size, pick_device())
