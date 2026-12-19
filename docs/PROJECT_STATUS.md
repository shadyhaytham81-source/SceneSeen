# SceneSeen: project status, decisions and plan

## Current state · 19 December 2026 (read this first)

Where this section disagrees with anything below, this section is right.

- **Branch:** `codex/release-integration` in `~/.codex/worktrees/shady-website/SceneSeen`. It contains all of `shady-website`, the 14 Codex commits and this session's commits. Nothing is pushed.
- **Audit:** 15 of 16 findings are resolved with evidence (`docs/AUDIT_RESOLUTION.md`). L2, old build output in branch history, waits for a squash merge.
- **Done on 19 December**
  - **AI speed:** detection skips the blank padding around each frame: 2.0–2.6× faster per frame on the GPU, 2.0–3.0× on the CPU. The test film's whole analysis fell from 58.5 to 34.1 s; three other authorised clips gained 20–31% (`docs/AI_BENCHMARK.md`). Every detection at 0.5 or above was kept.
  - **AI accuracy:** the size rule applies only to newly admitted objects (D19). Curators now get the same Similar products as viewers. An alternative identity model (DINOv2) is built in but **off** until the owner's blind review.
  - **Workspaces:** one status and at most one action per product; Production opens on titles that need a person and links to the step; a refused duplicate upload explains itself; Discover opens with products that have photos. Before and after: `data/review/before-after/` (local, not in git).
  - **Official viewer (`mobile/`):** renews an expired sign-in, says when one has ended, blames the photo only when the server refused it. `scripts/preview.py --viewer` and `docs/IPHONE_PREVIEW.md` prepare the iPhone test.
  - **Security:** every write route is tested to refuse strangers. Local Semgrep rules (`infra/semgrep.yml`) are clean after review. Trivy's built-in secret and misconfiguration checks are clean. Gitleaks: 9 history hits, none a real secret (8 old build files, 1 storage key name).
  - **Lighthouse** (production build, 6 public pages, phone and desktop): accessibility and best practices 100; performance 98–100 desktop, 84–96 phone.
  - **Staging** templates and compose file in `infra/staging/`. Nothing is deployed or bought.
  - Earlier the same day: Studio review flow, MKV/WebM uploads, GPU shot detection, sign-up choice per account, cost estimates (`docs/DEPLOYMENT.md`).
- **Checks:** 719 backend, 87 web, 17 API client and 172 legacy mobile tests; every package and the viewer type-check; 13 of 13 end-to-end scenarios on a production build with real AI and the viewer in a browser; the viewer's iOS and Android bundles compile.
- **iPhone, 20 December:** the official viewer passed 10 of 11 tests on the owner's iPhone in Expo Go (`docs/IPHONE_PREVIEW.md`). Found and fixed: wrong sign-in details were blamed on the connection; a scene matching two titles offered no choice. Still to do: save after the sign-in expires, and better wording than "No clothes found".
- **Not verified:** a standalone mobile build, Android or the legacy app on a device; hosted Supabase sign-in, storage and policies; building or running the container image (no Docker engine or base image here); known-vulnerability scan of dependencies and the generic Semgrep packs (both need a download); OWLv2 recall on human-labelled footage; film-to-catalogue matching on a real catalogue; CUDA.
- **Waiting for the owner**
  1. Blind review of 45 pairs: `data/review/identity-19-dec/review.html`. Rule fixed beforehand: switch to DINOv2 if it joins fewer wrong pairs and at least 90% as many right ones.
  2. A catalogue we may evaluate on: written permission for IN YOUR SHOE, or another brand with a few hundred products. The current results cannot say whether the model or the catalogue limits matching.
  3. The last iPhone test, and a Supabase staging project separate from the team's.
  4. Downloads: Trivy's vulnerability database, and a Docker engine with its base image.
  5. Approval for small additions to the shared API contract (a "still to review" count per upload, catalogue counts per filter). The pages work without them, with a few more requests.
  6. Squash merge and push.

## Owner decisions and verification · 17 December 2026

