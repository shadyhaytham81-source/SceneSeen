# Implementation status (2026-12-01)

Branch `feature/integrated-platform`, local commits only. "Done" means it runs on real data and has a test or a recorded check.

| Workstream | Done | Checked by | Known limits / bugs |
|---|---|---|---|
| Auth, roles, isolation | login, refresh rotation, Supabase verification, roles from database, invitations, deletion | test_auth, test_authorization | no e-mail verification or reset; JWKS path not run against a real project |
| Database | 30+ tables, 3 migrations, vector indexes, RLS, backup/restore | test_ops, test_contract | |
| Catalogue | 3 import formats, scraper import, images, garment crops, embeddings, variants | test_catalogue | real Shopify/WooCommerce exports from a partner not tried |
| Analysis | upload, rights, jobs, resume, cancel, retry, reconciliation, instances | test_jobs, test_real_ai, e2e | worker kill during a real analysis not exercised end to end (lease logic is) |
| Identification | evidence, approval, dispute, revoke, supersede, history, reopen on change | test_identification, test_review_findings | |
| Publishing, QR | snapshots, rollback, live rights, QR kinds, revoke | test_publishing, e2e | |
| Recognition | screen finding, DINOv2, ORB/RANSAC, ambiguity, manual | test_viewer, test_real_ai, recognition_eval | simulated photos only |
| Public site | all pages, EN/AR, scan, widget | e2e, 36 unit tests, screenshots | Privacy and Terms English only until legal review (marketing pages EN/AR since 14 Dec); professional workspaces English only (Arabic workspaces: future improvement); inline-script CSP |
| Studio, brand, admin | all screens | e2e (main paths), 25 unit tests, screenshots | **merge, boundary editing, rollback, dispute, API clients and moderation are tested through the API, not clicked in a browser** |
| Mobile | all screens, EN/AR, secure session, deep links | 44 tests, web/iOS/Android bundles, web screenshots | **never run on a phone or simulator**; universal links need the final domain |
| Analytics | events, brand report, CSV | test_viewer | per-process limits only |
| Deployment | configs, CI, container file | not run | nothing deployed, container not built, CI not run |

## Requirement traceability
| Brief section | Implementation | Evidence |
|---|---|---|
| 9 backend and database | `backend/`, `docs/ARCHITECTURE.md` | tests/platform |
| 10 AI engine | `services/tasks.py`, `instances.py`, `sceneseen/` | test_real_ai |
| 11 Exact / Similar | `placements.py`, `similar.py`, `publishing.py` | test_identification |
| 12 camera recognition | `recognition.py`, `imaging.py` | `docs/EVALUATION_PLATFORM.md` |
| 13 mobile | `apps/mobile` | jest, screenshots |
| 14 website | `apps/web/src/app/(site)` | e2e, screenshots |
| 15-17 studio, brand, admin | `apps/web/src/app/(work)` | e2e, screenshots |
| 18 QR, integration | `routes/public.py`, `integration.py`, `public/widget.js` | test_publishing, `docs/INTEGRATION.md` |
| 19 design | `docs/DESIGN.md`, `packages/design-tokens` | `docs/screenshots` |
| 21 testing, evaluation | `docs/TESTING.md`, `docs/EVALUATION*.md` | **human annotations not collected** |
| 22 security, performance | `docs/SECURITY.md` | independent review |
| 23 deployment | `docs/DEPLOYMENT.md`, `infra/`, CI | not executed |
| 24 academic | `docs/SRS_UPDATE.md`, `DEMO.md`, guides | |

## Blocked outside this machine
| Blocker | Exact next step |
|---|---|
| No phone test | on the Mac: `pnpm mobile`, scan with Expo Go on an iPhone and an Android phone, follow `docs/DEMO.md` steps 6-9 |
| No real screen photos | 200 photos: 3 phones, 3 screens, day/night, 25% unknown, of authorised content |
| No human labels | two people run `research/annotate/serve.py` after regenerating its inputs (`research/README.md`) |
| Cloud, domain, stores | owner creates accounts and approves cost |
| Legal | lawyer: personal data law, frames, actors' images, terms |

**Redesign (Dec 2026):** finished on this branch, see `docs/VISUAL_QUALITY_REPORT.md`. Not verified on a real phone. Arabic product and episode names need a data field. Catalogues imported before the "T-shirt" fix must be imported again.
