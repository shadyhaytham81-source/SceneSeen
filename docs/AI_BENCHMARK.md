# SceneSeen AI benchmark

The current Studio pipeline decodes the source for TransNetV2 shot detection, samples each shot for scene features, groups shots into scenes and repeated setups, then analyses one midpoint per representative shot with OWLv2. Crop embeddings support identity and catalogue matching. Recognition builds its own reference-frame index. A commercial detection represents a sampled appearance. Its shot interval is an estimate of exposure. Exact still requires verified product identity and publication.

## Reproduce offline

Run this from the repository root with installed local model weights and an authorised fixture. Each sample starts in a fresh process with its own temporary analysis cache. The runner alternates batch order between repeats.

~~~bash
python scripts/benchmark_representative.py \
  "$HOME/Projects/SceneSeen/data/synthetic/synthetic_tos.mp4" \
  --batches 4 8 --repeats 2 > /tmp/sceneseen-representative.jsonl
~~~

The comparison holds input video, segmentation, selected frames, models and thresholds fixed. The candidate changes OWLv2 batch size only. The timer includes decoding, segmentation, scene features and setup grouping, representative-frame extraction, detection, context assembly, accepted crops and crop embeddings. The harness excludes preview transcode, database writes, recognition indexing and catalogue matching. Studio now logs those separately on actual jobs alongside substage timings and its analysed-frame count. RSS covers the local process without reporting separate accelerator memory. This run used a Mac16,12 with 16 GiB RAM, MPS for OWLv2 and CPU for TransNetV2.

## Shot detection on the GPU · 19 December 2026

TransNetV2 now runs on the GPU when there is one (`transnet_device = "auto"`). Its 3D convolutions are all 1x3x3 or 3x1x1, so `sceneseen/shots.py` loads the same weights as 2D convolutions, which Apple GPUs handle well. A GPU error falls back to the CPU. On the CPU the rewrite takes the same time as the original, so machines without a GPU gain nothing.

Detector alone, two runs each, decoding included:

| Authorised clip | Frames | CPU | GPU | Cuts | Largest prediction difference |
| --- | ---: | ---: | ---: | --- | ---: |
| synthetic_tos.mp4 | 4,645 | 27.9, 27.4 s | 7.9, 7.8 s | 50, identical | 1.8e-7 |
| the_office_hour_e1.mp4 | 1,386 | 9.1, 8.9 s | 3.1, 3.1 s | 4, identical | 1.2e-7 |
| sintel_trailer-480p.mp4 | 1,253 | 7.7, 7.7 s | 2.2, 2.2 s | 13, identical | 3.3e-7 |

Whole representative analysis of synthetic_tos.mp4 (193.5 s of video), batch 4, run in the order CPU, GPU, GPU, CPU:

| Shot detection on | Analysis | Shot detection | Detector inference |
| --- | ---: | ---: | ---: |
| CPU | 72.4, 81.0 s | 28.1, 29.7 s | 33.3, 40.3 s |
| GPU | 52.9, 55.0 s | 9.1, 9.0 s | 32.8, 35.8 s |

The mean falls from 76.7 to 54.0 s, 30% less, with identical scenes, 51 shots, 45 frames and 18 detections in all four runs. This passes the 20% gate below. It is one Mac and one clip; CUDA was not tested. OWLv2 inference is now the largest stage. Reproduce with `--batches 4 --shot-device cpu auto --repeats 2`.

Changing the device changes the shot cache key, so an existing video is segmented once more when it is next analysed.

## Cold results · earlier batch-size comparison

The authorised synthetic Tears of Steel fixture is 193.54 seconds. Each completed run yielded the same six scenes, 51 shots, 45 representative frames and 18 detections at Studio's accepted crop thresholds. The scenes' exact intervals and each accepted detection's shot, type, stored score and box were identical on the first pair.

| Run | Batch | Analysis | Shot detection | Scene features | Frame extraction | Detector interval | Detector calls | Crop embedding | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 4 | 157.99 s | 104.58 s | 8.89 s | 0.82 s | 37.51 s | 12 | 2.64 s | 1.96 GB |
| 2 | 8 | 98.54 s | 42.42 s | 8.56 s | 0.76 s | 41.72 s | 6 | 2.80 s | 2.39 GB |

