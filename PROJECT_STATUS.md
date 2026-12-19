# SceneSeen — Project Status

## Owner decisions and verification · 17 December 2026

- Release only after independent audit and explicit release approval. Use a squash merge then. Leave the existing branch history intact. No push, merge, rebase or history rewrite now.
- Inspect historical Next.js output with `git ls-tree -rl f1b6980 -- apps/web/.next-ops/dev` and `git diff --stat 1b1285e^ 1b1285e -- apps/web/.next-ops`. Counted 285 generated files (100,933,516 bytes uncompressed) introduced in f1b6980 and removed from tracking in 1b1285e. Check `git ls-files apps/web/.next-ops` remains empty. Squashing keeps them out of the mainline change. It does not erase original history. Inspect historical material locally without reproducing sensitive values.
- **D12 clarified.** An Exact Match requires verified product identity in a currently valid, approved and published placement. Brand-only evidence, an object label or high similarity alone cannot establish Exact. Keep Similar Matching visible to viewers, clearly labelled separately, including when no exact product is available. Preserve this functionality during audit. Defer quality, model and threshold changes until after the website audit. Fifteen focused identification and viewer tests passed on isolated fixtures.
- **HTTP status.** In a428d4b the five detail routes use `apps/web/src/app/(item)`, outside the streaming `(site)/loading.tsx` boundary. Shared site layout and navigation progress remain. The production build on 3320 returned 404 with noindex for missing brands, episodes, products, scenes and shows under browser and Googlebot user agents. The delayed navigation indicator appeared and cleared in browser testing. An existing brand initially returned 500 during cold startup with stale response fields, then returned 200 after cache refresh. Recheck cold starts from a clean build in the audit.
- **Personal account.** Use http://127.0.0.1:3321/preview and the one-time personal account form. Owner chooses a fresh QA email and unique password privately. Sign in at http://127.0.0.1:3321/sign-in. Local administrator plus ownership of a test brand and production. No Terminal or shared signup. The browser setup shipped locally in cecc5f9. Additional working-tree checks restrict the resolved QA path and serialize creation. A disposable test confirmed exactly one admin and two owner memberships from two simultaneous submissions. Three isolation tests passed. The owner still completes the form privately. Test on QA only. The QA signing key was separated from the review pilot on 17 Dec. Do not copy it back or expose either stack outside loopback.
- **Running configuration.** Review build 3320 and API 8320 use ~/Projects/ss-pilot. Treat that pilot as read-only. Real registration can contact hosted Auth. QA dev 3321 and API 8321 use ~/Projects/ss-pilot-qa with local login and a separate worker. Use /ready on each API. Keep QA development and review production cookie names distinct. Do not run live signup as an audit check.
- **Next owner of work.** Independent Codex audit only. Report findings before making further changes. No release action is authorized.


_Last updated: 2026-10-29 · Phase 1 done · Phase 2A (commercial scene understanding) done · **Phase 2B (product catalogue matching): taxonomy-filtered visual retrieval on garment-level catalogue crops** (docs/MATCHING.md)_

## What SceneSeen is
A graduation project. The long-term vision is to understand film and TV content scene by scene, so that products,
brands and places on screen can eventually be identified and connected to brands, stylists, set decorators and
viewers.

**Current scope is Phase 1 only:** given a video, find its narrative **scenes**, not just its camera cuts, and
return timestamps, previews, JSON and per-scene clips. A conversation filmed as A → B → A → B is four shots but
one scene.

## Phase 1 architecture
```
video ─► shot detection ─► feature extraction ─► scene grouping ─► scenes (JSON, previews, clips)
          TransNetV2         3 frames / shot        windowed coherence
                             CLIP + colour          + depth test + min length
```
- **Shot detection:** TransNetV2, a pretrained neural shot-boundary detector run on CPU. It catches hard cuts and
  dissolves/fades. Shots shorter than 0.4 s are merged. PySceneDetect is a faster config option.
- **Feature extraction:** 3 frames per shot (at 15/50/85 % of the shot). Each frame gets an **OpenCLIP
  ViT-B/32** embedding (what the place and people look like) and an HSV colour histogram (lighting / palette).
  The results are cached per video.
