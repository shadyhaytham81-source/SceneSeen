# Release audit tracking

Baseline cecc5f9, 17 December 2026. H = high, M = medium, L = low. 15 of 16 are resolved with evidence; L2 waits for the merge.

Verified again on 19 December 2026 on `codex/release-integration`. Regression tests are in `tests/platform/test_release_regressions.py` unless another file is named. Severity, reproduction and cause are in the baseline sections below.

| | Finding | Fix | Evidence | Limits |
| --- | --- | --- | --- | --- |
| ☑ H1 | A replacement can republish the previous video's analysis | ec5388e | `test_replace`: a replacement over edited, published work returns 409; timeline and public episode unchanged. | A replacement before any human work is still allowed and re-analyses. |
| ☑ H2 | A disputed draft becomes visible to a brand before publication | ec5388e | `test_private_draft`: the brand sees no row before or after the dispute; nothing Exact is public. | — |
| ☑ H3 | A substantially truncated video passes the completeness check | ec5388e, 8724626 | `test_cut`: half of a 12 s MP4 is refused with 422. `test_sound_that_outlasts_the_picture…`: the first fix wrongly refused intact MKV files with an audio tail; corrected, and cut MKVs are still refused. | Files uploaded before the check were not re-validated. |
| ☑ H4 | Screen credits can double-count product time and products | f56fad6 | `test_double`: two placements return 10 s each; the brand total is one product, 20 s. | — |
| ☑ H5 | Brand-only verification inflates confirmed product counts | f56fad6 | `test_brand_only`: zero products, zero appearances, nothing Exact. | — |
| ☑ H6 | Repository type-check fails in mobile | 5a1a164 | `pnpm typecheck` passes for all packages; `mobile/` type-checks; 172 legacy mobile tests pass. | Region picker not tried on a physical device. |
| ☑ M1 | Directory filters silently omit brands beyond the first 100 | f56fad6 | Production build against a stub API with 102 brands: all 102 listed and the partner filter finds the 102nd, in English and Arabic. `test_volume` covers the API. | The page loads every brand. Move filtering to the API before thousands of brands. |
| ☑ M2 | Confirmed products disappear from a brand profile as unrelated episodes launch | f56fad6 | `test_old`: the product stays after 40 unrelated launches. | — |
| ☑ M3 | Studio export includes objects excluded from Results | ec5388e | `test_export`: a not-commercial object is absent from the JSON export. | CSV shares the route's filter; not asserted separately. |
| ☑ M4 | Control lacks a complete record of administrator edits | ec5388e | `test_permissions`: an administrator's rights grant and scene rename are both logged with `as_admin`; an outsider gets 404. | — |
| ☑ M5 | An older API response can break updated brand pages | f56fad6 | Same stub, sending the old payload without the newer fields: directory and profile return 200 in English and Arabic, no server error. | — |
| ☑ M6 | Business can attribute an old Exact impression to Similar | f56fad6 | `test_only_recorded_similar_impressions_count_as_similar` (added 19 December). | — |
| ☑ M7 | The committed QA account setup lacks safeguards present locally | 01d4053 | `test_local_account.py` refuses other folders, an external database and live sign-in. Two simultaneous requests on a scratch database created exactly one account. | A crash between the database commit and the marker file was not simulated. |
| ☑ M8 | The serial production test stops at Studio before upload | 528fffc | `E2E_BUILD=1 E2E_VIEWER=1 python scripts/e2e.py`: 13 of 13 passed on a production build with real AI models and the Expo viewer (web). | Expo ran in a browser, not on a phone. |
| ☑ L1 | An earlier signup choice redirects a later sign-in | f56fad6 and the 19 December follow-up | The first fix left one case: an account awaiting e-mail confirmation redirected the next person on that browser. The choice now belongs to one account (`signup-intent.test.ts`, 3 tests). | Tested as a unit, not with a real confirmation e-mail. |
| ☐ L2 | Historical build output needs release hygiene | 1b1285e | No `.next` file is tracked. Gitleaks on the branch history: 8 hits, all Next development keys in that old build output, plus 1 false positive. | **Partly open.** The files remain in branch history. Use a squash merge, with the owner's approval. |

