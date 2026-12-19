# 04 Benchmarks run in Phase 0

Hardware: Apple M4, 16 GB, macOS, torch 2.14.1, transformers 5.18. Scripts in `phase0/bench/`, raw outputs in `phase0/results/`. **Every object and identity label here was made by an AI (Claude), blind to the model, and is not human ground truth.**

**Data:** development clips only: 16 detection frames from 11 videos (one video gives 4, two give 2), including Spider-Man and The Dark Knight clips; tracking also used a Prison Break clip and a synthetic item. Not a balanced Egyptian-drama sample. Frame-level CIs treat frames as independent, so they are too narrow. Scripts and commands: `HANDOFF.md`.

## Shots (exact synthetic ground truth: 359 transitions, 24,250 frames)
| Detector | Cuts | Dissolves | Fades | FP | P | R | F1 | fps |
|---|---|---|---|---|---|---|---|---|
| TransNetV2 CPU, 0.5 (current) | 278/279 | 37/40 | 39/40 | 0 | 1.000 | 0.986 | **0.993** | 169 |
| TransNetV2 CPU, 0.3 | 278/279 | 40/40 | 40/40 | 1 | 0.997 | 0.997 | 0.997 | 169 |
| TransNetV2 MPS, 0.5 | 278/279 | 37/40 | 39/40 | 0 | 1.000 | 0.986 | 0.993 | 127 |
| PySceneDetect adaptive 3.0 | 278/279 | 1/40 | 13/40 | 4 | 0.987 | 0.813 | 0.892 | 3601 |
| PySceneDetect adaptive 2.0 | 278/279 | 3/40 | 38/40 | 11 | 0.967 | 0.889 | 0.926 | 3719 |
| PySceneDetect histogram | 225/279 | 21/40 | 40/40 | 16 | 0.947 | 0.797 | 0.865 | 4100 |
| PySceneDetect hash | 271/279 | 1/40 | 40/40 | 18 | 0.946 | 0.869 | 0.906 | 3872 |
| TransNetV2 CPU, 0.7 | 277/279 | 30/40 | 2/40 | 0 | 1.000 | 0.861 | 0.925 | 169 |
| PySceneDetect content 27 | 276/279 | 3/40 | 38/40 | 13 | 0.961 | 0.883 | 0.920 | 3738 |
Bias: clip interiors came from TransNetV2 shots, so its false positives (and precision) are flattered; recall is fair. MPS gave identical scores and was slower, so keep CPU. 179 of the 359 transitions are easy cuts between different videos. fps is not comparable: TransNetV2 was timed on preloaded 48x27 frames, PySceneDetect includes decoding. Repeated cuts inside one tolerance window are not penalised. Do not move the threshold to 0.3 on this evidence alone.

## Scene grouping (8 of 9 labelled videos; one file did not resolve here)
Same algorithm, different embedding, 216-point grid, leave-one-video-out (LOO) F1@2 s.
| Embedding | LOO mean | LOO on 3 unanchored | default settings, all 8 |
|---|---|---|---|
| OpenCLIP B/32, 3 frames (current) | 0.709 | 0.593 | 0.699 |
| OpenCLIP B/32, 1 frame | 0.594 | 0.481 | 0.570 |
| SigLIP2 base, 1 frame | 0.575 | 0.481 | 0.338 |
| DINOv2-s, 1 frame | 0.484 | 0.456 | 0.432 |
| DINOv2-b, 1 frame | 0.390 | 0.211 | 0.423 |
**Dev-tuned settings scored on the 3 val videos tell a different story:** SigLIP2 1f 0.724, DINOv2-s 1f 0.690, OpenCLIP 3f 0.667, OpenCLIP 1f 0.571, DINOv2-b 0.534. On unanchored LOO, SigLIP2 ties OpenCLIP at one frame (0.481). Alternatives were never given 3 frames. **Conclusion: inconclusive; keep OpenCLIP because nothing justifies a change, not because it won.** The test is weak: n = 8, labels anchored to OpenCLIP, and the "default" column uses constants tuned for OpenCLIP. The per-video dev score of video_02 is 0 for every embedding.