- **Scene grouping:** for every cut, the shots in a window **before** it are compared with the shots
  **after** it (up to 6 shots, 45 s). If a set-up returns (A after B), it links across the cut, so dialogues stay
  together. A cut becomes a scene boundary when its change score is high (≥ 0.45) and it is a clear local peak
  (TextTiling depth ≥ 0.35), or it is very high (≥ 0.75). Scenes must be ≥ 6 s. It runs in milliseconds from
  cache. No model is trained.
- **Ground truth and evaluation:** human labels in `ground_truth/*.json` (start time of each scene). Metrics:
  precision/recall/F1 at ±1/2/3 s, timing error, coverage/overflow (over/under-segmentation). Every result
  is compared with two baselines. There is a frozen dev/test split and a leave-one-video-out check for any tuning.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · protocol and labelling rules:
[docs/EVALUATION.md](docs/EVALUATION.md) · full results: [docs/RESULTS.md](docs/RESULTS.md).

## Current results (6 videos, default configuration, nothing tuned)
| method | F1@±2s | precision | recall | predicted / true scenes |
|---|---|---|---|---|
| every shot cut = scene (baseline) | 0.14 | 0.06 | 0.96 | 18.6× |
| adjacent-shot similarity (baseline) | 0.32 | 0.24 | 0.64 | 3.1× |
| **SceneSeen** | **0.677** | **0.79** | **0.82** | **0.96×** |

### Which labels are prediction-anchored
4 of the 6 labels were made by **editing SceneSeen's predictions**: Spider-Man, Sabe3 Gar, video_01 and Kamel
El Adad. On these, scores are optimistic (F1 0.87), because a miss only counts if the labeller noticed it. Only
**video_02** and **Samir w Shahir** were labelled **from blank** (F1 0.00 and 0.59). **Least-biased estimate for
real films: about 0.6.**

### Tuning attempted and rejected
- 8,100-setting threshold grid: 0.735 on the videos it was tuned on, but **0.606 on held-out videos**, below the
  untuned 0.677. **Rejected.**
- Alternative depth test ("window" mode) to catch short scenes: F1 fell to 0.663, and it was never chosen
  under leave-one-out. **Rejected** (kept only as an opt-in option).
- The default settings are unchanged from before any real data was seen.

## Known model weaknesses
- Same apartment/office, different room → false new scene.
- Insert/cutaway shots (prop close-ups, exterior of the same building) → false splits.
- Scenes of only 1–3 shots in a row can be missed (depth test).
- Graphic wipes in YouTube compilations aren't seen as transitions → scenes merged.
- Dark-to-dark location changes (night office → night car) can be merged.
- Visual only: no audio/dialogue continuity, no character identity.
- Shot detection ≈ 0.15× video duration on CPU (the slowest stage).

What works well: no dialogue scene was split in any of the 6 videos. No errors at fades, dissolves or fast cuts.
Scene counts are right on average.

## Added on 2026-10-03 (merged into `main`)
Default behaviour: **rule-based segmentation** + **Unique Shots**. The learned boundary classifier is kept but
**disabled** (`[boundary_model] path = ""`); it is only used if a model file is explicitly configured.

- **Unique Shots:** inside each scene, shots from the same camera set-up are grouped under one representative
  (nothing deleted). Similarity = CLIP multi-frame cosine + colour + perceptual hash, calibrated on 177 labelled
  shot pairs. 1,132 shots → 664 unique (41 %) on the 9 labelled videos. It is post-processing only, with zero
  effect on segmentation. See [docs/UNIQUE_SHOTS.md](docs/UNIQUE_SHOTS.md).
- **Learning from ground truth:** `python -m sceneseen train` builds one example per shot cut from the labels and
  trains a small boundary classifier on the frozen signals. **First result: rejected.** Held-out validation F1 is
  0.706 (logistic) and 0.694 (boosting) against 0.812 for the current rule. The rule stays the default; the
  learned path is off unless a model is explicitly configured. See [docs/LEARNING.md](docs/LEARNING.md).
- 3 new labelled videos form a held-out **validation** set (current rule: F1@±2s 0.812).
- Dataset roles are now explicit (dev / val / test). Unassigned labels are never used.

