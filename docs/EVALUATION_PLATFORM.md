# Platform evaluation

Earlier results (scene segmentation, detection, duplicates, product retrieval) stay in `docs/EVALUATION.md`, `docs/MATCHING.md`, `docs/phase0/`. New here:

## Scene recognition (simulated photos)
`python scripts/recognition_eval.py` -> `reports/platform/recognition_sim.json`. Apple M4. Index: 724 frames of 8 videos. Queries: 150 frames at **another instant** of indexed shots; unknown: 150 frames of 3 videos that are not indexed. Simulated screen photos (perspective, moire, glare, blur, noise, JPEG).

| Condition | right scene first (in the first 5) | recognised and right | recognised but wrong | offered as a choice | unknown rejected | unknown wrongly recognised |
|---|---|---|---|---|---|---|
| Clean screenshot | 96.0% (99.3%) | 82.0% | 0.0% | 8.7% | 99.3% | 0.0% |
| Normal photo | 94.7% (98.0%) | 82.7% | 0.0% | 8.7% | 85.3% | 2.0% |
| Hard photo | 94.0% (98.0%) | 78.7% | 0.0% | 10.7% | 91.3% | 0.0% |

Right scene first, by method, on the same queries: 

| Condition | perceptual hash | OpenCLIP B/32 | DINOv2-small | DINOv2-small + ORB/RANSAC (used) |
|---|---|---|---|---|
| Clean | 66.0% | 94.7% | **96.7%** | 96.0% |
| Normal photo | 37.3% | 90.7% | **95.3%** | 94.7% |
| Hard photo | 28.0% | 80.7% | 92.0% | **94.0%** |

The geometric step does not improve the first place on easy photos; it is there because it can say *unknown*, which a nearest neighbour cannot.

Median about 190 ms, p95 about 300 ms for recognition alone (object detection adds about 0.7 s on this Mac).
**Limits.** Simulated, not real phones. The thresholds (30 matched points, 2x margin, 18 for a suggestion) were chosen on these same runs, so they are development numbers. The 8 indexed and 3 unknown videos share some series and channel logos, which makes rejection harder than normal. Several thresholds were compared; a "matched points must be spread out" rule was tried and removed because it changed nothing measurable.
**Next:** 200 real photos (3 phones, 3 screens, day/night, a quarter unknown) as a held-out set.

## Recognition index density (measured 3 Dec 2026)
`python scripts/eval_recognition_density.py` -> `reports/platform/recognition_density.json`. The two demo episodes (260 s, 67 shots, 12 scenes; scene boundaries from the platform database). **240 queries at random instants** (never an indexed instant), simulated photo levels 0 clean / 1 normal / 2 hard. **220 unknown frames** from 22 other videos (`data/videos`, `data/uploads`; a re-encoded copy of a demo episode found there was excluded: it is the same content). Production code for sampling, dedup, verification and decision; only the vector search is an in-memory matrix. Models run on `HF_HOME=~/.cache/sceneseen-hf` (the usual cache is a link to an unmounted disk).

| Index | frames | JPEG MB | recognised and right (L0 / L1 / L2) | wrong scene | median time error (L0 / L1 / L2) | unknown wrongly accepted |
|---|---|---|---|---|---|---|
| one frame per shot (old) | 67 | 2.8 | 85.8 / 79.2 / 72.1 % | 0 | 0.88 / 0.88 / 0.77 s | 0 / 220 |
| every 4 s + edges | 227 | 9.3 | 94.6 / 90.8 / 83.8 % | 0 | 0.38 / 0.44 / 0.58 s | 0 / 220 |
| every 2 s | 289 | 11.8 | 95.4 / 88.3 / 83.3 % | 0 | 0.26 / 0.40 / 0.47 s | 0 / 220 |
| **every 1 s + edges + middle, near-duplicates dropped (used)** | 367 | 15.0 | **96.3 / 91.2 / 84.2 %** | 0 | **0.17 / 0.30 / 0.35 s** | 0 / 220 |
| every 0.5 s | 516 | 21.2 | 95.8 / 91.7 / 86.3 % | 0 | 0.14 / 0.25 / 0.34 s | 0 / 220 |

