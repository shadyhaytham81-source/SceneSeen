# 05 Model selection

**Gates first:** a candidate needs an acceptable licence, must obey the six rules, and must have been run. Then ordinal scores 1-5 (5 best; my judgment from the measurements in 04) times weights. Accuracy, licensing and recall carry 50% because a wrong or unlicensed claim is the worst outcome.

| Module | Option | accuracy (20) | recall (15) | reliability (12) | speed (8) | memory (5) | complexity (8) | licensing (15) | cost (7) | scalability (5) | maintainability (5) | Weighted /5 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 Shots | TransNetV2 | 5 | 5 | 4 | 3 | 4 | 5 | 4 | 5 | 4 | 4 | 4.42 |
| 1 Shots | PySceneDetect | 3 | 3 | 4 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 4.18 |
| 2 Scenes | OpenCLIP 3f | 3 | 3 | 3 | 4 | 4 | 4 | 5 | 5 | 4 | 4 | 3.75 |
| 2 Scenes | SigLIP2 1f | 2 | 2 | 2 | 3 | 2 | 4 | 5 | 5 | 4 | 4 | 3.10 |
| 2 Scenes | DINOv2-s 1f | 2 | 2 | 2 | 5 | 5 | 4 | 5 | 5 | 4 | 4 | 3.41 |
| 3 Keyframes/duplicates | Logistic (current) | 4 | 4 | 4 | 5 | 5 | 4 | 5 | 5 | 5 | 4 | 4.40 |
| 4 Detection | OWLv2 | 4 | 3 | 4 | 3 | 3 | 4 | 5 | 5 | 3 | 4 | 3.89 |
| 4 Detection | D-FINE-L | 2 | 2 | 4 | 5 | 4 | 4 | 2 | 5 | 5 | 3 | 3.15 |
| 4 Detection | OWLv2+D-FINE-L | 4 | 3 | 3 | 3 | 2 | 3 | 2 | 5 | 3 | 3 | 3.14 |
| 4 Detection | Grounding DINO t | 3 | 3 | 4 | 1 | 1 | 3 | 5 | 5 | 2 | 4 | 3.30 |
| 7 Cross-shot identity | Marqo-B + human confirm | 3 | 3 | 4 | 4 | 4 | 4 | 4 | 5 | 4 | 4 | 3.72 |
| 7 Cross-shot identity | DINOv2-s + human confirm | 3 | 2 | 4 | 5 | 5 | 4 | 5 | 5 | 4 | 4 | 3.85 |
| 7 Cross-shot identity | one-per-type-per-scene | 2 | 4 | 2 | 5 | 5 | 5 | 5 | 5 | 5 | 5 | 3.89 |
| 8 Screen recognition | DINOv2-s | 2 | 3 | 2 | 4 | 5 | 4 | 5 | 5 | 4 | 4 | 3.48 |
| 8 Screen recognition | OpenCLIP | 1 | 2 | 2 | 5 | 3 | 4 | 5 | 5 | 4 | 4 | 3.11 |
| 8 Screen recognition | SigLIP2 | 2 | 2 | 2 | 3 | 2 | 4 | 5 | 5 | 3 | 4 | 3.05 |

**Where the matrix and the decision differ (not hidden):**
- *Cross-shot identity:* the total favours "one per type per scene" (cheap, simple). **It is eliminated by Rule 4**, which forbids grouping all objects of one type. DINOv2-s beats Marqo on total (smaller, cleaner) but Marqo is chosen on measured accuracy (merge F1 0.832 vs 0.760) and is already installed. The gap is within overlapping CIs; revisit on human pairs.
- *Detection:* H1 scores lower mainly on the licence question and two models in memory. The licence scores are harsher on D-FINE than on OWLv2/Grounding DINO, whose training data also has indirect or unchecked Objects365 links; at equal licence scores H1 would reach 3.59, still below OWLv2, so the choice does not change. D-FINE-S, YOLOS, and the lower-ranked embeddings are left out of the matrix; their measurements are in 04.

Modules 5, 6, 9-15 have no matrix: nothing comparable was benchmarked, so scores would be invented.

| Configuration | Choice |
|---|---|
| Best free | TransNetV2, OpenCLIP 3-frame grouping, logistic duplicates, OWLv2 at current thresholds, Marqo suggestions; no tracking in the pilot |
| Balanced | the same; add fine-tuned RF-DETR (Apache sizes) once 1-2k human boxes exist |
| Affordable premium | none recommended: no paid model has a measured gain |
| Current hardware | M4, one worker, about 7-13 min model time per 40-min episode without tracking (computed, see 09) |
| Future commercial | same models on one rented GPU above about 500 episodes a month |

## Rejected and why
Grounding DINO (lower AP, 3x slower), YOLOS-Fashionpedia (poor as run), D-FINE alone (no garments), DINOv2-b (no better than small), SigLIP2 (2.5x size; scene result inconclusive), PySceneDetect as primary (1-3 of 40 dissolves for the adaptive, content and hash detectors; 21 of 40 for histogram, with more misses on cuts), Ultralytics (AGPL), SAM 3 (custom, gated), face recognition (privacy), Rekognition (generic).