## Detection (16 frames, 364 pooled boxes, 72 correct objects, 68 unsure dropped)
AP with correct class group and fitting box. Recall is relative to the pool, so true recall is lower. Top 7 boxes per model per frame.
| Model | AP (95% CI over frames) | AP garments (36) | AP small (17) | AP furniture/vehicles (19) | s/frame MPS / CPU | MPS MB |
|---|---|---|---|---|---|---|
| OWLv2 base | **0.558** (0.445-0.693) | 0.719 | 0.315 | 0.762 | 0.652 / 1.159 | 1137 |
| Grounding DINO tiny | 0.423 (0.337-0.494) | 0.569 | 0.295 | 0.580 | 2.045 / 4.318 | 3483 |
| D-FINE-L O365 | 0.335 (0.174-0.466) | 0.046 | 0.552 | 0.728 | 0.118 / 0.272 | 1246 |
| D-FINE-S O365 | 0.292 (0.141-0.449) | 0.014 | 0.532 | 0.665 | 0.061 / 0.096 | 1246 |
| YOLOS Fashionpedia | 0.097 (0.039-0.176) | 0.185 | 0.020 | - | 0.111 / 0.174 | 1177 |
| H1: D-FINE-L objects + OWLv2 garments | 0.596 (0.495-0.692) | 0.719 | 0.552 | 0.728 | about 0.77 | about 2400 |
- **H1 minus OWLv2: CI -0.103 to +0.141. Not shown to be better.** Keep OWLv2. Small objects favour D-FINE (0.552 vs 0.315, n = 17). Also run: H2 D-FINE-L + Grounding DINO 0.569, H3 + YOLOS 0.418, H4 D-FINE-S + OWLv2 0.545; none separated from OWLv2.
- **Threshold: conflicting evidence, no change recommended.** Here OWLv2 at 0.30 gives R 0.51 of pool vs 0.19 at a flat 0.40 (production uses per-type 0.40-0.65). Precision at 0.30 is 0.82 with unsure boxes dropped, **0.66 if unsure counts as wrong** (0.40: 0.64). The earlier project review measured only **0.39 in the 0.30-0.40 band** (14/36), against 0.80 at 0.40-0.50. All three are AI judgments. Decide on human labels.
- **Method limits:** a box inherits the verdict of its cluster's first box (often OWLv2's, IoU >= 0.5), so many D-FINE (43/79) and Grounding DINO (49/112) boxes were judged through another model's box. Score floors differ (OWLv2 0.10, Grounding DINO 0.15, D-FINE/YOLOS 0.20) and each model keeps 7 boxes a frame, which truncates AP. Ranking is indicative.
- Invalid: MM-Grounding-DINO (331 of 374 boxes degenerate) and LLMDet (AP 0.02) load cleanly on both devices but their output is not credible. Cause not found. Not evaluated, do not cite.
- Parity: CPU and MPS agree on 100% of boxes for OWLv2, D-FINE, YOLOS; 99.6% Grounding DINO.
- Leakage: some of these videos were used to calibrate OWLv2 thresholds earlier.

## Tracking (proxy: no ground truth; 26 shots, 744 frames, 5 fps, D-FINE-L)
Adding a low second threshold **and** a longer gap (1 to 5 frames), both at once so neither is isolated, cut one-frame tracks from 513/732 to 348/598; two videos supply 239 of the 348. 196 stable tracks (3+ frames); 125 of these had no confident box on the middle frame. That count includes objects simply absent at mid-shot, so it overstates what one frame misses; correctness is **not evaluated**, nor are ID switches.

## Cross-shot identity (185 decided AI pairs; leave-one-video-out thresholds)
| Method | AUC (95% CI) | merge precision | merge recall | F1 |
|---|---|---|---|---|
| one per type per scene | - | 0.703 | 0.857 | 0.772 |
| one per type per video | - | 0.492 | 1.000 | 0.659 |
| OpenCLIP | 0.831 (0.741-0.916) | 0.670 | 0.824 | 0.739 |
| DINOv2-s | 0.838 (0.758-0.913) | 0.697 | 0.835 | 0.760 |
| Marqo ecommerce-B | **0.896** (0.839-0.952) | 0.798 | 0.868 | **0.832** |
| Marqo, threshold set for 95% precision | | 0.936 | 0.484 | 0.638 |
| Marqo + DINOv2-b | 0.885 | 0.770 | 0.846 | 0.806 |
103 of 288 pairs were undecidable and excluded, so AUCs are on easier pairs. Pairs over-sample same-scene (59% vs 35% naturally): reweighted, the scene baseline's merge recall is about 0.68, not 0.857. Leave-one-video-out still leaks by series (Kamel el Adad, Nelly & Sherihan). No CI was computed for the F1 gain over the baseline; embedding CIs overlap. **No method is accurate enough to merge automatically.** Use it to suggest. Clustering 876 crops at distance 0.35 left 499 groups (43% fewer to review) with merge precision 0.93 on these pairs (threshold chosen on the same pairs: descriptive only).

## Screen recognition (SIMULATED photos; 724 indexed frames, 200 queries, 100 unknowns)
Queries are the indexed frames themselves, distorted, which is optimistic; but top-1 requires the exact **frame**, so near-identical frames of one shot count as errors, which is pessimistic for scene lookup. DINOv2-s finds the right video at L2 in 0.950. The 5% threshold was fitted on the same 100 unknowns. Even "clean" queries are shrunk onto a background. Level 2 = strong perspective, glare, moire, blur.
| Model | clean top-1 | L1 top-1 / kept* | L2 top-1 | L2 top-5 | L2 kept* |
|---|---|---|---|---|---|
| DINOv2-s | 0.880 | 0.850 / 0.740 | **0.655** | **0.960** | **0.485** |
| DINOv2-b | 0.885 | 0.800 / 0.625 | 0.585 | 0.955 | 0.330 |
| SigLIP2 | 0.855 | 0.740 / 0.575 | 0.550 | 0.845 | 0.370 |
| OpenCLIP | 0.800 | 0.695 / 0.510 | 0.480 | 0.780 | 0.335 |
*known and correct, at a threshold allowing 5% false accepts. At L2 even the best model keeps under half. Camera recognition is not shippable; top-5 0.96 suggests local re-ranking is worth testing.

## Systems
- QR page prototype, saved run `results/qr_load.txt` (`bench/qr_load.sh`): 100 concurrent, 0 failures, 7,823 req/s, p95 15 ms, p99 19 ms, max 631 ms. 300 concurrent: p95 46 ms, max 2.05 s. Dynamic JSON at 300: p95 181 ms, **max 4.1 s**. 40,000 of 40,000 scan events stored. The queue drops events when full (20,000) and on a crash. **Loopback on this Mac**; no network, TLS or CDN.
- Durability prototype (single-integer inserts in a toy SQLite table, WAL, full sync, not the product store; macOS without fullfsync), 20 `kill -9`: 251,457 acknowledged, 0 lost, 0 gaps. Power loss not tested.
- Not measured: mobile page load, Arabic rendering on devices, resume of an interrupted video job, p95 recognition end to end.
