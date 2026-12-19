# 03 Model research

Licences below were read on 2026-11-30 from Hugging Face cards or the GitHub licence field, unless marked *unverified*. A card licence is the publisher's statement; it does not clear training-data rights. Full list: [MODEL_REGISTRY.md](MODEL_REGISTRY.md).

| Module | Shortlist | Status |
|---|---|---|
| 1 Shots | TransNetV2 (MIT code), PySceneDetect (BSD-3), AutoShot (MIT) | first two benchmarked |
| 2 Scenes | OpenCLIP, SigLIP2, DINOv2 + our TextTiling | benchmarked; research scene models (BaSSL, TranS4mer, MovieNet) *unverified, not run* |
| 3 Keyframes | existing logistic model | reproduced |
| 4 Detection | OWLv2, D-FINE, Grounding DINO, YOLOS-Fashionpedia; RF-DETR to fine-tune later | 5 scored, 2 integrations failed, 2 not run |
| 5 Tracking | IoU+Hungarian; ByteTrack (MIT); roboflow/trackers (Apache-2.0) | proxy only |
| 6 Segmentation | SAM 2.1 (Apache-2.0); SAM 3 (custom, gated) | not run: no requirement needs masks |
| 7 Cross-shot identity | Marqo ecommerce-B, DINOv2, OpenCLIP | benchmarked |
| 8 Screen recognition | DINOv2-s, then LightGlue + DISK/ALIKED | first stage benchmarked on simulation |
| 9 Similar retrieval | current OpenCLIP garment crop; Marqo fashionSigLIP | not re-run |
| 10 Relevance | rules | not evaluated: no labels |
| 11 Characters | manual naming per shot/scene | **no face recognition**: biometrics bring PDPL duties and add little |
| 12 Locations | manual, with CLIP venue hint | not evaluated |
| 13 Recommendations | popularity and same-attribute rules | no interaction data; the H&M experiment was not run, its data rules were not readable, so no commercial use |
| 14 Brand | manual entry, evidence required; OCR later | not evaluated |
| 15 VLM | Qwen3-VL small (Apache-2.0), Haiku/Gemini batch | not evaluated (disk, no paid calls) |

**Licence traps:** Ultralytics (AGPL-3.0); SAM 3 and DINOv3 (custom Meta licences); RF-DETR XL/2XL (PML); SuperPoint weights; **Objects365 images are "academic purpose only" (research agent's reading), so D-FINE-Objects365 needs legal advice. The same family of data reaches OWLv2 indirectly (its paper lists O365+VG for the annotator model) and may reach Grounding DINO (not checked): the question is one of degree, not a clean line**; FashionCLIP and H&M data.

**Not verified:** models released after about mid-2026, AutoShot weights, MM-Grounding-DINO code licence, PDQ.
