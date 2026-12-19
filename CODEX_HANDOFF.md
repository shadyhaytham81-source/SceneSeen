# Codex handoff: independent audit of `shady-website`

## Owner decisions and verification · 17 December 2026

- Release only after independent audit and explicit release approval. Use a squash merge then. Leave the existing branch history intact. No push, merge, rebase or history rewrite now.
- Inspect historical Next.js output with `git ls-tree -rl f1b6980 -- apps/web/.next-ops/dev` and `git diff --stat 1b1285e^ 1b1285e -- apps/web/.next-ops`. Counted 285 generated files (100,933,516 bytes uncompressed) introduced in f1b6980 and removed from tracking in 1b1285e. Check `git ls-files apps/web/.next-ops` remains empty. Squashing keeps them out of the mainline change. It does not erase original history. Inspect historical material locally without reproducing sensitive values.
- **D12 clarified.** An Exact Match requires verified product identity in a currently valid, approved and published placement. Brand-only evidence, an object label or high similarity alone cannot establish Exact. Keep Similar Matching visible to viewers, clearly labelled separately, including when no exact product is available. Preserve this functionality during audit. Defer quality, model and threshold changes until after the website audit. Fifteen focused identification and viewer tests passed on isolated fixtures.
- **HTTP status.** In a428d4b the five detail routes use `apps/web/src/app/(item)`, outside the streaming `(site)/loading.tsx` boundary. Shared site layout and navigation progress remain. The production build on 3320 returned 404 with noindex for missing brands, episodes, products, scenes and shows under browser and Googlebot user agents. The delayed navigation indicator appeared and cleared in browser testing. An existing brand initially returned 500 during cold startup with stale response fields, then returned 200 after cache refresh. Recheck cold starts from a clean build in the audit.
- **Personal account.** Use http://127.0.0.1:3321/preview and the one-time personal account form. Owner chooses a fresh QA email and unique password privately. Sign in at http://127.0.0.1:3321/sign-in. Local administrator plus ownership of a test brand and production. No Terminal or shared signup. The browser setup shipped locally in cecc5f9. Additional working-tree checks restrict the resolved QA path and serialize creation. A disposable test confirmed exactly one admin and two owner memberships from two simultaneous submissions. Three isolation tests passed. The owner still completes the form privately. Test on QA only. The QA signing key was separated from the review pilot on 17 Dec. Do not copy it back or expose either stack outside loopback.
- **Running configuration.** Review build 3320 and API 8320 use ~/Projects/ss-pilot. Treat that pilot as read-only. Real registration can contact hosted Auth. QA dev 3321 and API 8321 use ~/Projects/ss-pilot-qa with local login and a separate worker. Use /ready on each API. Keep QA development and review production cookie names distinct. Do not run live signup as an audit check.
- **Next owner of work.** Independent Codex audit only. Report findings before making further changes. No release action is authorized.


**Prepared 17 Dec 2026 by the main Claude Code session.** This branch is the release candidate for "one website, one login": the public site, the account system, the Brand workspace and the Production (Studio) workspace. **Nothing is pushed.** It goes to GitHub only after your audit and the owner's approval.

Project status, decisions D1–D18 and history live in `docs/PROJECT_STATUS.md`, the single source of truth. Read it first. This file covers only what you need for the audit.

---

## 1. Rules for the audit (binding)

- **Read and test only.** Don't push, merge, rebase or force anything, and don't touch `main`. Don't commit unless the owner asks you to.
- **Shared systems are off limits:**
  - Don't change the team's Supabase project, its settings, policies or data.
  - Don't point the platform ORM at it.
  - Don't run sign-up automation against the live configuration.
- **Secrets:**
  - Never open, print or copy `demo_accounts.json` (in `~/Projects/ss-pilot/` and `data/platform/`) or any `.env*` file.
  - Never put secrets in your report.
- **Data:**
  - Write tests use the isolated QA data folder `~/Projects/ss-pilot-qa` (ports 3321 web / 8321 API).
  - The pilot folder `~/Projects/ss-pilot` is read-only.
- **Video:**
  - Use only authorised footage: `data/acceptance/the_office_hour_e1.mp4` (Pexels licence), `data/synthetic/synthetic_tos.mp4` (Tears of Steel, CC-BY) and the Sintel trailer (CC-BY).
  - The other clips in `data/videos` are copyrighted. Don't use them.
- **AI evidence:**
  - AI-generated labels (including the 316 Claude verdicts) are not ground truth.
  - Don't propose model or threshold changes based only on them.
  - IN YOUR SHOE data is paused for evaluation until authorisation is confirmed (D17).
- **Disk:** about 13 GB free. Delete any build output you create (see §3).

## 2. What is on the branch

