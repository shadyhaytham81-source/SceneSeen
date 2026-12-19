# Running and deploying

## Local (everything, no cloud, no Docker)
```bash
python3.11 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
python -m backend migrate
python scripts/make_synthetic.py && python -m backend demo      # optional demonstration data
python -m backend serve --worker                                # API + job worker on :8000
pnpm install && pnpm web                                        # website and workspaces on :3000
pnpm mobile                                                     # Expo (see apps/mobile/README.md)
```
An administrator: `python -m backend create-admin you@example.com`. Separate worker: `python -m backend serve` and `python -m backend worker`.

## Production shape
| Part | Where | Notes |
|---|---|---|
| Web (`apps/web`) | Vercel (Pro for commercial use) or any Node host | `API_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WEB_URL` |
| API (`backend`) | container host or VM, `infra/Dockerfile` | `SCENESEEN_ENV=production`, `DATABASE_URL`, `JWT_SECRET` or Supabase, `TRUSTED_PROXIES`, `SCENESEEN_AI=off` if it has no model |
| AI worker | a Mac or GPU machine that can reach the database | not serverless: models stay loaded. Also needs the same storage |
| Database | Supabase or PostgreSQL 15+ with pgvector | `python -m backend migrate` |
| Files | `STORAGE=supabase` with a **private** bucket `sceneseen`, or a disk shared by API and worker | never expose the service key |

Viewer photo recognition needs models next to the API (about 1.5 GB memory, CPU works, slower) or runs `off` with the manual picker.

**Status: nothing has been deployed.** Creating projects, spending money and publishing need the owner's approval. The container file has not been built on this machine (disk). Supabase mode: token verification is unit-tested with HS256; JWKS and Storage against a real project are **not tested**.

## Checks, logs, backup
`GET /health` (process), `GET /ready` (database + migrations), admin portal > Health (disk, queue, workers, stuck jobs). One log line per request with a request id.
Backup: `python -m backend backup file.dump` plus a copy of the files. Restore into an **empty** database: `python -m backend restore file.dump` (tested automatically). Keep 7 daily and 4 weekly copies; rehearse monthly.

## Mobile builds
`apps/mobile/README.md`. Store submission is not configured on purpose.

## Release candidate and staging

Build immutable revisions of the web bundle, API image, worker image and Expo bundle. Use a private staging project and segregate the database, Auth project, storage bucket, signing keys, callback URLs and test users by environment. The website does not need the Supabase management key. The worker needs database and storage access, model files and a persistent cache. Run the API and worker from the same image revision with separate processes and resource limits. Override the API HTTP health check for a worker container with the queue heartbeat monitor. Never count API liveness as worker liveness.

Studio upload validation invokes `ffprobe` directly. The API image includes the FFmpeg package for that reason. Request body limits and timeouts must allow the raw video PUT through the web origin and the API ingress. Keep uploads streaming without gateway request buffering. Verify a representative large upload, an interrupted request and a retry through the intended staging ingress. If that ingress has a fixed body limit below the supported size, test a separate authorized resumable upload design before promoting.

Templates for all three components and a compose file for the API and worker are in `infra/staging/`. The preflight refuses a template until every `<…>` is filled. The compose file listens on this machine only. The worker's health follows its own heartbeat or job lease (`backend/services/worker_health.py`).

Export each component's actual configuration from its own secret manager and run:

```bash
python3 scripts/deployment_preflight.py api
python3 scripts/deployment_preflight.py web
python3 scripts/deployment_preflight.py mobile
```

Run each command separately with the corresponding component's exported environment. The script checks names and value formats, prints only variable names and diagnostics, and opens no network connections. It does not load dotenv files. A pass is a static configuration check. It does not validate providers, key permissions, DNS, schema compatibility, cookie behavior or identity linking.

| Component | Staging configuration and proof |
|---|---|
| API and worker | Set `SCENESEEN_ENV=production`, external `DATABASE_URL`, separate `JWT_SECRET`, `WEB_URL`, `API_URL` and storage settings. Enable rate limits, keep inline jobs off, and use an exact CORS allowlist if staging serves Expo web. Confirm matching proxy hops and a common private `PROXY_SECRET` if forwarding web viewer addresses. Confirm the actual model versions and that a worker processes a synthetic job. |
| Auth | Set `AUTH_PROVIDER=supabase` on web and API. Set server-only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for Next. Use the same project on Expo. The web server verifies new sessions via the shared API before setting HttpOnly cookies. Leave the pilot bridge disabled. Confirm email redirects, recovery, logout, refresh and equal internal IDs on real staging before approval. Never link by email alone. |
| Next.js | At build set `NEXT_PUBLIC_WEB_URL` and `NEXT_PUBLIC_API_URL`. Set server-only `API_URL` for both build and runtime. Compare the effective origins of site, browser media and backend requests. Verify HTTPS, secure HTTP-only session cookies, allowed redirects, CORS and genuine HTTP 404 responses. |
| Official Expo viewer | Build from `mobile/` using its lockfile. Set `EXPO_PUBLIC_PLATFORM=1`, `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL` and the project's `sb_publishable_…` key as `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Build a dedicated staging bundle from that environment. Run a native device rehearsal with verified accounts, synchronized saves, scanning, activity reporting and unpublishing. |
| Media and Postgres | Run migrations explicitly once before traffic switches. Verify private bucket policy and signed URLs, client inability to list or access private objects, independent database and media backups, and least-privilege credentials. Use a dedicated migration role where supported. Use a provider-native connection suitable for migrations and logical backups. |

