# SceneSeen · website development handoff · 14 December 2026

## Open this folder

`/Users/shady/.codex/worktrees/shady-website/SceneSeen` · branch `shady-website` · HEAD `ecb402d` · GitHub `shadyhaytham81-source/SceneSeen`.

Run `claude` from this folder or select it directly in Claude Code. The hidden .codex folder is intentional. Keep both the worktree and its parent Git checkout in place. The worktree's .git file points back to the parent repository. No new checkout, branch or copy is needed. At handoff there were 22 tracked modifications and 15 untracked status entries before these docs, including whole directories. Many essential files are untracked. Preserve all of them. A fresh clone, patch of tracked files alone or branch switch cannot reproduce this state.

| Path | Purpose |
| --- | --- |
| `/Users/shady/Projects/SceneSeen` | Parent checkout, feature/integrated-platform at ecb402d. Supplies Python 3.11 virtual environment and local demo credential reference. Do not run its platform database for this preview. |
| `/Users/shady/Projects/SceneSeen-shady` | shady-phone-app at f798ea4. Separate phone implementation, SQL contract and server-only config reference. |
| `/Users/shady/Developer/sceneseen-phase0` | research/phase0 at eb32d2c. Separate research worktree. |
| `/Users/shady/Desktop/AI-Projects/sceneseen` | Other clone on main at 138f1c7. Its catch-up worktree is `/Users/shady/Happy/Workspaces/sceneseen/sceneseen-catch-up`. Neither holds the latest website. |
| `/Users/shady/Desktop/AI-Projects/SceneSeen-audit` | Reference packages and audit material. Keep separate from source. |

Read [CLAUDE.md](CLAUDE.md) and the dated [status addendum](PROJECT_STATUS.md) before editing. Check `git diff --stat`, `git status --short -uall` and relevant files. Earlier website edits and the latest three changes coexist. Do not assume ownership of every diff.

## Resume locally

First check the existing servers. At handoff the API ran in the website root and Next in its apps/web directory. Reuse them if healthy. Open http://127.0.0.1:3320/ and http://127.0.0.1:3320/preview using that exact host. Check the service on each port before starting anything. Do not terminate an unrelated process.

```sh
cd /Users/shady/.codex/worktrees/shady-website/SceneSeen
git status --short --branch
git worktree list
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8320/health
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3320/preview
```

### Restart only if down

**One command (since 14 Dec):** `scripts/website-preview.sh` from the website root starts both servers with the exact settings below, checks the pilot and refuses busy ports. `SCENESEEN_DEV=1` runs `next dev` instead of the production build. The pilot now lives at `~/Projects/ss-pilot` (moved from `/private/tmp/ss-pilot`, which macOS may clear on restart; the old copy is no longer used). The manual steps below remain as reference. They also need `HF_HUB_OFFLINE=1 SCENESEEN_DEVICE=cpu HF_HOME=$HOME/.cache/sceneseen-hf` for the API and `SCENESEEN_REEL=1` for Next, as the running review used.

Current Mac has Node 24.13.0, pnpm 10.28.2, installed workspace dependencies and the parent's Python environment. Use clean shells. The following block is common to **both terminals**. Stop if any preflight check fails. The pilot lives in ~/Projects/ss-pilot. Its pg, files, orb and signing state belong together. The demo accounts file is a symlink to the parent checkout's protected file. Never display it. If the pilot has disappeared, arrange a fresh isolated copy from an authorized consistent local backup before proceeding. Never copy a running database directory or silently seed, migrate or reuse the parent's live data.

```sh
cd /Users/shady/.codex/worktrees/shady-website/SceneSeen || exit 1
export SCENESEEN_VAR=$HOME/Projects/ss-pilot
export WEB_URL=http://127.0.0.1:3320 API_URL=http://127.0.0.1:8320
test "$(git branch --show-current)" = shady-website &&
test ! -e .env &&
test -s "$SCENESEEN_VAR/pg/PG_VERSION" &&
test -d "$SCENESEEN_VAR/files" && test -d "$SCENESEEN_VAR/orb" &&
test -s "$SCENESEEN_VAR/dev_jwt_secret" &&
test -r "$SCENESEEN_VAR/demo_accounts.json" || exit 1
```

Terminal A runs FastAPI. Keep AUTH_PROVIDER local for website sessions. SCENESEEN_WEB_AUTH separately enables **live** email registration and password verification. The backend reads only selected config entries by path. Never source the phone .env. For fully isolated auth QA use a separate disposable pilot, omit the shared flags, unset SCENESEEN_WEB_AUTH and use the mocked tests below. Never run signup automation against the live configuration.