- **Branch:** `shady-website`, worktree `~/.codex/worktrees/shady-website/SceneSeen`.
- **Base:** at the original handoff it was 70 commits ahead of `origin/main` (merge base `69a77d2`). About 30 of those are earlier work (operator workspaces, ingestion, mobile fixes, website preview). The last 14 are this round:

| Commit | What |
|---|---|
| 36ba6cb | API: profile pictures, admin-action audit, brand placement spans, public brand facts, `GET /studio/uploads` |
| ab1b792 | Web: one account menu, workspace switching, profile photo, `scripts/local-account.sh` |
| 224d705 | Brand workspace: Screen credits, Performance, Catalogue import |
| 16f6430 | Public Brands directory and brand profiles |
| fdac774 | Production: upload page with Recent uploads and live analysis status |
| 1db9d40 | Docs: UX audit, PROJECT_STATUS |
| d085ff7 | Production: step bar, scene timeline, detections list, results summary; one screen-time calculation |
| 5d6282f | Production: refuse cut-short videos, clear stale analysis on replace, failed re-run with Retry, publishing right on the Publish tab |
| 3dbf9e8 | Docs: status, D17–D18 |
| c494313 | Brand profile: "Manage this brand" for members and admins |
| eedf51c | Sign-up "What brings you here?"; preview of the brand space while waiting for approval |
| 820ab57 | Brands pages: brand-written text keeps its own direction in Arabic |
| 50fd7e8 | Studio inspector layout at laptop widths |
| 1b1285e | Stop tracking committed Next.js dev output (`apps/web/.next-ops`) |

**Areas touched this round:**
- `backend/` (`routes/{auth,brands,public,studio}.py`; `services/{common,instances,uploads}.py`; 204 added lines in total). `backend/auth.py` (`Access`) is unchanged this round but is what all of them rely on.
- `packages/api-client/src/{types,index}.ts`
- `docs/openapi.json`
- `apps/web/src/{app,components,lib}`
- `tests/platform/`

## 3. How to run and check

```bash
# QA stack: API + website + AI worker on isolated data (local accounts, no live sign-up)
cd ~/.codex/worktrees/shady-website/SceneSeen
SCENESEEN_VAR=~/Projects/ss-pilot-qa API_PORT=8321 WEB_PORT=3321 SCENESEEN_LIVE_AUTH=0 SCENESEEN_DEV=1 SCENESEEN_WORKER=1 NEXT_DIST=.next-qa scripts/website-preview.sh
```

- **Workspace roles:** open http://127.0.0.1:3321/preview to switch preview roles (admin, producer, brand…). This only works on 127.0.0.1; see §4A.
- **Uvicorn restarts:** uvicorn does not auto-reload. Restart the stack after backend edits.

**Checks** (results on 17 Dec in brackets):

```bash
/Users/shady/Projects/SceneSeen/.venv/bin/python -m pytest -q tests/platform --ignore=tests/platform/test_real_ai.py   # [504 passed]
```

```bash
cd apps/web && npx tsc --noEmit -p . && npx vitest run   # [tsc clean, 61 passed]
```

```bash
cd apps/web && NEXT_DIST=.next-audit npx next build      # [exit 0, 26 pages]
```

- **After `next build`:**
  - Remove only your own temporary audit build after stopping its server. Keep the running review and QA builds intact.
  - Inspect tsconfig.json and remove only build-generated additions from your own run. Preserve existing edits.
- **Phone app compatibility:** type-check `apps/mobile` against the current `packages/api-client`. The mobile app uses no Studio endpoints.
- **API contract:** `tests/platform/test_contract.py` compares responses with `docs/openapi.json`. To regenerate it: `python -m backend openapi docs/openapi.json`.

## 4. What to audit, in priority order

### A. Access control (highest risk)
- **`backend/auth.py` `Access`:**
  - `User.role` is one of viewer, verifier, operator or admin; workspaces come from organisation memberships.
  - Requests for another organisation's data must return 404, not 403.
  - Admin actions in organisations the admin doesn't belong to are audited with `as_admin`.
  - Check every new or changed route for this:
    - `GET /studio/uploads` (scoped to production memberships; admin sees all)
    - `/studio/episodes/{id}/export.{csv,json}`
    - `PUT /studio/episodes/{id}/rights/{scope}`
    - `PUT/DELETE /me/avatar`
    - brand placement endpoints
- **Preview role switcher** (`app/api/preview/route.ts`, `lib/preview.ts`):
  - It must be impossible to enable on a deployed site. It requires `SCENESEEN_PREVIEW_ACCOUNTS`, 127.0.0.1 web/API addresses, a matching host, no forwarding headers and same-origin JSON.
  - Confirm that no deployment path sets it. Same for `SCENESEEN_DEV` and `scripts/local-account.sh`, which refuses any data folder except `ss-pilot-qa`.
- **Web proxy** (`app/api/proxy/[...path]/route.ts`):
  - Check its origin and `Sec-Fetch-Site` checks.
  - Check that it streams large bodies (`duplex: "half"`) while small bodies are capped at 12 MB.
  - Check that it can't be used to reach other hosts.