- Most of the gain (about +10 points) comes from the first step away from one frame per shot; beyond 4 s the differences in "recognised" are inside the noise (240 queries: about +-2 points). 1 s was chosen because the timestamp error becomes small (median 0.2-0.35 s) at 15 MB per 4 minutes (about 215 MB and about 5 minutes of indexing per hour of video; ORB keypoints add about 40 KB per frame on disk).
- Dropping frames whose 64-bit perceptual hashes differ by at most 3 bits removes about 22 % of frames at no measurable loss; 6 bits removes about 35 % and also lost nothing (not used: slightly worse timestamps).
- The middle frame of each shot is always kept: object boxes are drawn on it, and the published scene images use it.
- Per query verification (ORB/RANSAC on up to 10 frames, max 3 per scene so a dense scene cannot crowd out its rival) 8-30 ms median; embedding 30 ms; cached keypoints.
- **Reject rule.** The strongest unknown frame had 15 matched points against a threshold of 30; 0 of 220 unknown frames were recognised, and 0 known photos were recognised as the wrong scene (95 % upper bound on the false-accept rate with 0/220: about 1.4 %). Lowering the threshold to 25 would add 0-3 points recognised, to 20 about 2-5, with the same 0 false accepts on this data. **Not changed:** thresholds stay at 30 / 2x margin / 18 until real phone photos exist, because simulated screens have fewer spurious matches than a living room.
- Limits: the two demo episodes have 12 scenes, so confusable scenes are few; simulated photos only; the unknown videos include cartoons, films and Arabic series but no sibling episodes of the same show (the case that will matter most in production).

## Unknown content (not indexed)
`python scripts/eval_unknown_path.py` -> `reports/platform/unknown_path.json` builds the public scan response with real models and the real database for non-indexed frames and checks: outcome unknown, no candidates, no episode, no scene, detected items with products labelled Similar. See the report for the latest run (it needs a migrated database).

## Similar products: model choice (proxy benchmark, no human labels)
`python scripts/eval_similarity_models.py` -> `reports/platform/similarity_models.json`. **Automatic proxy labels; not human judgement.** (1) Catalogue self-retrieval: 130 IN YOUR SHOE products with local photos (the other 1,053 of the 1,183 are not downloaded here), 254 query photos of products with several photos, target = the same product's other photo, gallery = all photos incl. the 25 demo product photos; garment-cropped as the platform does (OWLv2). (2) Cairo demo crops of other moments of an object whose product photo is a crop of that object (right by construction), **n = 7 only**; 6 further crops are the product photo itself and were dropped. (3) Type consistency.

| Model (dim, licence) | self R@1 | R@5 | R@10 | R@1 with type rule | Cairo R@1 (n=7) / typed | latency (1 image) | img/s batch |
|---|---|---|---|---|---|---|---|
| OpenCLIP B/32 LAION (512, MIT) was active | 61.0 | 92.5 | 96.1 | 66.1 | 85.7 / 100 | 13 ms | 135 |
| DINOv2-small (384, Apache-2.0) | 43.3 | 83.5 | 90.2 | 49.2 | 85.7 / 100 | 16 ms | 102 |
| **Marqo-FashionCLIP (512, Apache-2.0) active** | 73.6 | 96.9 | 98.4 | 79.1 | 85.7 / 100 | 26 ms | 48 |
| Marqo-FashionSigLIP (768, Apache-2.0) | 76.8 | 96.9 | 97.6 | 82.7 | 85.7 / 100 | 28 ms | 44 |
| B/32 + FashionCLIP (mean cosine) | 71.7 | 95.3 | 97.2 | 76.0 | 85.7 / 100 | | |

Full photos instead of garment crops are 15-20 points worse for every model. Top-k type precision without the type rule is about 0.64-0.76 at k=1 for all models, so the strict-type rule stays. **Decision:** Marqo-FashionCLIP: +12.6 points R@1 over B/32 (254 queries, paired; standard error about 3), the same 512 dimensions as the database column (no migration), permissive licence. FashionSigLIP is 3 points better than FashionCLIP, which is within noise, and needs a 768-dimension column (migration), so it is installed for the Lab but not active. The Cairo proxy cannot separate the models (n = 7). Fusion with DINOv2 or B/32 does not help. **Not shown by this benchmark:** non-fashion objects (sofa, watch) have almost no catalogue here; whether the right product is found for a *TV crop* of a real garment (needs labelled data).

**Similarity floors (cosine, never a probability).** Measured on the same proxy: FashionCLIP correct pairs keep 100 % above 0.60 (catalogue) and the lowest correct video-crop score of the other six was 0.79 (one jewellery crop scored 0.36); same-type wrong products keep 52 % at 0.60, 34 % at 0.65. Floors by model: FashionCLIP 0.60, B/32 0.55 (97-99 % of correct kept), FashionSigLIP 0.70, DINOv2 0.50. The floor only says "nothing close"; same-type wrong products above it are normal "similar" suggestions.

