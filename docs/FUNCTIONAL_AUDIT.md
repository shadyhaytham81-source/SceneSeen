# Functional audit

Started 3 Dec 2026 on `feature/integrated-platform` at `f4150da` (recovery tag `pre-rebuild-2026-12-03`). It follows hands-on testing on a physical iPhone 13 that contradicted the earlier completion report. Living document: every row is updated as work lands, with the evidence that changed it.

States: **Verified** (independently, with evidence) · **Not connected** · **Partial** · **Broken** · **Demo only** · **Missing** · **Blocked** (needs something outside the code)

## Evidence that started this audit

The API log of the iPhone session (1 Dec, 23:40–23:55) contains 73 requests from the phone. All of them succeeded: home, discover, product, episode and impressions. **There is no `POST /scans`.** The database holds 5 scans, all from automated tests. So the scanner failed on the phone before any upload. The server never saw a phone photo.

The earlier report said "not verified on a real phone". It still presented the scanner as built, and the browser tests used a fake camera, so the real failure was invisible.

## Mobile app

| Feature | State | Root cause / evidence | Fix |
|---|---|---|---|
| Real camera capture → upload | **Broken** | No request reaches the server. `SceneLens.takePhoto` does not wait for `onCameraReady`. Any exception becomes a generic "camera unavailable" message with nothing logged, and a hang leaves the screen unchanged. No device logging exists, so the failure cannot be diagnosed (`apps/mobile/src/features/lens/SceneLens.tsx`) | Readiness gate, logged stages, device diagnostics page, server-side scan trace; reproduce with the owner's phone |
| Gallery pick → upload | Unknown on device | Same code path after the pick | Same |
| Recognition result, hotspots, sheet | Partial | Works in the browser build against real API data. Never run on a device | Verify on the phone after the capture fix |
| Animations, gestures, haptics | Not verified on device | Reanimated and Gesture Handler code runs in the browser build only | Verify on the iPhone, then fix |
| Browse, discover, product, saved | Partial (works on device) | The phone loaded all of them successfully (log) | Keep |
| Arabic | Partial | Public interface and marketing pages yes (14 Dec); Privacy/Terms English until legal review; professional workspaces English only; product and episode names are English data | Arabic workspaces and a data field (later) |

## Website (public)

| Feature | State | Notes |
|---|---|---|
| Home, discover, show, episode, scene, product, QR, search | Verified in Chromium (e2e 12/12, screenshots) | Real API data |
| Scan by upload in a browser | Verified in Chromium | Real recognition |
| Saved products | Partial | Needs sign-in |

## Operator tools

| Feature | State | Root cause |
|---|---|---|
| Upload a video, analyse, review, publish | **Partial / hard to find** | It works (e2e step 2 uploads and analyses) but only inside a production organisation. The admin account belongs to none, and the navigation offers no "Upload content" entry. Episodes only: no movie or standalone kind, release date or description per episode, no resumable upload, no duplicate check |
| Processing queue | Partial | Jobs have stage and progress. No elapsed time, logs, model versions or cross-organisation view |
| Scene Explorer / review | Partial | Studio review has the video, boxes on the observed frame, split / merge / add / kind. No frame stepping, occurrence tracks or box correction |
| Brand Data Hub | **Missing** | Brands can import CSV or JSONL themselves. Nothing for operators: no sources, adapters or sync history |
| Scraping jobs | **Missing** | Scrapers exist in `scraper/` (Shopify; IN YOUR SHOE, Novencci, Y Studios) but nothing runs them from the platform |
| Product catalogue (operator) | Partial | Brand-scoped list and editor. No cross-brand search, bulk actions, export, quality checks, archive or re-embed |
| Similarity Lab | **Missing** | |
| Recognition Lab, index health | **Missing** | No way to see why a photo failed |
| System health | Partial | Admin overview has a status line |
| Easy local accounts | Partial | Random passwords in `data/platform/demo_accounts.json`. Admin is not an operator of any content |

## Backend and AI

| Feature | State | Notes |
|---|---|---|
| Upload, rights, analysis job (shots, scenes, detection, instances, crops, embeddings, reference frames, similar) | Verified on two demo videos (e2e, demo loaders) | |
| Recognition index density | **Weak** | 59 reference frames for 2 episodes (≈1 per shot). A phone photo of a later moment in a long shot may not match. Simulated photos: 79–83 % recognised, 0 % wrong scene. **Real phone photos: 0 measured** |
| Product classification "T-shirt" → shirt | Fixed 2 Dec, regression test | Older catalogue rows still carry the wrong type: an automated re-classification is needed, not a re-import |
| Similar products | Partial | OpenCLIP B/32 on product crops, type filter, cosine floor 0.55. The floor was never validated on labelled scene crops. No model comparison on this platform |
| Object identity (two jackets stay two) | Partial | Instances per track. The demo needed manual merges, so the model splits one garment into several |
| Unknown content → generic discovery | Partial | The scan returns detected items with similar products. Untested on device |

## Blocked or needs the owner

- Physical iPhone steps: owner present.
- Which brand catalogues may be scraped: owner decides; terms and robots.txt are checked per brand.
- Paid services, App Store or development build signing (Apple account): owner approval.

## Fix log