```sh
export SCENESEEN_ENV=development AUTH_PROVIDER=local STORAGE=local DATABASE_URL=''
export SCENESEEN_AI=on AI_INLINE_JOBS=0
export SCENESEEN_SHARED_LOCAL_ADMIN=1 SCENESEEN_WEB_AUTH=supabase
export SCENESEEN_SHARED_ENV=/Users/shady/Projects/SceneSeen-shady/.env
test -r "$SCENESEEN_SHARED_ENV" || exit 1
/Users/shady/Projects/SceneSeen/.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8320
```

Terminal B runs Next. Keep public URLs identical at build and runtime. The running review uses a production-style Next build with a development API. Use the existing build if unchanged. Run `pnpm build` inside apps/web first if missing or stale, only with that Next server stopped. For editing use the alternative dev command instead of start. No tunnel or LAN binding.

```sh
export NEXT_PUBLIC_WEB_URL="$WEB_URL" NEXT_PUBLIC_API_URL="$API_URL"
export SCENESEEN_PREVIEW_ACCOUNTS="$SCENESEEN_VAR/demo_accounts.json"
cd apps/web || exit 1
pnpm exec next start -H 127.0.0.1 -p 3320
# Alternative for development
# NEXT_DIST=.next-claude pnpm exec next dev -H 127.0.0.1 -p 3320
```

Use explicit ports. Package shortcuts default to 3000. API docs are at http://127.0.0.1:8320/docs. The preview has no inline worker. Do not start background jobs merely to browse.

### Tests from the website root

```sh
cd /Users/shady/.codex/worktrees/shady-website/SceneSeen
(cd apps/web && pnpm test)
/Users/shady/Projects/SceneSeen/.venv/bin/python -B -m pytest -p no:cacheprovider -q tests/test_website_auth.py tests/test_shared_reporting.py
git diff --check
```

**QA on a copy (since 14 Dec).** Write tests never touch the review pilot. Copy it with Postgres stopped, then run a second instance beside the review site with local accounts only (no live Auth):

```sh
rsync -a ~/Projects/ss-pilot/ "$TMPDIR/ss-pilot-qa/"          # stop the review site first so Postgres is stopped
SCENESEEN_VAR="$TMPDIR/ss-pilot-qa" API_PORT=8321 WEB_PORT=3321 SCENESEEN_LIVE_AUTH=0 SCENESEEN_DEV=1 NEXT_DIST=.next-qa scripts/website-preview.sh
node apps/web/e2e/review-actions.mjs     # 24 workspace actions against 127.0.0.1:3321 only
node apps/web/e2e/review-sweep.mjs       # read-only page sweep of 127.0.0.1:3320 (ONLY=<role> to split; role switching is rate-limited)
```

These tests passed during the handoff. For subsequent code edits also run `pnpm typecheck` and `pnpm build` from apps/web with Next stopped and the web environment set. Review Playwright configuration and isolate its data before broader e2e tests. Do not replay historical QA scripts blindly.

1. Check the intro in a fresh browser context, Giza cover at 1440 and 390 px, EN and AR, reduced motion, Scan a look and Explore the demo. Verify playback, hotspots, products and return.
2. Open /preview and choose each option. Business uses brand, Production uses producer, Stylist uses stylist, Verification uses verifier, Viewer uses viewer. Studio, Control and AI Intelligence use local admin. Expect Studio's library for admin and shows for production. Check switching and logout. Changing the session affects all tabs on that host.
3. Confirm a brand session cannot access shared Intelligence and logout prevents authenticated requests. Check invalid email and password messages locally. Use mocks for hosted pending and unconfirmed states. Only submit synthetic registration in an isolated environment.
4. If /preview is missing, check loopback URLs, forwarded headers and account path. A 403 from the switcher can indicate a cross-origin request. A 403 from insights can indicate the wrong role or disabled local-admin mode. Check service availability and freshness for unavailable data. Do not weaken guards.

## Changes and decision record

Paths in this section starting with app, components or lib are relative to `apps/web/src/`.

