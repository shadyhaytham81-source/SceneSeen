# Acceptance run, 4 Dec 2026 (independent QA, UI only)

Two sessions. Session 1 stopped when the stack went down (the coordinator restarted it on purpose). Session 2 ran on the LAN host `http://192.168.100.5:3000` after fixes F1, F2 and F4. Clock note: screenshots and `run.log` use UTC (local = UTC+2).
Scripts: `apps/web/e2e/acceptance-*.mjs`. Evidence: `docs/acceptance/2026-12-04/` (PNG per step, `run.log`, `*.log`). Logins are cached per user in a scratch folder; passwords are never printed. The new brand's credentials are in `credentials.local.txt` (git-ignored).
Not run: physical iPhone steps (owner's). Nothing is marked passed for them.

## Result table

| Step | Result | Evidence (PNG in the folder) | Timing |
|---|---|---|---|
| F1 retest: site interactive on LAN host | PASS (5 form elements hydrate; was 0) | A0-hydration-lan-ip | 8 s |
| A1 Brand Data Hub, create "IN YOUR SHOE" | PASS, shown "Imported, not a partner" | A01 to A04 | 3.1 s |
| A2 Add source "JSON / JSON-lines upload" | PASS | A05, A06 | 3 s |
| F2 retest: upload `catalogue.jsonl` itself | PASS: Done, 130 found, 130 unchanged, 0 failed (original failure: A07-FAIL-jsonl-upload-rejected) | A07c-F2retest-*, A08b | queued 0, ran 23 s |
| A3 First import (JSON-array copy, session 1) | PASS: 130 new, 251 images saved, 6 failed (GIF; now fixed) | A07b-*, A08b | 5 min 09 s |
| A4 Robots notes | PASS: log line "https://cdn.shopify.com: robots.txt read" | A08b | |
| A5 After F4: images and embeddings | PASS: Products 130, Images 257, Ready for visual search 257, image errors 0; API: 130 published, 130 embedding ready, 0 without image, 0 bad links | A04, A08c-F2retest-final, API read-back | |
| A6 Publication rule (image and valid link) | PASS for the positive case: all 130 have image and link and are Published. NOT TESTED: a product without image or link staying unpublished. I did not click Publish: all 130 were already Published when I looked (policy or the coordinator did it; I did not find out which) | A11-catalogue-any | |
| A7 Global catalogue: images and links | PASS on a sample: 3 product images load (HTTP 200, image/jpeg); product pages open with real photos; links are the stored inyourshoe.com URLs | A11, D04, D05 | |
| B1 Register account, apply as "Studio Kanaba" | PASS | B01 to B04 | register 2.8 s, apply 4.0 s |
| B2 Pending brand sees only the waiting page | PASS: /business, /business/catalogue, /business/analytics all show "Your brand is waiting for approval"; /studio and /control say not available. API: /ops/* 403, other brand's analytics and products 404 | B05-pending-*, B-pending-api-refusals.log | |
| B3 Admin approves in Control, Applications | PASS | B06 to B08 | 5.2 s |
| B4 Approved brand sees only its own workspace | PASS: /business lists only Studio Kanaba; IN YOUR SHOE analytics UI shows "No such brand."; API 404 | D09, B-brand-cross-brand-refusals.log | |
| B5 Business wizard: CSV with 4 products + photos by SKU | PASS: 4 created, 4 photos matched by SKU, all 4 Published, embedding ready, validation valid, brand policy published automatically | B10 to B14 | CSV 5 s, photos 12 s |
| C1 Upload Content, new series, S1 E1, EN + AR title, rights grant, file | PASS (the_office_hour_e1.mp4, 18.7 MB, 0:55) | C01 to C06 | upload about 2 s |
| C2 Process video, watch queue | PASS: Reading, Grouping scenes 43 %, Looking for objects 74 %, Saving 97 %, Done | C08-*, C09, C10-queue-logs | 29 to 32 s |
| C3 Scene Explorer | PASS with finding G1: 2 scenes, 10 objects, all "Suggested"; boxes only at observed times | C11 to C13 | |
| C4 Similar products for a clothing object | **NOT ACHIEVED** (G1, G2) | C15b, C27, C28b | |
| C5 Exact (only if evidence) | None identified (no evidence); left none, as briefed | C19 | |
| C6 Publish | PASS: needed a Publish rights grant first; v1 published, then v2 after confirming objects | C16 to C21 | 6 s |
| C7 Recognition Lab, frame of new video (t = 40.4 s, random) | PASS: Recognised, The Office Hour scene 2 at 0:39, cosine 0.975, 641 matched points, next best 7 | C23-recognition-office-frame | UI 2.6 s |
| C8 Recognition Lab, frame of sintel_trailer (unrelated) | PASS: Unknown, top 4 points, no scene | C23-recognition-sintel-frame | UI 2.6 s; server embed 109 ms, search 8.2 ms |
| C9 Index health for the new episode | PASS: 53 frames, 1.05 s per frame, largest gap 3.26 s, Current, no problems. Note: one older indexing job shows failed ("couldn't connect to huggingface.co") | C22 | |
| D1 /scan at 390x844, new-video frame | PASS for recognition: "This looks like The Office Hour, S1 E1: Episode 1, scene 2". FAIL for objects and Similar: "No items in this scene yet" (G1, G2) | D02-scan-result-office, D03-* | 5.6 s |
| D2 Unrelated frame at /scan | PASS: "We don't know this scene yet", manual picker offered | D02-scan-result-sintel-unrelated | 5.6 s |
| D3 Product page, Save (viewer), Shop redirect | PASS on Kanaba and IN YOUR SHOE products: real photos, Save shows "Saved", /r/ answers 302 to the stored link plus `utm_source=sceneseen&utm_medium=web`: `https://example.com/kanaba/field-jacket?...` and `https://inyourshoe.com/products/brown-basic-boxy-tee?...`. The redirect was read with redirects off: no store site was contacted. Reached from the brand pages, NOT from a Similar scan result (none existed) | D04 to D06 | |
| D4 Analytics per brand | PASS for what I produced: Kanaba and IN YOUR SHOE each show views 1, saves 1, store clicks 1, for their own product only. Impressions 0 and recommendations 0: no scan produced a recommendation for them, and brand-page cards did not count as impressions (G3) | D07, D08, D-analytics-api-readback.log | |
| D5 Kanaba cannot open IN YOUR SHOE analytics | PASS ("No such brand.", API 404) | D09 | |
| E1 New product after processing, no reprocessing | PARTIAL. Added "Kanaba Round Frames" (category Eyewear): type unknown, excluded from matching. After a CSV update to "Sunglasses" it became type eyewear, embedded, and appears at once in "More like this" of the Red-lens sunglasses page (E-redlens-sunglasses-after-kanaba-added). It did NOT appear in the scene's Similar (none shown, G2): in Similarity Lab it scored 0.495 for the Eyeglasses object, below the 0.60 floor | E-*, C28b-similarity-lowfloor-Eyeglasses | |
| E2 Unpublish removes it from consumer results | PASS: after Unpublish (Control, Product Catalogue) it left "More like this" (E-redlens-sunglasses-after-unpublish); public product API and /r/ redirect return 404; search finds nothing. Left unpublished | E03, E-redlens-* | 3 s |
| F Persistence | NOT RUN (see list) | | |
| Physical iPhone steps | NOT RUN (owner) | | |

## Findings still open (observed, no guesses about code)

**G1. The Office Hour shows nothing to viewers.** Analysis found 10 objects: 3 smartphones, laptop, sofa, eyeglasses, television, bed, 2 lamps. No garment was detected although a woman in a blazer is on screen. The "Sofa" crop shows a phone in a yellow case. After I confirmed all 10 and re-published (v2), the public scene API has `objects: []` for both scenes and /scan says "No items in this scene yet". Scene recognition itself works. For the owner's iPhone test the expected "objects, Similar products with images" step cannot happen with this video and these catalogues.

**G2. Similar returned 0 for every Office Hour object**, including a Jacket object I drew by hand over the blazer (Studio, Object Review, "Add object"; box 38/36/64/78, labelled "added by hand, QA"; this is an extra object I added to the episode and it is part of published v2). Refresh similar products job result: `{'similar': 0}` three times. Similarity Lab with floor 0.05: the blazer's best match is 0.338 (Leather biker jacket, Demo Atelier) against the 0.60 floor of the active model. Eyeglasses: best 0.572 (Red-lens sunglasses). So the floor excludes everything; nothing in the catalogues looks like the video's items. The Cairo Hour shows 0 Similar in all its scenes too (it has Exact only).

**G3. Impressions are not counted from brand pages.** I opened both brand pages on a 390x844 viewport for 2.5 s with product cards visible: impressions 0 for both brands. Possibly only counted on scan results; not confirmed.

**G4 (minor). Category text "Eyewear" gives unknown_type**; "Sunglasses" gives eyewear. A brand that writes "Eyewear" gets its product left out of matching without an obvious message beyond the "Unknown type" warning.

**G5 (minor). "Duplicate" warning on Kanaba Round Sunglasses**, same photo as an existing demo sunglasses image (Pexels stock file reused). Expected for stock photos.

**G6 (minor). The sign-in endpoint rate-limits after about 10 sign-ins in a few minutes** ("Too many requests"). I cached sessions after that.

**G7 (minor). The rights grant text says "on 2026-12-03"** while local date was 4 Dec (UTC date at 22:4x). Time zone presentation.

**G8 (note). An older indexing job is shown failed** (no route to huggingface.co, 11 h ago). Models load from cache now: recognition works.

**Corrected earlier findings.** F1 (LAN host did not hydrate) fixed. F2 (JSON-lines rejected) fixed: 130 unchanged. F4 (GIF) fixed: 6 images saved. F3 (waiting for review): not reproduced, all 130 Published.

## Re-run after a restart (F)
IN YOUR SHOE: 130 products, all Published, embeddings ready, source and 3+ runs listed. Studio Kanaba: approved, 5 products (4 Published, Round Sunglasses Unpublished), saves and clicks counts (1 and 1 each). The Office Hour: episode, 2 scenes, 11 objects, v2 published, 53-frame index "Current", Recognition Lab still recognises `office_frame_input.jpg` (expected scene 2 at about 0:39), sintel frame still Unknown. Viewer's saved list still has both products. The uploaded video file and its sha256 (a repeat upload should be refused as a duplicate). Sign-in sessions after restart.

## Coordinator follow-up (4 Dec, after this run)

| Finding | Root cause | Fix | Now |
|---|---|---|---|
| G1: The Office Hour showed no objects to viewers | Viewer responses dropped every object with no Exact and no Similar product, including objects a person had confirmed | Confirmed objects stay visible ("no close match yet"); unconfirmed machine guesses with nothing are still hidden | 11 objects visible (republished v3) |
| Cairo Hour had 0 Similar after the model switch | Its object vectors were from ViT-B/32 and the catalogue's from FashionCLIP: same length, different space, compared silently | Mismatched vectors are never compared; the worker re-describes such episodes on its own, and that invalidates the live Similar cache | Similar from **IN YOUR SHOE and Studio Kanaba (imported today) on an episode processed 1 Dec, with no reprocessing** |
| G2: Office Hour has no Similar | Honest: phones, laptop and a blazer vs streetwear catalogues; the best blazer score is 0.338 against a 0.60 floor. The detector also missed the blazer (a detection limit) | Floor not lowered | Recognised; objects shown without products |
| G3: impressions 0 from brand pages | Brand pages do not report impressions (scene and scan views do) | Open | |

Use **The Cairo Hour** for the iPhone test: it is recognised and has products from the new catalogues.