- Release only after independent audit and explicit release approval. Use a squash merge then. Leave the existing branch history intact. No push, merge, rebase or history rewrite now.
- Inspect historical Next.js output with `git ls-tree -rl f1b6980 -- apps/web/.next-ops/dev` and `git diff --stat 1b1285e^ 1b1285e -- apps/web/.next-ops`. Counted 285 generated files (100,933,516 bytes uncompressed) introduced in f1b6980 and removed from tracking in 1b1285e. Check `git ls-files apps/web/.next-ops` remains empty. Squashing keeps them out of the mainline change. It does not erase original history. Inspect historical material locally without reproducing sensitive values.
- **D12 clarified.** An Exact Match requires verified product identity in a currently valid, approved and published placement. Brand-only evidence, an object label or high similarity alone cannot establish Exact. Keep Similar Matching visible to viewers, clearly labelled separately, including when no exact product is available. Preserve this functionality during audit. Defer quality, model and threshold changes until after the website audit. Fifteen focused identification and viewer tests passed on isolated fixtures.
- **HTTP status.** In a428d4b the five detail routes use `apps/web/src/app/(item)`, outside the streaming `(site)/loading.tsx` boundary. Shared site layout and navigation progress remain. The production build on 3320 returned 404 with noindex for missing brands, episodes, products, scenes and shows under browser and Googlebot user agents. The delayed navigation indicator appeared and cleared in browser testing. An existing brand initially returned 500 during cold startup with stale response fields, then returned 200 after cache refresh. Recheck cold starts from a clean build in the audit.
- **Personal account.** Use http://127.0.0.1:3321/preview and the one-time personal account form. Owner chooses a fresh QA email and unique password privately. Sign in at http://127.0.0.1:3321/sign-in. Local administrator plus ownership of a test brand and production. No Terminal or shared signup. The browser setup shipped locally in cecc5f9. Additional working-tree checks restrict the resolved QA path and serialize creation. A disposable test confirmed exactly one admin and two owner memberships from two simultaneous submissions. Three isolation tests passed. The owner still completes the form privately. Test on QA only. The QA signing key was separated from the review pilot on 17 Dec. Do not copy it back or expose either stack outside loopback.
- **Running configuration.** Review build 3320 and API 8320 use ~/Projects/ss-pilot. Treat that pilot as read-only. Real registration can contact hosted Auth. QA dev 3321 and API 8321 use ~/Projects/ss-pilot-qa with local login and a separate worker. Use /ready on each API. Keep QA development and review production cookie names distinct. Do not run live signup as an audit check.
- **Next owner of work.** Independent Codex audit only. Report findings before making further changes. No release action is authorized.


**This is the single source of truth.** Updated 17 Dec 2026 by the main session, which now owns all SceneSeen work (the FiftyOne/Brands side session handed over and stopped).

- **Where the work lives**
  - Worktree: `~/.codex/worktrees/shady-website/SceneSeen`, branch `shady-website`. Work is committed locally in separate, tested commits (see *Local commits*). **Nothing is pushed**: no push until the Codex audit is done and the user approves the release.
  - Detailed sources: `docs/UX_AUDIT_2026-12-16.md` (UX audit), `~/Projects/ss-fiftyone/HANDOFF.md` (Brands and AI handoff, with addenda A–F; a copy sits in `~/Desktop/AI-Projects/sceneseen-brands-redesign/` with the design references), `~/Projects/ss-fiftyone/FINDINGS.md` (AI evaluation).

## Ground rules (binding)

- **Git:** never commit, push or merge to `main`. Local commits on `shady-website` are allowed after each feature is tested (user, 17 Dec). No push or merge until the Codex audit is done and the user approves. Check the branch before every commit.
- **Shared things stay unchanged without approval:** Supabase (data, schema, policies, auth settings), storage, the phone app and teammates' work.
- **Shared API contract** (`packages/api-client`, `docs/openapi.json`):
  - Changes are additive only, and only with approval.
  - Check the phone app type-checks against every change.
- **Data:** use isolated local data (`~/Projects/ss-pilot-qa`) for write tests. The review pilot (`~/Projects/ss-pilot`) stays read-only.
- **Secrets:** never print or commit them. Never show `demo_accounts.json` or the phone `.env`.
- **AI evidence:** AI-made verdicts are not ground truth. Change models or thresholds only after blind human review against rules fixed in advance.
- **Brand truth:**
  - Show only statuses backed by real data, and never invent partnerships or appearances.
  - AI "Similar" is always labelled and kept apart from verified on-screen appearances.
  - Demo brands appear only in demo mode.
- **Design:**
  - Preserve the landing page, logo and dark identity, with gold `#f2b544` replacing the cyan in references.
  - No generic dashboards.
  - Workspaces are English (Arabic later); public pages are bilingual.