| Date | Problem (root cause) | Fix | Evidence |
|---|---|---|---|
| 3 Dec | Phone scanner silent: no readiness gate, no timeout, errors swallowed, no device logging | Ready gate, 10 s capture timeout, normalised upload, specific errors, `[scan]` trace, Diagnostics screen | jest 80; **on device: not yet** |
| 3 Dec | `POST /scans` 500 on this Mac: `~/.cache/huggingface` links to an unmounted SSD, nothing pointed at `~/.cache/sceneseen-hf` | `HF_HOME` default at start-up; model failure = 503 `ai_unavailable`; `/ready` reports the index | tests |
| 3 Dec | Recognition index 1 frame per shot | Dense 1 s index with dedup; 59 → 367 frames for the 2 demo episodes | simulated random-moment photos 96/91/84 % right, 0 wrong, 0/220 unknowns accepted |
| 3 Dec | Similar products frozen at publication | `similar.live` per request + catalogue version cache | tests: a product imported later appears, an unpublished one disappears |
| 3 Dec | Catalogue search in review lost typed text (inspector showed the previous object while the next loaded; its reset effect then fired) | Inspector waits for the clicked object (`review.tsx`) | e2e step 4 |
| 3 Dec | **Published but not scannable**: an episode became "review" (publishable) before its recognition index was built; scans right after publishing found nothing | Status "review" only after indexing; publishing refused while analysing or without an index (`analysis_running`, `index_missing`) | e2e 12/12; new regression test |
| 4 Dec | **iPhone: "API connection error" on every scan** although Safari reached the API. The phone's `[scan]` trace showed capture and resize succeed, then `upload:start` to the right address fail instantly, and the server log shows no `POST /scans` from the phone. Root cause: Expo SDK 58 replaces `fetch` with `expo/fetch`, which rejects React Native's `{uri, name, type}` file parts ("`uri` is not supported", `expo/src/winter/fetch/convertFormData.ts`). The API client reported every thrown request as "No connection". | The upload sends an `expo-file-system` `File` (a Blob). The client separates real network failures from "the request could not be sent (reason)". Scans carry an `X-Request-ID` that appears in both the trace and the server log. | API client tests (network vs request_failed); **on device: to confirm** |
| 4 Dec | **Scanner stuck after the first failure**: the failure screen offered only "Retry" (re-sends the same photo) and "Choose the show"; there was no way back to the camera. | "Scan again" (back to the live camera), retry kept as a second choice; ✕ also returns to the camera; camera and shutter reset when the app returns from the background | jest 97; **on device: to confirm** |
| 4 Dec | **Studio, Business and Control stuck on the logo** when opened at the LAN address. The Next.js dev server refuses its scripts to hosts it does not trust (only localhost by default): the page rendered on the server but never hydrated, and the sign-in form posted natively **with the password in the URL**. | `allowedDevOrigins` from the published host (`WEB_URL`); password forms are `method="post"`. All demo passwords rotated, and the leaked log lines redacted. | Browser at `http://192.168.100.5:3000` as admin: Studio, Business and Control open and survive reload. API down shows "No connection… Try again". Signed out redirects to sign-in. |
| 4 Dec | Scraper JSON-lines upload rejected ("did not return JSON") when its first key was not `product_id` (the real IN YOUR SHOE file) | Detected by parsing | regression test with the scraper's real shape |
| 4 Dec | GIF product photos refused (2 products left without an image) | GIF accepted, first frame re-encoded as JPEG | test |
| 4 Dec (afternoon) | **iPhone again "Can't reach the server"**: the phone's scan this time **reached** the server (upload fix confirmed: request `scany6o0bbnlmw`). The API then **aborted** in the GPU driver ("Unable to reach MTLCompilerService … Broken pipe", MetalPerformanceShaders assertion), and the preview script stopped every service when one stopped, so every later request found nothing listening. | Scan models run on the CPU in the API process (`SCENESEEN_DEVICE=cpu`, ≈1.3 s warm, models warmed at start). The AI worker runs separately on the GPU. The preview restarts a stopped part (at most 5 times in 10 min) and leaves the others running. | Scan over the LAN address recognised with 5 Similar; `kill -9` of the API was restarted automatically and the next scan succeeded; website and Expo untouched |
| 4 Dec | Automated scraping of Novencci and Y Studios: Cloudflare answers 429 to automated clients | Not worked around. The ingestion waits as asked (`Retry-After`), twice, then stops with the reason | logged run; the catalogue must come from an export, the brand, or the team's existing scrape |
| 4 Dec (evening) | **Unknown scene found almost nothing**: detection missed clothing in 5 of 19 frames of unseen videos (OWLv2 clothing scores sit at 0.2-0.4 against a 0.40 gate; "person" never used) and the 0.60 Similar floor, measured on catalogue-to-catalogue pairs, kept 1 of 156 judged scene-crop pairs | Clothing proposals (weak OWLv2 boxes, per-person body regions) accepted by an "is this clothing" margin of the product model; scene floor 0.40 plus colour gate and tailored-suit rule; recognition runs beside the objects with a 4 s budget; region search endpoint; new `discovery` block | `docs/EVALUATION_PLATFORM.md` "Unknown scene": visible-garment frames with a garment found 10/20 -> 19/20 (held-out), garments with a Similar 2 -> 53, p50 1.32 -> 1.45 s; agent-judged, not human-verified; tests 671 |