**Re-embed path.** Every product photo carries `embedding_model` = `ai.product_version()`; vectors of another version are never compared. After changing `SCENESEEN_PRODUCT_MODEL` or the default, `POST /api/v1/labs/similarity/reembed` queues `embed_brand` for each stale brand, then `similar_episode` for each stale episode (which re-embeds the object crops and stamps `analysis_version`). Until a brand is re-embedded its photos are not matched.

## Live similar products (`similar.live`)
Request-time ranking from the current catalogue (`sellable()`: visible, approved, not archived, approved organisation and brand), strict type first, relevance only. Measured on a throw-away database (`scripts/bench_similar_live.py`), 6 objects per scene, exact pgvector scan, M4: **1,300 products 28 ms p50 / 34 ms p95 per scene** (4.7 ms per object); **20,000 products 140 ms p50 / 166 ms p95** (23 ms per object). Linear: about 700 ms per scene at 100,000 products, too slow. The grouped `min(distance) ... GROUP BY product` query cannot use the HNSW index (the plan is a sequential scan). Recommendation for the backend agent: up to about 20k products the current query is fine with a short cache keyed by catalogue version; beyond that, query `product_images` directly (`ORDER BY embedding <=> q LIMIT 4k` with `SET LOCAL hnsw.iterative_scan = relaxed_order`, pgvector 0.8+, filter on type, `ef_search` 100), collapse to products in Python; the existing `ix_product_images_hnsw` (vector_cosine_ops) is the right index; for type-heavy filters add partial HNSW indexes per umbrella or keep a `product_type` column copy on `product_images`. **Not measured:** the ANN variant (untested here).

## Limits
Simulated photos are not real photos; proxy labels are not human labels; the real phone set (200 photos) and a human-labelled TV-crop-to-product set remain the next measurements.

## Object instances
Join threshold 0.82 (stricter than the 0.793 that gave 95% precision, recall 0.34, on 185 AI-labelled pairs, in-sample). **Not evaluated with human labels.** The studio's Developer tab shows what reviewers keep, remove, split and merge; that is review outcome, not ground truth.

## System
See `docs/TESTING.md`.


## Unknown scene: objects and Similar in photos of content SceneSeen has never seen (4 Dec 2026)
`python scripts/eval_unknown_scene.py` -> `reports/platform/unknown_scene_eval.json` (pairs: `unknown_scene_pairs.json`). Frames: 2 (dev, seed 11, 20 frames) and 3 (held-out, seed 22, 30 frames) random instants of each of the 10 videos in `data/videos` (evaluation only: never indexed or published). Real models on the CPU as in the API, the dev catalogue (**160 products**, 4 brands; 1 dress, 1 jeans, 0 blazers, 0 coats, 4 sneakers, 10 jackets), nothing written. BEFORE = detector and 0.60 floor as they were; AFTER = what `POST /scans` runs now.

**Ground truth is the agent's, not a human's.** "A garment is visible" per frame, the correctness of detections and the Similar pair judgements were made by the agent looking at the frames and crops (inspected, not human-verified). The dev frames were used to design the proposal rules; the held-out frames were looked at before one small change (duplicate suppression), so they are held-out for thresholds but not untouched.

| | dev (20 frames, 18 with a visible garment) | | held-out (30 frames, 20 with a visible garment) | |
|---|---|---|---|---|
| | before | after | before | after |
| frames with a visible garment where >= 1 garment was found | 5 / 18 | **15 / 18** | 10 / 20 | **19 / 20** |
| garments detected (total) | 6 | 58 | 13 | 85 |
| objects per frame (all kinds) | 1.05 | 3.6 | 1.23 | 3.57 |
| garments per frame with a visible garment | 0.33 | 3.22 | 0.65 | 4.15 |
| garments with >= 1 Similar | 0 | 43 | 2 | **53 (62 %)** |
| objects with >= 1 Similar (all kinds) | 0 | 49 | 3 | 57 |
| frames with >= 1 Similar | 0 | 15 | 3 | 20 |
| scan analysis latency p50 / p95 (recognition + objects + Similar) | 1309 / 1411 ms | 1464 / 1978 ms | 1320 / 1521 ms | 1453 / 1896 ms |

Memory: no new model. Process RSS after warm-up 1.94 GB, after the run 1.99 GB (DINOv2, OWLv2, FashionCLIP loaded in both cases). Latency: about +130 to +155 ms p50, +375 to +565 ms p95 (more crops to embed; up to 18 clothing proposals plus up to 8 other objects; recognition now runs beside the objects but the models share one lock, so it bounds the worst case rather than speeding up the typical one). Measured on a busy Mac (other jobs running): treat as indicative.