All four constructed splice boundaries were recovered within 0.5 seconds. The grouping pipeline additionally split the last segment at 167.583 seconds. Counting that as unmatched against the synthetic manifest gives boundary precision 80%, recall 100% and F1 88.9% for both variants. The fixture has splice timestamps only, so it cannot establish human-labelled scene accuracy or object precision and recall. Output equality is a useful regression check. Confirm verified identities across the complete publishing and scan path before any default change.

## Decision

Retain the configured batch of four. The first baseline suffered extra CPU load from concurrent integration work, and shot detection varied sharply although the two configurations share that stage. Compare the detector interval independently. The acceptance gate still requires at least 20% faster total processing on comparable runs, no loss of verified matches or scene accuracy, and at most one percentage point lower human-labelled detection precision or recall.

An independent cache improvement now submits byte-identical frame content once during the same cold pass. Every shot reference still resolves to its own appearance. The targeted regression submits two identical files and records one model input and two shot references. Any real speedup depends on repeated content. The fixture timings do not establish 20% faster processing from this change.

## Matching evidence

The internal FiftyOne notes report 75.8% versus 52.4% top-1 on catalogue examples. A later blind film-crop evaluation did not show the same improvement. Pooled rounds 2 and 3 yielded 11 good out of 92 current FashionCLIP suggestions and 15 out of 134 FashionSigLIP suggestions. The catalogues and evaluation populations differ. The film-crop test supports improving representative crop quality and catalogue coverage before replacing the default matcher. A benchmark should measure no-result coverage, top-1 and top-3 relevance, and against real fashion scenes with explicit viewing and processing rights.

The separate round 3 display review found 33 useful objects among 52 newly displayed candidates when applying the proposed lower thresholds and the 0.5% area rule. That evidence concerns display selection. It does not validate overall detection recall, video latency, or a matcher replacement. Similar remains a separate discovery label, and an absence of a suitable result is allowed.

## Lower display thresholds for review · 19 December 2026 (decision D13)

Episode analysis now offers objects for review from 0.30 instead of 0.40 and from 0.40 instead of 0.50, and hides newly admitted objects under 0.5% of the picture (`EPISODE_TIERS`, `min_area`, one shared rule in `sceneseen/commercial/relevance.py`). Small and rare types keep 0.55 and 0.65. Viewer photo scans keep their own thresholds because nobody reviews them.

- On the test film it offers 34 instead of 18, with six more jackets and a dress. On `the_office_hour_e1.mp4` six of the 14 objects are newly offered, one of them a shirt. Nobody has judged these new objects yet.
- **Size rule (D19).** As first approved, the size rule applied to every object and also hid 52 of the 353 objects shown before, mostly jewellery, eyewear and watches. The owner chose on 19 December to apply it only to objects the lower thresholds let in. On the stored review judgements this shows 245 objects, 208 correct and 37 wrong, against 197 correct and 30 wrong before D13. Those judgements were also used to choose the rule, so this is not an independent test.
- Existing episodes change only when they are analysed again.

## Faster object detection · 19 December 2026

OWLv2 pads every frame to a square, so almost half of its work on a 16:9 frame went to blank patches. Episode analysis now drops them and keeps two rows of padding (`HFDetector.detect_frames`). Viewer photo scans still run the full square, so their scores and thresholds are unchanged.

Cold analysis, M4 with 16 GB, two runs each on GPU, one on CPU. Other stages are the same code in both columns.

| Authorised clip | Frames | Detection before → after | Whole analysis before → after | Objects shown |
| --- | --- | --- | --- | --- |
| synthetic_tos (194 s) | 45 | 37.5 → 14.9 s | 58.5 → 34.1 s | 36 → 38 |
| cairo_hour_demo (67 s) | 14 | 13.0 → 7.3 s | 28.4 → 22.5 s | 33 → 34 |
| the_office_hour_e1 (55 s) | 5 | 5.0 → 2.7 s | 18.4 → 14.8 s | 16 → 16 |
| sintel_trailer (52 s) | 14 | 13.1 → 6.5 s | 23.2 → 16.1 s | 1 → 1 |
| cairo_hour_demo, CPU only | 14 | 18.4 → 8.8 s | 40.2 → 30.2 s | 33 → 34 |
| the_office_hour_e1, CPU only | 5 | 6.8 → 3.5 s | 22.7 → 20.0 s | 16 → 16 |

