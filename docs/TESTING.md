# Testing

| Suite | Command | What it uses | Last result (2026-12-01, Apple M4) |
|---|---|---|---|
| Python, fast | `python -m pytest -q` | real PostgreSQL + pgvector, fake models | 433 passed |
| Python, slow | `python -m pytest -q -m slow` | real models, real demo film, backup/restore, migrations | 11 passed |
| API client | `pnpm --filter @sceneseen/api-client test` | | 14 passed |
| Web | `pnpm --filter @sceneseen/web test` | jsdom | 54 passed |
| Mobile | `pnpm --filter @sceneseen/mobile test` | jest-expo | 64 passed |
| Browser, whole product | `E2E_BUILD=1 python scripts/e2e.py` | scratch database, real API and models, production web build, Chromium | 12 passed |
| Types | `pnpm typecheck` | | clean |

The 203 tests that existed before the platform still pass, except the 11 that tested the removed backend stubs (replaced).
CI (`.github/workflows/ci.yml`) runs everything that needs no model weights. **It has not run yet: nothing was pushed.**

**Not tested:** any phone or simulator (camera, torch, haptics, secure store, native RTL), real photos of screens, Supabase against a real project, the container image, load on real hosting, Safari/Firefox, screen readers (only roles/labels), a penetration test.