## Dataset structure
```
ground_truth/<name>.json           human labels (in Git)        {"video": ..., "boundaries": [seconds...], "provenance": {...}}
ground_truth/splits.json           roles (in Git)               dev = 6 videos (training/development), val = 3, test = none yet
ground_truth/provenance.json       how each existing label was made (blank vs edited predictions) + correction logs
ground_truth/videos_manifest.json  exact name/size/SHA-256 of the 9 labelled videos (in Git)
ground_truth/unique_shots/         shot-pair labels used to calibrate Unique Shots
models/                            versioned trained-model artifacts (JSON; none is enabled)
data/videos/<exact name>           the labelled videos (NOT in Git, shared separately)
data/uploads, cache, exports       created by the app (NOT in Git)
```
Collaborators: put the shared videos in `data/videos/`, run `python -m sceneseen check-data --verify`.
New videos are simply uploaded through the website.

## What remains before Phase 1 can be frozen
1. **Label more videos from blank** (Start blank). Only 3 of 9 labels are independent, and that is the bottleneck
   for both honest accuracy and learning. Target: at least 4 more for `val` and a separate 4–6 for `test`.
2. Re-run `python -m sceneseen train`. Accept a learned model **only** if it beats the rule on validation.
3. **Freeze** the model/config (commit + tag).
4. Evaluate **once** on the unseen `test` videos: `python -m sceneseen evaluate --split test`. No tuning afterwards.

Practical note: keep the project **outside iCloud-synced folders** (Desktop/Documents with "Optimise Mac Storage").
macOS evicts videos, caches and even virtualenv files there, which makes reads hang. If it must stay there, name
the environment `.venv.nosync` (iCloud ignores `*.nosync`).

## Phase 2A — Commercial Scene Understanding (2026-10-05, branch `feature/commercial-scene-understanding`)
Built on top of Phase 1 without changing it (dev F1 0.677 / validation 0.812 identical before and after).

- **What it does:** per scene, commercially relevant objects (38 types in 7 categories) with confidence, relevance,
  crop and occurrence list, plus scene context (venue, indoor/outdoor). No brand or product identification.
- **Model:** OWLv2 base (Apache-2.0), pretrained, nothing trained. Chosen over Grounding DINO (7× slower here,
  merged labels), Florence-2 (generic labels, no confidence scores) and OmDet-Turbo (fast, ~50 % precise).
- **Speed:** one frame per unique shot; ~0.9 s per unique shot on Apple MPS (1.5 s on CPU); a 12-minute clip takes
  about 40 s; cached results return in under 0.3 s.
- **Precision:** 84.9 % of displayed objects correct on 5 held-out videos (118 / 139; AI-reviewed, not yet
  human-verified). Scene-context venues ≈ 70 %.
- **Review tool:** Developer mode → ✓ Correct / ✗ Wrong / Missed on each object; `python -m sceneseen commercial-report`.
- Details, measurements and known failure cases: [docs/COMMERCIAL.md](docs/COMMERCIAL.md).

Next for Phase 2A: have a human confirm a sample of detections in the review tool (this replaces the AI review as
the precision figure), and record missed objects to see what recall is losing.

## ⛔ Not started — and must not start yet
Product catalogue, exact brand/product matching, placement opportunities, QR codes / Shop-the-Episode, analytics,
screen recognition and engagement prediction. Phase 2A exposes clean per-candidate data (type, category, crop source,
occurrences) for them, but none of them is implemented.


---

## 2026-12-14 website addendum · shady-website

The material above is preserved as historical team documentation. This update covers the local website worktree at `/Users/shady/.codex/worktrees/shady-website/SceneSeen`. See [CLAUDE.md](CLAUDE.md) for preferences and [HANDOFF.md](HANDOFF.md) for startup, evidence, architecture and dependencies. Changes are local and uncommitted. This inventory describes implemented UI and code paths. Only the checks listed below were verified in this pass.

### Implemented surfaces