- **Cover and film.** `app/(site)/page.tsx`, `components/site/premiere.tsx` and `premiere.css` present the Giza still first, then His story, The circle, Night drive and Off duty. The latest red-dress decision supersedes earlier opening boards. Keep the original intro and mark. The curated demo uses predefined object positions and selected catalogue looks. It is separate from live recognition at /scan. Keep the visible styling disclaimer. Desktop, mobile and thumbnail files are `apps/web/public/reel/giza.webp`, `giza-mobile.webp` and `giza-thumb.webp` in that directory. Preserve the film encodes, posters, .gitignore and CREDITS.txt.
- **Authentication.** `components/site/auth-form.tsx`, `account-view.tsx`, `app/(site)/sign-in/page.tsx`, `app/api/session/route.ts`, `lib/session.ts`, `lib/api.ts`, `backend/routes/auth.py` and `backend/services/website_auth.py`. Browser email validation produced the @ message. The old flow assumed immediate local session creation. Field-level feedback and password visibility now clarify requirements. Live signup may end at check-email without a cookie. Password login verifies the provider user and confirmation, retires that provider exchange and issues a rotating local website session via HttpOnly cookies. UUID maps to external_id. New users start as viewers. Conflicting email identities require separate review. Never trust role metadata or auto-link by email. Known demo identities use the local login path.
- **Review access.** `app/layout.tsx`, `app/preview/{page,switcher}.tsx`, `lib/preview.ts` and `app/api/preview/route.ts`. Workspaces opens a local selector. POST requires same origin, JSON, allowed role and loopback checks. Server reads credentials internally. Anyone using this local browser can select privileged demo identities. Keep it private. The switcher replaces the local session. No persistent hosted grant occurs.
- **Earlier work to preserve.** `components/work/shell.tsx`, `commands.tsx`, `work.css`, brand picker and product review CSV, admin overview/router and Intelligence, Studio review, ops upload and review, site impressions, object and save controls, proxy and Next configuration. Consult the diff before attributing or editing these. See PROJECT_STATUS.md for the full functional map. The old pipeline “Not started” section predates this website.

- **14 Dec QA fixes.** Film: an error only when playback really fails (a `<source>` skipped for the screen size also fires `error`; a refused autoplay returns quietly to the still and its Play button). Signed-out visitors no longer call saved items or `/me` (`components/site/session-hint.tsx`). Saved items asked for 200, above the API maximum of 100, so every signed-in role got 422 and saved state never showed. Workspace switcher: desktop floating link; on phones in Account, Sign in and the Cutroom menu ("Switch workspace"); still local-only. Arabic: switcher copy, the legal-draft label, and About, How it works, For brands and For productions (`Doc translated`; Privacy and Terms stay English until legal review; workspaces stay English by owner decision). Brand profile save no longer fails when another brand shares the website (only a changed name or website is re-checked: `brandlife.refuse_changed_duplicate`, test in `tests/platform/test_lifecycle.py`). Actions answered with 204 (revoke grant, delete product, remove member) now refresh the screen (`useRun` returns true for an empty success; `lib/work/run.test.tsx`). Skipped view transitions no longer raise unhandled errors (`lib/site/vt.ts`). Health page queue link meets the 44 px target. `scripts/website-preview.sh` takes `API_PORT`, `WEB_PORT` and `SCENESEEN_LIVE_AUTH`. Images: the security policy (CSP) is fixed at build time from the API address; `next.config.ts` now falls back to `NEXT_PUBLIC_API_URL` like `lib/config.ts`, because a build without `API_URL` blocked every product image. `e2e/review-sweep.mjs` now counts broken images and takes `COMBOS=desk-en,mob-en`.
- **16 Dec Studio screen time.** Episode Overview has a Screen time section (`components/work/studio/screen-time.tsx`, logic in `lib/work/screen-time.ts` with tests). Per object (suggested and confirmed only): the union of the shots it appears in, so time between appearances is never counted and repeats count once; a strip shows where in the runtime it appears; sort by screen time, first seen or name; the headline is the time with at least one object on screen. Built from `objects.shot_ids` + `timeline.shots` because every occurrence is created with its shot's exact start and end (`services/instances.py`), so no API or contract change. It is an upper bound (an object may not be visible for the whole shot), and says so. Checked against an independent SQL interval union on the QA copy (Black jacket 11.1 s; first-to-last would have said 17.4 s).
- **Waiting for the owner.** `packages/api-client` `Me` lacks `external` and `docs/openapi.json` is stale (2 contract tests fail); both are shared contracts, so they were not changed. Live registration with the owner's own inbox: the owner types the email and password on /register.

## Data boundaries and mobile dependencies

**Local platform.** `backend/db/models.py` and `backend/db/migrations/` govern the integrated platform. Local users, refresh tokens, organizations, memberships, invitations, catalogue imports, products, variants and images, shows, seasons, episodes, rights, scenes, shots, frames, object instances/occurrences, placements, similar matches, publications, QR codes, scans, saved items, analytics events, jobs, audit and uploads belong to this store. The pilot contains fictional content, sample prices and local activity. Business dashboards and Control operations use this store unless a specific bridge is called. A local edit does not synchronize a phone product. The pilot shares a credential file reference with the parent, so never regenerate its demo accounts.

