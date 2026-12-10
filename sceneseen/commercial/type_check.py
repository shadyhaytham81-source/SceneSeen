"""A second opinion on what a detected garment is: CLIP compares the crop with a description of each product type.

The detector (OWLv2) often names the right place but the wrong garment: a denim shirt becomes a "sweater", a top a
"blouse". CLIP was trained on photos with captions, so "a photo of a denim shirt" lands near denim shirts. Its
probabilities are added to the type bonus (ProductTaxonomy.type_bonus), so a clear CLIP opinion can outrank the
detector's label while an unsure one changes little.
"""
from __future__ import annotations

import numpy as np

# How CLIP is told about each type; a type not listed is described by its name ("bucket_hat" -> "bucket hat").
DESCRIPTIONS = {
    "tshirt": ["t-shirt"], "long_sleeve_tee": ["long-sleeve t-shirt"], "tank_top": ["tank top", "camisole"],
    "knit_top": ["knit top", "turtleneck top"], "top": ["women's top", "crop top", "corset top"],
    "shirt": ["button-up shirt", "blouse", "denim shirt"], "polo": ["polo shirt"], "jersey": ["sports jersey"],
    "overshirt": ["overshirt", "shirt jacket"], "blazer": ["blazer", "suit jacket"], "coat": ["long coat", "trench coat"],
    "jacket": ["jacket", "denim jacket", "leather jacket", "bomber jacket"], "hoodie": ["hoodie"],
    "sweatshirt": ["sweatshirt", "crewneck sweatshirt"], "cardigan": ["cardigan"], "sweater": ["knit sweater", "jumper"],
    "vest": ["vest", "sweater vest"], "set": ["matching two-piece outfit"], "dress": ["dress"], "skirt": ["skirt"],
    "jeans": ["jeans"], "trousers": ["trousers", "pants"], "sweatpants": ["sweatpants", "joggers"],
    "leggings": ["leggings"], "lounge_pants": ["loose lounge pants"], "shorts": ["shorts"],
    "denim_shorts": ["denim shorts"], "sweat_shorts": ["sweat shorts"], "swim_shorts": ["swim shorts"],
    "onesie": ["jumpsuit", "romper"], "pajama_set": ["pyjamas"], "pajama_shorts": ["pyjama shorts"],
    "swimwear": ["swimsuit", "bikini"],
}
TEMPLATES = ("a photo of a person wearing a {}", "a photo of a {}")
SHARPNESS = 100.0                 # CLIP's own logit scale: turns cosine similarities into probabilities


class TypeCheck:
    def __init__(self, encoder):
        """encoder: matching.ClipEncoder, the same model that embeds the crops."""
        self.encoder = encoder
        self._text: dict[str, np.ndarray] = {}

    def _type_vectors(self, types: list[str]) -> dict[str, np.ndarray]:
        todo = [t for t in types if t not in self._text]
        if todo:
            prompts = [(t, tpl.format(d)) for t in todo for d in DESCRIPTIONS.get(t, [t.replace("_", " ")]) for tpl in TEMPLATES]
            emb = self.encoder.embed_text([p for _, p in prompts])
            for t in todo:
                self._text[t] = emb[[i for i, (u, _) in enumerate(prompts) if u == t]]
        return {t: self._text[t] for t in types}

    def probabilities(self, crop_vector: np.ndarray, types: list[str]) -> dict[str, float]:
        """P(type | crop) over `types`, from the crop's plain CLIP embedding (before any trained weights)."""
        if not types:
            return {}
        vecs = self._type_vectors(types)
        sims = np.array([float(np.max(vecs[t] @ crop_vector)) for t in types]) * SHARPNESS
        p = np.exp(sims - sims.max())
        return dict(zip(types, (p / p.sum()).tolist()))


def combined_bonus(detector_bonus: dict[str, float], clip_probs: dict[str, float], weight: float) -> dict[str, float]:
    """The detector's type bonus plus `weight` × CLIP's probability of each type."""
    return {t: b + weight * clip_probs.get(t, 0.0) for t, b in detector_bonus.items()}