## Baseline reproduction, causes and acceptance tests

## High severity · release blockers

### H1 · A replacement can republish the previous video's analysis

**Reproduced.** In a disposable episode with a 40-second timeline, I corrected the boundaries, renamed a scene, published, and supplied a two-second replacement. The upload returned 200. Studio reported duration 2 with corrected scenes ending at 10, 30 and 40 seconds, retaining the previous title. The public episode and a second publish both returned 200. This is more than a stale progress label. A production could approve scene data belonging to a different cut.

**Cause.** `backend/services/uploads.py:95–130` checks edited objects and resets the analysis version, but only moves review status to draft. `backend/services/instances.py:47–54` tracks human work on objects and placements, excluding scene edits. `backend/routes/studio.py:334–359,365–405` still returns old rows. `backend/services/publishing.py:106–130` relies on status and existing index rows. `backend/services/tasks.py:171–174` can reuse previous corrections.

**Release test.** Refuse replacement of published or manually edited cuts, or create a new revision with explicit migration of human work. Bind timeline, thumbnails, recognition index and publication to the same media revision. Until new analysis completes, prevent publication of results from the prior file. Verify failure, retry, QR and rollback as well. Coordinate with Studio, recognition and the database owner if adding revision metadata.

### H2 · A disputed draft becomes visible to a brand before publication

**Reproduced with two synthetic organisations.** An already published episode had a later product identification approved internally without republishing it. The brand's placement list contained zero rows. After the production disputed that identification, the same brand received one row including timing. The public episode still contained zero Exact products. The test established disclosure of an unpublished association and timing. Access to an actual private image was not tested.

**Cause.** `backend/routes/brands.py:367–392` admits disputed rows even when they are absent from the current public placement set, then generates timing and possible media fields. `backend/services/publishing.py:36–47,147–159` evaluates current approved identities. The distinction between previously shown and never published is lost.

**Release test.** Define the history a brand may see. Require evidence that the association was published to that brand before showing dispute history. Limit returned fields to approved historical material. Test never-published, previously published, withdrawn, revoked, expired and changed placements separately. Coordinate the brand and production disclosure policy with the API owner. Retain legitimate dispute handling.

### H3 · A substantially truncated video passes the completeness check

**Reproduced.** I generated a 12-second fast-start MP4 test pattern with a long keyframe interval and retained half of its bytes. The header still reported 12 seconds. The last decoded frame was at 5.76 seconds. The completeness check returned true and Studio accepted it with HTTP 200. The existing six-second, short-keyframe test passed independently.

**Cause.** `backend/services/uploads.py:49–64,109–119` accepts any frame returned by an interval seek. Seeking can land at an earlier keyframe. The check does not compare the last decoded timestamp with the expected end, and an unavailable or timed-out probe is treated as success. Identical existing uploads return early.

**Release test.** Verify real end-of-video coverage against the video stream's timeline, respecting start offsets, frame rate and legitimate audio tails. Treat an inconclusive probe as pending or retryable before analysis or publication. Revalidate legacy files with no integrity result. Test long and short keyframe spacing, variable frame rates, cancellation and a missing probe.

### H4 · Screen credits can double-count product time and products

**Reproduced.** The same product had two approved placements in one episode, spanning 0–10 and 10–20 seconds. Each placement returned 20 observed seconds. The Business calculation sums those values to 40 seconds and counts two products. The public brand measure reported one product and 20 seconds. The Business number is derived from the actual component formula, not a screenshot of an affected customer.

**Cause.** `backend/services/analytics.py:41–68` aggregates by product and episode. `backend/routes/brands.py:376–392` repeats the aggregate on each placement. `apps/web/src/components/work/brand/credits.tsx:17,57–72` prefers the aggregate and sums it again.