| Area | Routes and functions |
| --- | --- |
| Premiere | `/` includes intro, responsive Giza artwork, interactive scene reel, film playback, capture and styling suggestions, product rail, how-it-works example and shows. English/Arabic language switch, responsive navigation and workspace entry. |
| Viewer | `/discover`, `/search`, `/shows`, `/shows/[slug]`, `/episodes/[id]`, `/scenes/[id]`, `/brands`, `/brands/[slug]`, `/products/[id]`. Browse, inspect scene objects, see verified or similar items, save and follow shop redirects. `/scan` handles image recognition, result and fallback states. `/embed/episode/[id]` and `/q/[code]` support embedded viewing and QR entry. |
| Account and information | `/sign-in`, `/register`, `/invite`, `/account`, `/saved`, `/preview`, `/about`, `/how-it-works`, `/for-brands`, `/for-productions`, `/contact`, `/privacy`, `/terms`. Password visibility, field-specific errors, confirmation guidance, session and logout. |
| Business | `/business` brand picker, `/business/members`, `/business/[id]` overview with profile, products, product detail, import, placements, analytics and report subroutes. Role and membership determine visibility. |
| Studio | `/studio` opens the operator library or production shows according to role. Library show and episode details, upload, queue, scenes, review, publishing and recognition. Production shows/[id], episodes/[id], jobs and members include episode editing, timeline, object inspection, product links, review, publication and QR tools. |
| Control | `/control` overview, verification, users, organisations, products, episodes, jobs, audit, messages, clients, brands and brand detail, catalogue, scraping, similarity, recognition, health, applications, claims, analytics, queue, library and upload. Workspace command search in the shared shell. |
| AI Intelligence | `/control/intelligence` admin read-only reporting with UTC filters, coverage, matching, user ratings, category opportunities, product investigation and CSV. Opportunities and catalogue quality signals exist within reports. Dedicated future workflows remain proposals. |

### Verification and open issues

- On Dec 14 (evening), 55 Vitest tests and 495 of 497 Python platform tests passed; the 2 failures are contract drift from the earlier website work (`Me.external` missing from `packages/api-client` types, `docs/openapi.json` out of date) and wait for owner approval because those files are shared contracts. A read-only sweep loaded 1,120 pages (7 roles × desktop/phone × EN/AR) with no broken page, script error or horizontal overflow. A functional suite (`apps/web/e2e/review-actions.mjs`, 24 actions on a copy of the pilot with local accounts) passed: register, duplicate refusal, wrong password, sign in/out, session after reload and in a new tab, save/unsave, account edit, role access, product create/delete, brand profile, invitations, show/episode creation, QR create/revoke, rights add/revoke, stylist match submission, verifier approve and reject, admin brand creation, user role change, product moderation and Intelligence filters. Uploads, analysis jobs and publishing were opened but not re-run.
- The @ warning was reproduced on email validation. The registration UI now separates errors and checks a minimum of 10 password characters. Provider rules may additionally apply. Hosted signup can return a pending confirmation. The live provider settings were checked. Real email delivery, redirect, confirmed login and recovery remain unverified. Same-email local profile conflicts deliberately return 409.
- Local review depends on the pilot data in ~/Projects/ss-pilot (durable since 14 Dec), credentials referenced by path, and loopback addresses. Switching affects other tabs using the same session. No queue worker is started by the runbook. Jobs may remain pending. Recognition depends on model assets and index coverage. Unknown and imperfect detections were observed on an Egyptian frame. Keep the fallback.
- Shared reporting may be stale or unavailable. No verified conversion, revenue, audience reach or independent model accuracy. Professional workspaces stay English in Arabic mode by owner decision (Arabic workspaces recorded as a future improvement); Privacy and Terms stay English until legal review; catalogue data stays as entered. Studio review's inspector is cramped near 1360 px (Name and Kind fields truncate).
- Await owner feedback on the current cover, auth and workspaces. Obtain explicit approval before a real test signup, hosted authorization changes, data integration, public asset release, deployment or publishing changes to Git. No wider redesign is authorized.

### Future only

The full roadmap is retained for planning in the external design handoff's `PAGE_REQUIREMENTS.md` under “Proposed”. Examples include unified discovery, partner onboarding, repair and batch history, commercial opportunities, comparisons, placement history, unified settings, resumable processing, mobile preview, operations inbox, coverage replay and campaign briefs. Review each against existing overlapping tools before proposing work. Inclusion in the roadmap does not authorize implementation.
