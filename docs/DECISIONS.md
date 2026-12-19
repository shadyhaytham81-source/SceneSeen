# Decisions

| # | Decision | Why | Alternative rejected |
|---|---|---|---|
| 1 | Replace `backend/` stubs in place | same directory, same entry point `backend.main:app` | second backend next to it |
| 2 | Embedded PostgreSQL + pgvector (`pgserver`) for development, any PostgreSQL 15+ with pgvector in production | real database in tests, no Docker, no system install | SQLite (no vectors, different SQL), Supabase CLI (several GB of images) |
| 3 | Own HS256 tokens + rotating refresh tokens locally; Supabase Auth verified by JWKS when configured | works offline, switchable by one variable | trusting headers; only Supabase (needs an account to demo) |
| 4 | Roles and memberships read from the database on every request | removing access works at once | roles inside tokens |
| 5 | `placements` (human) and `similar_matches` (machine) are separate tables; the public "Exact" reads only approved placements | Exact can never come from similarity, enforced by structure and tests | a `label` column |
| 6 | Nobody approves their own submission, except an administrator (audited) | four eyes | trust the stylist alone |
| 7 | Publishing is an immutable snapshot + pointer; revoked identities also drop out of live pages immediately | rollback in one step, no stale wrong claims | editing live rows |
| 8 | Rights grants are required to analyse and to publish | no footage without written permission | a checkbox |
| 9 | Object instances: complete linkage, cannot-link inside a frame, product-vector similarity >= 0.82; DINOv2 at 0.65 is ready behind SCENESEEN_OBJECT_IDENTITY, awaiting human review; people split/merge | Phase 0: 94 of 185 same-type pairs were different objects (AI labels) | one object per type per scene |
| 10 | Marqo embeddings (best in Phase 0) not used yet | one encoder for crops, catalogue and instances keeps memory and code small; gain measured on AI labels only | second 800 MB model |
| 11 | Scene recognition = DINOv2-small + ORB/RANSAC | measured: `docs/EVALUATION_PLATFORM.md` | embedding only (no reliable unknown rejection) |
| 12 | Jobs table with SKIP LOCKED and leases | enough for this scale, resumable | Redis, Celery |
| 13 | No tracking inside shots | 2.3 h per episode with OWLv2 on this hardware | estimated on-screen seconds (we show an upper bound instead) |
| 14 | One Next.js app for public site, studio, brand, admin | one design system, one session | four apps |
| 15 | Browser never holds tokens: httpOnly cookies + same-origin proxy with origin check | XSS cannot steal a session | localStorage |
| 16 | Events carry no user, IP or cookie id | privacy law 151/2020, honest metrics | tracking visitors |
| 17 | Scan photos are never stored | same | keeping them "for training" |
| 18 | Recommendations: same kind and colour as saved items, then popularity | no interaction data exists | a model trained on H&M data with unverified terms |
| 19 | "View" click events are one table (`analytics_events`) with a kind | simpler, same queries | separate `clicks` table |
| 20 | Detection display thresholds unchanged (0.40-0.65) | evidence for 0.30 conflicts | lower threshold |
