# Current state: audit before the platform work (2026-11-30)

Baseline `origin/main` @ 69a77d2. Local tree was clean. Branch for this work: `feature/integrated-platform` (nothing merged or pushed).

| Part | State found | What happened to it |
|---|---|---|
| `sceneseen/` shots, scenes, unique shots, OWLv2 objects, relevance, taxonomy | working, 203 tests | **kept**, one small addition (`include_detections` in `commercial/analysis.py`) |
| `sceneseen/commercial/matching.py`, `garment_crop.py`, taxonomy matching | working | **kept**; its encoder, crop and taxonomy logic now also serve the platform's *Similar* search |
| `server/` internal studio | working, no login, local only | **kept** as the developer tool |
| `scraper/` | working | **kept**; `python -m backend import-jsonl` loads its output |
| `backend/` milestone 2 | stubs: header auth (anyone could claim admin), memory store, hash embedder, no detector | **replaced** by the platform (contract ideas kept: scan, tag, verified items, saved, report, `/r/` redirect) |
| `tests/test_backend_stubs.py` | tested the stubs | replaced by `tests/platform/` |
| `feature/product-catalog-matching` (10 commits not in main) | human identification, catalogue, identification history, matching study | **integrated selectively**: statuses, history and "a person identifies" became `placements` + `placement_events`; study data and reports copied; old docs in `docs/archive/`. Its SQLite catalogue, server UI and disabled matcher were not copied. The branch is untouched |
| other feature branches | fully contained in main | nothing to do |
| Phase 0 research (outside the repository) | benchmarks, annotation tool | non-sensitive parts copied to `docs/phase0/` and `research/` |

Baseline results reproduced: 203/203 tests; scene F1@2s 0.677 dev / 0.812 val (9 videos; 6 labels were edited from predictions). Details and limits: `docs/phase0/04_MODEL_BENCHMARKS.md`.

Hardware: Apple M4, 16 GB, 5-7 GB free disk. **No Xcode, no Android SDK/Java**, so no simulator or device build could run here.
Known missing: human ground truth for objects, real phone photos of screens, recorded rights for the older test clips, real interaction data.