**Release test.** Compute each placement's time from its own spans. For brand elapsed screen time, union intervals within each episode, then add the episode totals. Count distinct non-null product identities. Label cumulative product-seconds separately if wanted. Reconcile overlapping, disjoint and simultaneous-product examples across Business, public profiles and exports. Agree on the metric with the reporting and API owners.

### H5 · Brand-only verification inflates confirmed product counts

**Reproduced.** A verified brand without a product generated zero Exact objects, zero product appearances and a public brand summary of one product, one episode and 10 seconds. The viewer Exact payload properly withheld the product. The summary contradicts it.

**Cause.** `backend/services/analytics.py:44–68` retains a group with a null product ID. `backend/routes/public.py:255–261` counts that ID in a set. `apps/web/src/components/work/brand/credits.tsx:57–72` counts approvals, and `apps/web/src/components/work/studio/summary.tsx:48–65` calls approved placements identified products even when only the brand is known.

**Release test.** Keep brand-only time as a distinct fact. Count products only with verified product IDs. Test brand-only, multiple appearances of one product and mixed placements. Preserve teal Similar recommendations for viewers, including cases with no Exact product. No model or threshold change is needed to correct these counts.

### H6 · Repository type-check fails in mobile

**Reproduced on both the candidate and integrated baseline.** `pnpm typecheck` exits 2. TypeScript reports TS2322 at `apps/mobile/src/features/lens/RegionPicker.tsx:43`. React Native 0.88.1 accepts auto or pointer for the typed cursor. The component specifies crosshair. The same mobile file on `ecb402d` with that baseline's API client fails identically using the same installed dependencies. There was no mobile source diff between the two revisions. All 172 mobile Jest tests passed.

**Release test.** The mobile owner should supply a platform-specific web style or a supported native value, then run the full workspace type-check and device selection checks. `.github/workflows/ci.yml:26–29` runs the failing command before tests and build. This is a reproducible local CI gate failure. No hosted CI run was triggered.


## Medium severity

### M1 · Directory filters silently omit brands beyond the first 100

**Reproduced at API level and traced through the page.** With 102 brands the response had total 102, 100 items and omitted the existing fixture brand. `apps/web/src/app/(site)/brands/page.tsx:23–36` uses that page for local filters. `backend/routes/public.py:263–275` limits the response. A brand can exist by direct link or search and still be missing under its directory letter. Apply filtering before pagination and expose navigation with the actual result count. Test the last brand in English and Arabic.

### M2 · Confirmed products disappear from a brand profile as unrelated episodes launch

**Reproduced.** After publishing 40 unrelated episodes, the brand still had one confirmed product, one episode and ten seconds, but zero appearances. `backend/routes/public.py:280–302` searches only the latest 40 live episodes globally before limiting Exact and Similar examples to 12 and 8. `apps/web/src/app/(item)/brands/[slug]/page.tsx:24–29,95–110` derives the displayed collection from these examples. Select qualifying brand episodes before limiting, expose more results and distinguish highlights from a complete collection. Test old titles alongside new releases and recheck rights on each result.

### M3 · Studio export includes objects excluded from Results

**Reproduced.** A review marked `not_commercial` produced a JSON row with ten seconds. `backend/routes/studio.py:738–761` excludes only removed objects. `apps/web/src/lib/work/screen-time.ts:3–6,30–47` counts suggested and confirmed objects. See also `apps/web/src/components/work/studio/summary.tsx:45–52,152`. A customer summing this export can exceed Results even when individual durations are correct. Agree whether this is a review archive or a commercial results export. Label the scope and provide identical Results filters in both CSV and JSON. Retest excluded rows, repeated shots, gaps and overlaps. The exclusion mismatch was independently demonstrated on JSON.

### M4 · Control lacks a complete record of administrator edits