- **Accuracy.** All 46 detections at 0.5 or more on the four clips stayed, with scores within 0.04. Nine weak ones near a threshold changed: five new, four lost, of mixed quality. There is no human-labelled recall figure for either version.
- **Fallback.** A GPU failure moves the same frames to the CPU. If a new transformers release changes the model's internals, the full square is used and a warning is logged. Both are tested.
- **Cache.** Stored detections have a new key, so analysing an old episode again runs the detector once more.

### Tried and not adopted

- **More frames per shot.** Looking at 15% and 85% of each shot as well (156 extra frames) gave a new kind of object 22 times, about half of them real. Looking again only at shots whose middle frame is empty costs 84 extra frames for five real finds and one wrong one. Review, publishing and brand pages also draw boxes on the middle frame. One frame per shot stays.
- **Skipping repeated set-ups across scenes.** The clips had no such pair left after grouping within scenes, so there was nothing to save.
- **Half precision and larger batches.** 13% faster at best, or slower.

## Which detections are one object · 19 December 2026

The 0.82 cut-off was set for OpenCLIP and stayed when product vectors moved to FashionCLIP. A product model also places look-alikes together, which is the wrong question for identity. On 150 same-type pairs from three authorised clips (29 the same object):

| Vectors and cut-off | Right pairs joined | Wrong pairs joined | Area under the ROC curve |
| --- | --- | --- | --- |
| FashionCLIP, 0.82 (default) | 10 | 3 | 0.80 |
| DINOv2-small, 0.65 (`SCENESEEN_OBJECT_IDENTITY=dinov2`) | 10 | 0 | 0.91 |

The wrong joins included earrings worn by two different people. DINOv2 is already loaded for the recognition index. **The pairs were labelled by Claude from the crops and also used to pick the cut-off**, so DINOv2 stays off until a blind human review confirms it. The review is ready: 45 pairs in `data/review/identity-19-dec/review.html` (local, not in Git). Rule fixed before any answer: switch if DINOv2 joins fewer wrong pairs and at least 90% as many right ones. Two thirds of true repeats stay separate and need a person to merge them.

## Matching · 19 December 2026

**Fixed.** The stored Similar suggestions shown in Studio and copied into a published episode were held to the catalogue-photo floor (0.60) without the film-crop rules. Viewers already got the film-crop rules (floor 0.40, colour gate, tailored-suit rule) at request time. Curators now see what viewers get. Episodes change when their suggestions are refreshed.

**Tested.** Finding the same object in another shot of three authorised clips: 31 queries, 86 crops, identities labelled by Claude. No catalogue was involved, so this measures Exact-style matching between film crops, not Similar.

| Variant (best first result out of 31) | FashionCLIP (current) | FashionSigLIP | OpenCLIP | DINOv2-small |
| --- | --- | --- | --- | --- |
| Type filter, 8% margin (current) | 29 | 29 | 30 | 28 |
| No type filter, 8% margin | 24 | 29 | 25 | 27 |
| Type filter, no margin | 26 | 26 | 28 | 28 |
| Type filter, 20% margin | 30 | 30 | 29 | 28 |
| Type filter, mean of three frames | 27 | 27 | 27 | 29 |

- The type filter helps every model or leaves it level. A margin around the box helps the CLIP models. Averaging frames, adding colour, and fusing two models gave no gain (28 to 29 of 31).
- Differences of one to three queries are within chance, and the task is close to its ceiling. It does not justify a new model or margin.
- **What is still unknown.** Film crop to catalogue photo, the case that matters for Similar. Earlier human rounds tied (11 of 92 good suggestions against 15 of 134) on one small catalogue. They do not show whether the model, the crops or the catalogue is the limit. Separating these needs a catalogue we may use, with several hundred products and known look-alikes for the test crops.

## Follow-up validation

- Shot detection timing is done (above). More CPU threads did not help (4 threads 44 s, 8 threads 48 s, 10 threads 53 s in one session). Missed cuts and false splits on human-labelled footage are still unmeasured.
- Profile video decoding, recognition indexing and storage on the full Studio job. Choose further work from the measured worker timings.
- Evaluate selective additional frames on motion, low visibility and new-object appearances. Measure temporal and duplicate errors with reviewed occurrence spans. Any progressive review proposal needs media revision checks and a publication gate until analysis is complete.