- **"Manage this brand"** (`app/(site)/brands/[slug]/page.tsx`, `getMyBrandIds` in `lib/server-api.ts`): it only decides whether to show the link. Confirm that the Brand workspace enforces access again on the server.
- **Sign-up:**
  - The `next` redirect goes through `safePath`.
  - The new intent choice is stored in `localStorage` (`ss.signup-intent`) and only picks one of two fixed paths. Check that it can't redirect elsewhere.

### B. Uploads and processing
- **Upload path:** `PUT /studio/episodes/{id}/video` streams a raw body to disk, then `uploads.accept` runs these checks in order: duplicate check → content sniff → `ffprobe` probe → **`ends_cleanly`** (new).
  - `ends_cleanly` refuses files whose picture stops before the duration in their header (422 `truncated_video`).
  - If `ffprobe` is missing or times out, it **lets the file through**. Judge whether it should fail closed instead.
- **Duplicate check runs first:** a cut-short file stored *before* this check existed, uploaded again with the same checksum, returns 200 "unchanged" and is not re-checked.
- **Replacing a video:** this now clears `analysis_version` (and `review` → `draft`).
  - `check_ready` refuses a replacement (409) once `instances.touched()` reports human work on the objects.
  - Confirm that no human decision can be lost.
- **Tested on QA:**
  - a 618 MB upload
  - a cancelled upload (no video kept, no part file)
  - a fake MP4 (415)
  - a forced job failure shown with Retry, and a Retry that ran to done

### C. Numbers shown to customers
- **Screen time** has one definition in three places:
  - backend `services/instances.screen_spans` / `screen_seconds`
  - web `lib/work/screen-time.ts`
  - brand placements `routes/brands._on_screen`
- **How it works:** each appearance counts its whole shot; overlapping or touching shots merge; gaps never count. It is an **upper bound**, and the UI says so.
- **What to check:** that the three agree, and that the export columns (`shots`, `screen_time_s`, `on_screen`, `ai_detection_confidence`) match the Results screen.
  - Hand-checked on QA: the "Office Hour QA S1E2" export matched the screen to the second.
- **AI confidence:** shown as "% AI", with the note that it doesn't confirm the product or brand. Check that confidence is never presented as verified identity.

### D. Brand data rules (D8, D10–D12)
- Statuses come only from real data: partner, catalogue, or demo (demo brands only in demo mode).
- No invented partnerships or appearances.
- "Similar style on screen" is separate, labelled and teal; gold means a person confirmed it.
- The waiting-brand preview (`components/work/brand/pending.tsx`) is a drawing with **no numbers**. Confirm that it can't show another brand's data.

### E. Shared API and phone app
- **New additive types:** `RecentUpload`, `BrandSummary`, `BrandMoment`; `BrandDetail` was extended; also `Me.avatar_url`, `SearchResult.brands`, and optional fields on placements.
- **What to check:** that every change is additive and optional where older servers or the phone app could be affected.

### F. Repository hygiene
- **Next.js dev output in history:** 285 files of `apps/web/.next-ops/dev/…` were committed in `f1b6980` and untracked in `1b1285e`.
  - No credential values were found in them (only code reading env names).
  - Inspect as described in the owner decisions above. Preserve branch history.
- **Large committed artefacts:** review `reports/`, `ground_truth/` and `research/` for anything that shouldn't ship.

## 5. Known issues and things not verified

1. **Production 404 fix verified.** Recheck valid and missing detail pages with a cold cache and navigation feedback.
2. **Live-action detection:** the re-analysis of the Pexels footage found set objects (laptop, phones, lamp, bed, TV) but **no clothing**. An earlier analysis of the same footage did find clothing. Detection quality is the next (AI) phase.
3. **Not tested:**
   - "Save" and "Visit store" on brand profiles against real data (they write events; QA only)
   - live Supabase sign-up (the owner must type their own details)
   - the owner's all-access account (owner enters private details on QA /preview)
   - real iPhone runs this round
4. **Agreed but not started (AI phase, after this audit):**
   - D13: new display thresholds plus rule A, on a local branch
   - D12: retain viewer Similar Matching and improve quality after audit. Only verified product identities qualify as Exact
   - refreshing stored recommendations to the new model
5. **Profile pictures** are stored locally. Moving them to Supabase storage needs the teammates' agreement (D4).

## 6. What to deliver

A report (`CODEX_AUDIT.md` in this worktree is fine), with findings ranked by severity. For each finding give:
- the file and line
- a concrete failure scenario
- a suggested fix

Mark separately:
- (a) anything that blocks release
- (b) anything that touches shared API, DB or auth contracts and so needs teammates
- (c) anything you could not verify

Don't fix anything unless the owner asks.