**How garments are found.** One OWLv2 pass now also asks for hoodie, blazer, coat, jeans, polo shirt, sweater, dress shirt, skirt, shorts, boots, leather jacket and "person". Clothing candidates are (1) OWLv2 clothing boxes from score 0.15 (before: 0.40) and (2) per-person upper-body and lower-body regions from "person" boxes. Every candidate is embedded with FashionCLIP (needed for Similar anyway) and compared with zero-shot text prompts: "best garment prompt minus best non-clothing prompt (face, skin, hair, background...)" is the *clothing margin*. On 129 agent-labelled dev proposals it separated clothing from non-clothing with **AUC 0.95** (OWLv2 score alone 0.83). Accepted when the margin is above -1 (OWLv2 boxes), above -3 for boxes OWLv2 scores >= 0.40, above 0 for body regions. The garment type comes from OWLv2's own prompt (group-level accuracy 88 % vs 69 % for zero-shot FashionCLIP on 61 labelled garment crops; for body regions the classifier names it, restricted to what is worn there). Duplicates: one garment is reported once; a shirt under a jacket and two jackets on two people stay separate.
Quality of the held-out detections (agent judgement on overlays, before the last small duplicate fix; about 76 garment detections): about 90 % a real garment of the right kind; the errors were a costume (Spider-Man) called a jacket, two boxes that cover a head and shoulders and are called a shirt, a red pullover called a skirt, and a few duplicates of one person. **Misses** (also held-out): a close-up of a patterned blouse, a large plaid jacket cut by the frame edge (hoodie box scored 0.37 with margin -2.8), partly visible clothing in close-ups.

**Similar on scene crops: the 0.60 floor was measured on another domain.** Top-1 cosine of FashionCLIP between a detected garment crop and the catalogue is 0.25-0.64 (median 0.44) on 137 crops; the old 0.60 floor kept **1 of 156** agent-judged pairs, which is why Path B returned almost nothing. More important: on those 156 pairs (54 objects, top-3 each, floor off) **cosine did not separate good, acceptable and wrong matches** (median 0.40 good / 0.42 right kind but different look / 0.45 wrong). A higher floor therefore buys no precision, only less coverage; the lever is the rules below. Judgement: G = good visual alternative (12 pairs), O = right kind of garment but a different look (103), X = wrong (41).

| Rule on the judged pairs | pairs shown | objects with a Similar (of 54) | good | wrong |
|---|---|---|---|---|
| catalogue floor 0.60 (before) | 1 | 1 | 0 % | 0 % |
| scene floor 0.40 | 88 | 40 | 6.8 % | 30.7 % |
| + colour gate | 65 | 35 | 6.2 % | 23.1 % |
| **+ tailored-suit rule (after)** | **55** | **28** | **7.3 %** | **14.5 %** |
| 0.35 + gate + suit | 87 | 36 | 6.9 % | 17.2 % |
| 0.45 + gate + suit | 35 | 15 | 2.9 % | 11.4 % |
| no floor + gate + suit | 113 | 42 | 8.8 % | 15.0 % |

- Colour gate: a product whose only colour is clearly different from the crop's (colour known on both sides) is dropped. Removes pairs with a 46 % wrong rate.
- Tailored-suit rule: a suit / blazer is answered only by blazers or jackets whose title says tailored (blazer, suit, tailored, tuxedo, formal, trench...). Before, 78 % of the suit results (leather biker, field jackets) were wrong. In this catalogue nothing tailored exists, so suits now show "No close match yet" and are recorded as unmet demand (a true statement about the catalogue).
- Scene floor 0.40 (model-specific: B/32 0.35, SigLIP 0.45) is a "nothing close at all" cut that keeps coverage, not a precision knob. Chosen because 0.45 loses half the objects and no floor adds 58 pairs at the same wrong rate (15 %).
- Colour re-ranking (+0.04 .. +0.15 for the same colour) moved the best result to a good one in 9-13 % of objects vs 11 % unranked (n = 54): **no measurable help**, not added beyond the existing nudge.
- **In-sample**: the rules were designed after looking at these pairs. Most Similar results are "right kind, different look" (78 % of the 55 pairs after the rules are O): honest reading is "other tops, jackets, trousers of the right kind", not look-alikes. Good look-alikes are rare because the catalogue is 160 streetwear products. Precision@3 of "not wrong" after the rules: 85 %.
- Known-scene Similar (`similar.live`) uses the same scene floor and rules since its object vectors are crops of film frames too.

**Not measured / limits.** No human labels; 30 + 20 frames from 10 videos (films, Egyptian series, an animation; no phone photos of screens); the TV-photo case (moire, glare) is covered by `recognition_eval` for recognition only, not for garments; the catalogue has no coats, blazers, dresses or shoes to speak of, so type coverage, not detection, now limits what the viewer sees; latency measured on a busy machine.