Public environment variables in Next.js and Expo are embedded in their builds. Keep database credentials, JWT signing secrets and Supabase service or secret keys in server-only settings. See [Next.js environment variables](https://nextjs.org/docs/15/app/guides/environment-variables) and [Expo environment variables](https://docs.expo.dev/guides/environment-variables/). See [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres) and [Supabase data access](https://supabase.com/docs/guides/database/secure-data) before provisioning staging database and service roles.

### Deploy, verify and roll back

1. Record an API/worker image digest, Next deployment ID, Expo artifact ID, schema revision, model version and environment revision for each candidate. Keep the previous release manifest and its artifacts until the rollback window closes.
2. Build and exercise the image locally first. Verify `ffprobe -version` inside it. Confirm the staged Postgres connection and create encrypted database and media backups. Rehearse restoration into a new isolated environment and recheck a seeded signed asset. Record recovery time and how much data would be lost.
3. Apply approved forward-compatible migrations once to staging. Start matching API and worker versions. Confirm `/health`, `/ready`, reference-frame and model readiness, worker heartbeat, a claimable queued job and recovery after stopping the worker mid-job. Track job age, failure rate, latency, disk usage and database connections.
4. Publish the staging web and Expo bundles and validate guest, authenticated and administrative journeys without using live accounts. Verify that deployed `/preview`, preview sign-in and owner-setup endpoints are unavailable. Confirm preview variables are absent in the built and running environments. Repeat foreign-organisation denial checks and review logs for any credentials or private media URLs.
5. Require evidence for the website-to-Expo workflows and an approved cost and legal review before public deployment. For pilot rollback, stop new writes and drain or pause workers. Switch to the previous compatible API, worker and web artifacts. Keep the previous mobile API contract available during binary rollout. Repeat readiness and data consistency checks before reopening writes.
6. If the prior binaries cannot work with the changed schema, decide between a corrective forward migration and restoring to an isolated database for validation. Restore data to production only with explicit approval, a confirmed data-loss window and a tested procedure. Reapply matching media and database snapshots where required, then restore traffic and monitor.

The container daemon was unavailable during this pass, so the image rebuild and image-level health checks remain pending. The preflight test command is `python3 -m unittest discover -s scripts -p test_deployment_preflight.py`. Hosted Auth, RLS, bucket policy, cost, native build and rollout have separate staging evidence requirements.

## Estimated monthly cost · 19 December 2026

List prices in USD before tax, checked by web search on this date; confirm on each provider's page before buying. Lines marked (e) are estimates. Nothing has been bought or created.

| Stage | Web | API | AI worker | Database, sign-in, files | Total |
| --- | --- | --- | --- | --- | --- |
| Development | this Mac | this Mac | this Mac | local | **$0** |
| Staging | Vercel Hobby, $0 | this Mac behind a tunnel, or a small server $5–15 (e) | this Mac | Supabase Free, $0 | **$0–15** |
| First production | Vercel Pro, $20 | 2–4 vCPU, 4–8 GB server, $15–40 (e) | this Mac, $0 | Supabase Pro, $25 | **$60–85** |
| Growing | Vercel Pro, $20 + usage | two servers, $40–100 (e) | GPU per second, from about $0.58 an hour | Supabase Pro, $25 + larger compute + usage | **$120–300** (e) |

- **Supabase Free** allows 500 MB of database, 1 GB of files and 5 GB of egress, and pauses after a week without activity. Enough for staging with short clips, not for real episodes. **Pro** includes 8 GB of disk, 100 GB of files and 250 GB of egress, then $0.09 per GB.
- **Vercel**: the deployment table above already requires Pro for commercial use. Check the Hobby terms before using it even for staging.
- **AI worker.** This Mac analysed 3.2 minutes of video in 54 seconds, roughly 17 minutes per hour of video. That is enough for the first productions, but uploads wait while the Mac is off. Speed on a rented GPU is not measured.
- **Video delivery is the cost to watch, not AI.** At 5 Mbps an hour of viewing is about 2.25 GB, so 250 GB covers about 110 viewing hours. Keep public pages on stills and short clips, or move video to a host with cheap egress, before opening playback widely.
- Hetzner raised prices twice in 2026 and sources disagree on current ones, so the server lines are deliberately wide.

Sources: [Supabase pricing](https://supabase.com/pricing), [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase), [Vercel Pro](https://vercel.com/docs/plans/pro-plan), [Runpod serverless](https://runpod.io/product/serverless), [Hetzner price adjustment](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/).

**Recommended order:** staging first, with a separate Supabase project and this Mac as the worker. Pay for production only when one production company has agreed to publish a real episode.