**Shared viewer project.** Consult `/Users/shady/Projects/SceneSeen-shady/backend/db/schema.sql` and `002_product_photos.sql` alongside that checkout's backend routes and `mobile-shady/app/`. These are reference files. Do not execute them. The contract includes Auth-linked users, brands, shows, episodes and stylist_shows. Products link to brands. product_photos references products and stores per-photo vector(512) embeddings for match_products. scans → detected_items → match_results → products is the matching path. verified_items, clicks and saved_items record distinct actions. Reporting also reads feedback_ratings by item, product, verdict and update time. The SQL files alone do not describe every observed relation. This is a code-verified dependency map, not an exhaustive live schema audit. Never infer ownership by matching local and hosted IDs.

**Reporting.** `backend/main.py` mounts `backend/routes/shared.py`. `backend/services/shared_insights.py` restricts fields and aggregates server-side. GET /api/v1/shared/insights and /insights.csv under the same prefix serve the admin view. The /reel endpoint exposes a restricted editorial selection to the local demo. Keep shared keys, contributor identities, private crops and embeddings off the client. The separate hosted authorization path requires its own role review before deployment. See `components/work/admin/intelligence.tsx` and `lib/work/intelligence.ts` for display and derived metrics.

- Dec 14 design snapshot from DATA_CAPABILITIES.md recorded 11 brands, 3,774 products, 22,102 photo embeddings, 3,663 covered products, 71 scans, 242 detections, 18 unmatched, 1,326 generated recommendations and 731 ratings. These are dated observations. Use report as-of and stale indicators for current data.
- Scan dates drive generated counts, ratings use update dates and clicks use redirect time. Inventory, saves and approvals are snapshots. Per-brand scan counts overlap. A generated result is not an impression. Ratings measure opinion. Five or more votes with at least half negative trigger review. Coverage gaps, negative votes and clicks inform opportunity suggestions. Avoid sales, conversion, exposure, unique reach or precision claims without appropriate instrumentation or ground truth.
- Coordinate with phone, catalogue, matching and platform teammates before changing event names, IDs, embeddings, labels, photo indexing, access scopes, Auth redirects or API payloads. The integrated `apps/mobile` and separate `mobile-shady` are distinct clients. Confirm which consumes a proposed change. Preserve `packages/api-client`, `docs/openapi.json`, design tokens and database contracts. Never start the phone writer to retrieve analytics.

## Reference index and next steps

- `/Users/shady/Desktop/AI-Projects/SceneSeen-audit/SceneSeen-Design-Handoff/` contains INDEX.html, DESIGN_BRIEF.md, BRAND_GUIDELINES.md, PAGE_REQUIREMENTS.md, USER_JOURNEYS.md, DATA_CAPABILITIES.md, screenshots/, brand-assets/logos/, fonts and tokens under brand-assets/, sample-data/ and visual-references/{approved,launch,reel}. The sibling ZIP is portable. This predates the latest cover and auth changes.
- `/Users/shady/Desktop/AI-Projects/SceneSeen-audit/SceneSeen-Premiere-01/OPEN.html` links earlier EN/AR mobile and desktop visual studies. See adjacent CREDITS.txt. Film and retailer imagery require rights review before public release.
- Generated cover master on this Mac is `/Users/shady/.codex/generated_images/01a2707c-a2ae-7640-ac29-9a73d31c30dd/exec-0c254547-feb2-4121-99ec-a164139c76d5.png`. The optimized website assets are in the worktree.
- Temporary `/private/tmp/ss-dec13/` contains cover.jpg, cover-m.jpg, switch.jpg, launchqa.log, unit.log and worktree-build.log. These can expire. Treat other scratch files as private. Never distribute the directory. /tmp/ss-build was staging only.
- Repository references include `docs/screenshots/`, `reports/`, `docs/DESIGN.md`, `docs/MASTER_ROADMAP.md`, `docs/FUNCTIONAL_AUDIT.md`, `docs/EVALUATION_PLATFORM.md` and `docs/VISUAL_QUALITY_REPORT.md`. Check dates before generalizing from historical results.

**Resume with a read-only walkthrough.** The preview is durable and bilingual QA plus workspace action tests ran on 14 Dec (see above). Remaining priorities: the owner's live confirmation test, the contract files, Arabic workspaces (future) and role mapping. Defer implementation pending direction. No shared records, mobile files or remote branches were changed for this handoff.
