# 15 Testing and evaluation

## Human ground truth: the next blocking task
Tool (built; browser-tested; a replay of 396 answers gave an identical score through `annotate/to_judgments.py` and `detect_score.py`): `python phase0/annotate/serve.py` then open http://127.0.0.1:8798. It is blind (no model names, no AI labels), resumable, and saves to `phase0/data/human/` only.

**Instructions for annotators.** Work alone; do not discuss until both finish.
*Boxes:* Right = the class group is correct AND the box covers the object, including all its visible part, without much else (about half overlap or better). Clothing on a person counts even if partly hidden. Wrong = other object, part only, or a box spanning two objects. Unsure = you cannot tell at normal size. For each frame, then type what **no box covered** (`top:2 cup:1`) and join boxes that are the same object (`3=7`). Enter scoring with `python phase0/annotate/to_judgments.py NAME [SECOND]`, which also prints Cohen's kappa. Limit: boxes are still pooled from the models, so recall stays relative to pool plus your missed counts.
*Pairs:* Same = the same physical item (not the same model of shirt on two people). Different. Cannot tell = blurry or too small. Never use what you know about the plot.
**Size:** first run the existing 396 box/missed/same and 288 pair tasks with 2 people (about 1-2 hours each, not timed); then extend to 300 frames from videos never used for tuning. For P about 0.85 with +/-5 points, 196 judged detections are needed. Report Cohen's kappa; below 0.6, rewrite the rules before measuring anything. A third person settles disagreements.
Scene boundaries: label **20 new videos from blank** (about 150 boundaries), with no predictions on screen.

## Split and leakage rules
Split by **series**, not clip (Kamel el Adad episodes must not straddle sets). Dev: tune. Calibration: thresholds only. Held-out: opened once per release and logged. Existing 9 scene videos and every video used for OWLv2 thresholds are dev forever. Catalogue tests must not use the same photo shoot on both sides.

## Coverage still missing
Low light, small accessories, TV-screen photos, catalogue photos and unknowns have **no real labelled data**. Camera evaluation needs 200 phone photos (3+ phones, 3+ TVs, day and night, 25% unknown scenes) of authorised content.

## Fields recorded per run
model, version, weights, licence, dataset, split, hardware, preprocessing, P/R/F1/AP/Recall@K, ID switches, unknown rejection, cold/warm latency, peak memory, size, device, cost, failures, command. `phase0/results/*.json` follows this where measured; ID switches and real unknown rejection are empty.

## Automated tests
Keep the 203. Add: permission tests per role, instance split/merge/undo, publication immutability, rollback, worker kill-and-resume, "similar cannot become verified", RTL page in Playwright.