**Fixture plus code review.** An administrator outside the production granted rights and requested a scene title change. Only the rights grant appeared with `as_admin=true`. The rename handler commits without recording the action at `backend/routes/studio.py:350–359`. Also inspect the organisation context on cancellation and QR operations around lines 316 and 716, since `backend/services/common.py:33–40` depends on that context. Record actor, affected organisation, action and object in the same transaction. Verify a successful rename by readback and compare ordinary member, external admin and rejected cases. The missing trail does not establish unauthorised edit access.

### M5 · An older API response can break updated brand pages

**Compatibility risk identified in source.** Compare `packages/api-client/src/types.ts:11–26,55,93` with `ecb402d`. The older brand payload lacks required summary and moment fields. `apps/web/src/app/(site)/brands/page.tsx:16–30` reads `on_screen.products` and `apps/web/src/app/(item)/brands/[slug]/page.tsx:24–29` maps appearances. An older server or cached payload can supply undefined there. Aligned builds returned 200. I could not establish the cause of the previous 500. Deploy the compatible API first, invalidate old entries and test cached legacy responses. Represent unavailable facts explicitly without inventing zero metrics. Coordinate changes to shared client types with mobile.

### M6 · Business can attribute an old Exact impression to Similar

**Source finding.** `apps/web/src/components/work/brand/credits.tsx:145–152` treats any impressed product without a current credit as Similar. `backend/services/analytics.py:86–100` combines labels per product and splits only the aggregate. An Exact-only product whose credit was withdrawn can therefore appear in the Similar list. Return per-product label counts and require a recorded Similar impression. Check mixed histories, revocation and different date ranges. Also check the episode scan query at lines 80–85 against the published snapshot because approval alone can precede publication. These are analytics risks, with no demonstrated viewer mislabelling.

### M7 · The committed QA account setup lacks safeguards present locally

**Source comparison.** `scripts/local_account.py:31–45,72–84` in the working tree validates the QA directory more strictly and serializes browser creation. HEAD uses a substring path check and a separate existing-account check without the same lock. A fresh clone would lose the stronger checks. Two simultaneous attempts or an incorrectly named data folder are concrete regression cases. Review the uncommitted script before packaging. Test concurrent submissions, existing users, symlinks and failure between database commit and marker write in disposable QA. Keep the update-capable CLI separate from one-time browser creation. The actual owner's setup was left untouched.

### M8 · The serial production test stops at Studio before upload

**Reproduced.** The production Playwright run passed three tests, failed one and skipped the eight dependent tests. At `apps/web/e2e/graduation.spec.ts:75–76` it visits /studio and waits 15 seconds for New show. The captured page showed Upload a film or episode and a Shows link to /studio/shows. The button belongs to `apps/web/src/components/work/studio/shows.tsx:20,51–67`. This failure establishes an obsolete navigation step. It does not establish a broken uploader. Follow Shows through the visible navigation in the test, then run all 12 scenarios on fresh data. Until then, require fresh end-to-end evidence before signing off Studio. No test was edited to force a passing result.

## Low severity

### L1 · An earlier signup choice redirects a later sign-in

**Reproduced in an isolated browser.** Choosing brand registration at /register?next=/brands correctly reached /brands. After logout an ordinary sign-in unexpectedly reached /for-brands#apply. `apps/web/src/components/site/auth-form.tsx:37–40,67–75` can leave the saved intent behind when an explicit destination wins. Consume it once on successful completion regardless of destination. Clear it on logout and test another user on the same browser. The destinations inspected were internal.

### L2 · Historical build output needs release hygiene

**Git inspection.** Commit `f1b6980` included 285 generated files under `apps/web/.next-ops/dev/` totalling 100,933,516 bytes. Commit `1b1285e` removed them from tracking. Zero remain tracked there. The 73 tracked files reviewed by inventory under reports, research and ground_truth total 801,001 bytes, largest 65,710 bytes. Check distribution rights, private examples and generated content before release. Size checks cannot certify absence of secrets. Inspect the final staged tree and use a squash merge only after explicit approval. Preserve history. Squashing does not erase the original branch's objects.

