# SceneSeen website · Claude Code instructions

“Before making significant design or product decisions, ask me targeted questions to understand my preferences and expected output. Do not make unnecessary assumptions. Show visual options when appropriate. Preserve approved designs and existing functionality.”

## Begin here

Open `/Users/shady/.codex/worktrees/shady-website/SceneSeen` on `shady-website`. Read [HANDOFF.md](HANDOFF.md) and the **2026-12-14 website addendum at the end** of [PROJECT_STATUS.md](PROJECT_STATUS.md). Earlier sections are the team's historical pipeline notes. Run `pwd -P`, `git branch --show-current`, `git status --short --branch` and `git worktree list`. If these disagree with the handoff, locate the working copy before editing. A checkout of HEAD alone loses the current site.

- Work locally. Protect tracked edits, untracked media, test files and other worktrees. Never clean, reset, stash, replace, move or prune this tree as setup. Inspect diffs and untracked paths separately. Preserve team documentation. Ask before committing, pushing, merging, deploying or changing branches.
- Limit edits to the requested scope. Keep the phone app, shared API contracts, database, storage, authentication settings, policies and team records unchanged without specific approval. Never print, copy into docs, commit or send private configuration, demo credentials, cookies, tokens or identifiable data. Use server-only config references.
- Use isolated test data. No real registration, invitation, email, ingestion, migration, seed, job processing or shared write for QA without approval. A live provider settings check and isolated signup tests were approved. The active registration form targets live Auth.
- Verify actual interactions, failure states, role boundaries, both languages and mobile layouts. State which checks used fixtures and which reached a real service. Leave the local review link available when requested.

## Architecture and ownership

- pnpm workspace. `apps/web/src/app` is Next.js App Router with React and TypeScript. Site pages live under `(site)`, role-based catch-alls under `(work)`. See `components/work/*/router.tsx` and `components/ops/router.tsx` under `apps/web/src`. Shared client and style contracts live in `packages/api-client` and `packages/design-tokens`. Check mobile consumers before changing either.
- Browser → Next session/proxy routes → FastAPI `backend/main.py` → local PostgreSQL and file storage for the pilot. Keep HttpOnly cookies, same-origin validation and API permission checks. Hidden navigation alone cannot enforce access. See `backend/db/models.py`, `backend/services`, `backend/worker.py` and `sceneseen/` for domain, jobs and vision code.
- Hosted Supabase reporting and hosted end-user authentication are separate opt-ins. Use only the existing restricted bridge. A website viewer session does not confer shared admin access. Never deploy local switcher or local admin flags. Do not point the platform ORM at the team's Supabase database.
- Review `docs/ARCHITECTURE.md`, `docs/INTEGRATION.md`, `docs/CATALOGUE_DATABASE_CONTRACT.md`, `docs/SECURITY.md` and `docs/TESTING.md` for team context. Verify against the current files before relying on older defaults.

## Approved design and product choices

**Premiere** is the public experience. Keep the cinematic intro, original animated two-pane mark, SCENESEEN wordmark and “See it. Scan it. Shop it.” Preserve the full-bleed red-dress Giza cover, pyramid in view, Egyptian street context, warm film light and fashion-editorial framing. Use the dedicated mobile crop. This is a high-resolution AI recreation of the supplied screenshot. Keep the disclosure, credits, scan action and interactive film demo. Do not bake screenshot controls into the art or replace the opening with an older concept board.

**Cutroom** is the professional workspace. Prioritize clear navigation, useful filters, legible data, direct actions, review and timeline precision. Keep workflows elegant and commercially useful. Avoid unrelated redesigns, repeated inputs, unclear validation and role dead ends. The explicit pain points were the confusing @ prompt, failed signup and difficulty exploring workspaces. Do not infer other preferences from silence.

English and Arabic have equal priority. Check RTL, keyboard focus, reduced motion, touch targets, captions and mixed-direction prices and timecodes. Keep the gold pane left and the image orientation intact. Use Inter and IBM Plex Sans Arabic. Logo source is `apps/web/src/components/brand/logo.tsx`. Tokens are in `packages/design-tokens/index.ts` and `panes.ts`.

| UI role | HEX |
| --- | --- |
| Canvas / surface / raised / hairline | #090909 / #141416 / #222224 / #2E2E31 |
| Text / muted | #F3EFE8 / #A39E96 |
| Gold / ink / deep | #F2B544 / #1A1408 / #3A2C10 |
| Teal / ink / deep | #92C9C5 / #0D2422 / #14302D |
| Success / stop / stop ink | #8FE0A8 / #F0837A / #2A0A08 |

Use explicit Exact, Similar and unknown states. Reserve Exact for verified associations. Editorial styling suggestions, model rankings and user votes do not prove a placement or endorsement. Keep demo and hosted metrics visibly distinguishable. See HANDOFF.md for references and run instructions.