## Decisions already made (do not re-ask)

| # | Decision | Source |
|---|---|---|
| D1 | One account system; workspaces come from organisation memberships, not account types | user, 17 Dec |
| D2 | Operator and Verifier stay internal roles, invisible to normal users | user, 17 Dec |
| D3 | Admin access is clearly marked; admin actions are recorded | user, 17 Dec |
| D4 | Profile pictures are local first; shared DB or storage changes are coordinated with teammates | user, 17 Dec |
| D5 | Shared API additions are approved locally if the phone app stays compatible; don't push yet | user, 17 Dec |
| D6 | Follow Prototype B (organise each space around the person's job) plus the user's 3 design references | user, 17 Dec |
| D7 | Personal all-access admin account on the local QA environment only | user, 17 Dec |
| D8 | Brands rules 1–5: catalogue photos as hero, every eligible brand discoverable, confirmed appearances shown, AI Similar optional and separate, Demo only in demo mode | user, 17 Dec |
| D9 | One main session from now on; website UI/UX and auth first, then AI | user, 17 Dec |
| D10 | Keep the strict, labelled "Similar style on screen" section on brand profiles | user, 17 Dec (accepted recommendation) |
| D11 | The Similar badge stays teal; gold always means a person confirmed it | user, 17 Dec |
| D12 | Only verified product identities are Exact. Viewer-facing Similar Matching remains available. Improve quality after audit | user, 17 Dec |
| D13 | Adopt the passed thresholds (0.40→0.30, 0.50→0.40) plus rule A on a local branch (AI phase) | user, 17 Dec |
| D14 | Prototype B assumptions accepted: brand preview before approval, rights tick at upload, one sign-up with "what brings you here" | user, 17 Dec |
| D15 | Stop the Brands preview and review3 server; FiftyOne (5151) may stay | user, 17 Dec |
| D16 | Keep one side rail in every workspace; episode screens get the reference's top area (title, breadcrumb) | user, 17 Dec |
| D17 | IN YOUR SHOE: permission is not confirmed. Its use for evaluation is **paused** until authorisation is established | user, 17 Dec |
| D18 | Separate local commits on `shady-website` after each tested feature; no push or merge yet | user, 17 Dec |
| D19 | The size rule applies only to objects the lower thresholds let in; small watches, jewellery, glasses and bags shown before stay. Viewer scan thresholds stay unchanged until validated separately | user, 19 Dec |

## Status by workstream

### 1. Unified accounts and workspace permissions: **done, committed locally**

- **Backend**
  - Permissions were already enforced server-side (`backend/auth.py`: platform role plus org memberships; other organisations' data returns 404).
  - Added:
    - `PUT/DELETE /me/avatar`: private storage `private/avatars/{user}.jpg` with signed links; no schema change.
    - `Me.avatar_url`.
    - `audit()` marks `as_admin` when an admin acts in an organisation they don't belong to.
- **Web**
  - One `AccountMenu` (avatar, spaces, admin marker) in the public header at every width and in every workspace rail.
  - Signed-out header shows Sign in / Join.
  - "Admin view" bar in workspaces opened through the admin role.
  - Photo upload on the Account page.
- **Tests:** `tests/platform/test_accounts.py` (3 tests).
- **Open:** a profile picture on Supabase needs a storage decision with teammates (D4).

### 2. Personal all-access account: **QA browser setup**

- **Setup** via the personal account section at http://127.0.0.1:3321/preview. Choose private QA credentials there.
- **What it creates:** an admin account that owns a local test brand and a local test production.
- **QA site:** `SCENESEEN_VAR=~/Projects/ss-pilot-qa API_PORT=8321 WEB_PORT=3321 SCENESEEN_LIVE_AUTH=0 SCENESEEN_DEV=1 SCENESEEN_WORKER=1 NEXT_DIST=.next-qa scripts/website-preview.sh`, then sign in at http://127.0.0.1:3321/sign-in.
- **Data:** moved from the temporary folder to `~/Projects/ss-pilot-qa`; the missing Postgres folders were repaired.
- **Worker:** the AI worker now runs with the site (`SCENESEEN_WORKER=1`), so uploads are analysed.

### 3. Brand workspace (Prototype B): **done, committed locally**

- **Home:** "Screen credits":
  - the headline total on screen
  - the longest credit on the real frame with a gold box and an episode runtime strip
  - a row for every scene, each opening details
  - "Recommended, not on screen" (Similar)
  - catalogue status at the bottom
- **Menu:** Screen credits · Performance (the report, renamed, links to Detailed analytics) · Catalogue (with Import) · Brand settings · Members.
- **Fixes:** a person with one brand skips the picker; home and Performance both use 30 days.
- **API:** brand placements gained optional `spans, duration, first_seen, frame_url, crop_url, box`.

### 4. Public Brands Directory and Brand Profile: **done, committed locally**

- **What's built:** see HANDOFF §3. Real catalogue hero, status from real data (partner / catalogue / demo), a "Seen on screen" filter, a shoppable collection and a strict "Similar style on screen" section (≥ 0.55).
- **API:** `BrandSummary`, `BrandMoment`, extended `BrandDetail`; `SearchResult.brands: BrandSummary[]`.
- **Phone app:** compatibility checked; its sources type-check against the new client.
- **Not verified yet:**
  - the Arabic layout
  - `/brands/<unknown>` returns 404 in a production build
  - clicking Save or Visit store (both write data, so they need the QA copy)
- **Done (17 Dec):** "Manage this brand" link for members and admins; Arabic layout checked (RTL, no overflow; brand-written text keeps its own direction).
- Production HTTP 404 verified on 17 Dec. See the status checks above.

### 5. Production (Studio) workflow: **steps 1–4 done and committed locally**

- **Today:** a library of shows, an episode workspace (overview with screen time, scenes, review, identify, publish, QR), jobs and members.
- **Plan, from the user's Studio reference (3 screens) and Prototype B:**
  1. **Upload:** a large drop zone; *Recent uploads* with a progress bar and a Processing / Ready / Failed state per file, with Retry. Rights is one tick at upload, with details at Publish (Prototype B assumption 2, still unconfirmed).
  2. **Episode review:** the player with detection boxes; a scene timeline coloured by scene with markers for products; a *Detections* list (thumbnail, time, confidence bar, filter All / Scenes / Products) that seeks the player.
  3. **Results summary:** 4 figures (scenes, unique products, total product screen time, average confidence), a screen-time bar per product, a sortable detected-products table, and Export (CSV; PDF later).
  4. **Steps:** Upload → Analyse → Review → Publish, with the next action always obvious; advanced tools (recognition lab, QR, raw jobs) go under one *Advanced* area.
- **Done (17 Dec), step 1 of 3, Upload:** `/studio` is now *Upload a film or episode* plus *Recent uploads* (`components/work/studio/upload.tsx`).
  - The form reads title, season and episode from the file name; one rights tick records the Analyse grant; upload then starts the analysis automatically.
  - Each row shows Uploading / Processing (live progress) / Ready (scenes · objects) / Failed with Retry / Not analysed.
  - New read-only endpoint `GET /studio/uploads` (scoped to memberships; admin sees all), type `RecentUpload`, OpenAPI regenerated, `tests/platform/test_studio_uploads.py`.
  - Admins now see Production as a member does, plus one "Operator tools" link; operators keep their internal pages. Shows moved to `/studio/shows`.
  - Verified end to end on QA: Sintel trailer uploaded, analysed by the worker and shown as Ready. 500 backend and 61 web tests pass.
- **Done (17 Dec), step 2, Episode review:** a step bar (Upload → Analyse → Review → Publish) with the next action; a scene timeline coloured by scene with object markers that seek the player; the inspector under the player; a *Detections* list (Needs review / All / Identified) with an AI-confidence bar.
- **Done (17 Dec), step 3, Results:** 4 figures, screen time per object, a sortable objects table that opens Review on the chosen object, CSV/JSON export.
- **Screen time, one definition everywhere** (web, brand placements, export): each appearance counts its whole shot; overlapping or touching shots merge; gaps never count. It is an upper bound. Export gained `shots`, `screen_time_s`, `on_screen`, `ai_detection_confidence`.
- **Confidence** is shown as "% AI" with the note that it does not confirm the product or brand.
- **Robustness, tested on QA:**
  - 618 MB upload (150 Mbps re-encode of the Pexels footage): 200 in 1.5 s, checksum matches.
  - Cancel mid-upload: no video kept, no leftover part file; retry then succeeded.
  - Fake MP4: 415. **Cut-short MP4** (header 55 s, picture stops at ~25 s) used to be accepted and analysed with the last shot stretched; now refused with 422 `truncated_video` (`uploads.ends_cleanly`).
  - Replacing a video now clears the old analysis version.
  - Forced job failure (video file hidden): Recent uploads shows the failure with Retry; Retry re-ran it to done.
  - Live-action episode (Office Hour S1E2): reviewed with the keyboard, publishing right recorded on the Publish tab, published as version 1. Export matches the Results screen to the second.
  - 375 px mobile: Upload and Results have no horizontal overflow.
- **Known limits:** the live-action re-analysis found set objects (laptop, phones, lamp, bed, TV) but no clothing; detection quality is AI-phase work. A video accepted before the cut-short check stays until replaced.

### 6. Website navigation and onboarding: **done, committed locally**

- **Done:** the account menu, Sign in / Join, workspace switching.
- **Done (17 Dec):** sign-up asks "What brings you here?" (watch and shop / brand / production) and sends brands and productions to their application; a waiting brand sees a number-free preview of its space.
- **Landing entry points** already exist (the partners section and the footer link to For brands / For productions); the approved landing design is unchanged.

### 7. AI detection and matching: **evaluation done; changes waiting for decisions**

- **Results** (FINDINGS.md and HANDOFF §4):
  - The new matching model is much better: 75.8% vs 52.4% top-1 on a real catalogue.
  - **Catalogue coverage, not the model, is now the bottleneck.**
  - Round 3 of the blind human review **passed** the proposed display thresholds (0.40→0.30, 0.50→0.40) plus rule A (area ≥ 0.5%): about +37% useful objects shown, with fewer wrong ones.
- **Possible next steps (each needs approval):**
  - adopt those thresholds on a local branch
  - refresh stored recommendations to the new model
  - hide the shop button for types with no catalogue
  - clean duplicate photos
  - a "Model quality" panel in Intelligence
  - export Studio decisions as ground truth

### 8. FiftyOne evaluation: **working**

- **Where:** `~/Projects/ss-fiftyone` (its own venv, 1.1 GB), opened with `./run.sh app <dataset>`. Datasets: `sceneseen_platform`, `_candidates`, `_round2`, `_round3`.
- **Recommended role:** an internal, offline evaluation and curation tool, not part of Studio or Control.

## Open questions for the user

None at the moment. (IN YOUR SHOE → D17; commits → D18.)

## Running services

| What | Ports | Started by |
|---|---|---|
| QA website + API + AI worker (`~/Projects/ss-pilot-qa`) | 3321 / 8321 | main session |
| Review website (`~/Projects/ss-pilot`, live sign-up) | 3320 / 8320 | production build with the 404 fix, owner setup disabled |
| UX Prototype B (static) | 4190 | main session |
| FiftyOne App | 5151 | side session (kept running) |

## Local commits on `shady-website` (not pushed)

| Commit | What |
|---|---|
| 36ba6cb | API: avatars, admin audit, brand placement spans, public brand facts, recent uploads |
| ab1b792 | Web: account menu, workspace switching, profile photo, local-account script |
| 224d705 | Brand workspace (Screen credits) |
| 16f6430 | Public Brands directory and profiles |
| fdac774 | Production upload page |
| 1db9d40 | Docs: this file and the UX audit |
| d085ff7 | Production: episode journey, scene timeline, detections, results summary, one screen-time calculation |
| 5d6282f | Production: refuse cut-short videos, recover from failed analysis, publishing right in place |
| 3dbf9e8 | Docs: this file, D17–D18 |
| c494313 | Brand profile: Manage this brand |
| eedf51c | Sign-up intent step; waiting-brand preview |
| 820ab57 | Brands pages: text direction in Arabic |
| 50fd7e8 | Studio inspector at laptop widths |
| 1b1285e | Stop tracking committed Next.js dev output (`.next-ops`, from `f1b6980`); ignore all `.next-*` |
| a05e242 | `CODEX_HANDOFF.md` for the independent audit |

- **Never commit:** `apps/web/.next-qa/`, `apps/web/.next-brands/`.
- **Next step:** the independent Codex audit, using `CODEX_HANDOFF.md`. Then the owner approves the release. Then the AI phase (D12, D13).
- **Last full check (17 Dec):** production `next build` passes; 504 backend tests pass (real-AI test excluded); 61 web tests pass; `tsc` clean; the phone app type-checks against the new API client.
