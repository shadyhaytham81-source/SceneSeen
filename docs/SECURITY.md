# Security

Reviewed by an independent adversarial reviewer on 2026-12-01: 23 findings (1 critical, 10 high), all fixed or listed under known limits; each reproduced one has a regression test.

| Threat | Control | Test |
|---|---|---|
| Claiming a role | identity only from a verified token; role and membership from the database; unknown JSON fields rejected | test_auth, test_authorization |
| Forged/expired tokens | signature, issuer, expiry, type checked; a bad token is an error, never a guest | test_auth |
| Stolen refresh token | rotation; reuse ends the family; password change and deactivation end all sessions, access tokens included; one client cannot use up the refresh allowance of others; only a definite refusal signs a browser out | test_auth |
| Reading another organisation | every studio/brand route goes through `Access`; 404 rather than 403 across organisations | test_authorization (every route for guests; isolation for partners) |
| Second review bypassed (merge, kind change, product swapped after approval) | approval is bound to the object's appearances and the product's title, link, kind and SKU: any change reopens it and takes Exact down at once | test_review_findings |
| Joining an organisation with somebody else's e-mail | one-time invitation link + matching account; addresses alone give nothing | test_authorization |
| Film frames staying public after rights end | frame URLs name the episode and answer 404 when it is not live; `python -m backend cleanup` removes footage without rights | test_review_findings |
| Huge request bodies | refused before parsing (API and web proxy) | test_review_findings |
| Machine match shown as Exact | separate tables, database constraints (evidence, reviewer), one approved row per object | test_identification |
| Private frames or videos leaking | private storage keys, HMAC links with expiry; thumbnails copied to public storage only when publishing | test_authorization, test_publishing |
| Malicious uploads | size limits, real decoding, pixel limit, re-encode (metadata dropped), video probed by FFmpeg before acceptance, streamed to disk | test_catalogue, test_viewer, test_real_ai |
| SSRF through image URLs | http(s) only, public addresses only, checked on the connected address, every redirect checked, size cap, no proxies | test_catalogue |
| SQL injection | SQLAlchemy parameters only; LIKE wildcards escaped | test_viewer |
| XSS | React escaping, CSP, images re-encoded, QR images with their own CSP | headers in `next.config.ts` |
| CSRF | SameSite=Lax + Origin / Sec-Fetch-Site check on every change; the API itself uses bearer tokens, no cookies | manual + e2e |
| Open redirect | `/r/` follows only http(s) links stored on an approved product | test_viewer |
| Spreadsheet formulas | neutralised in CSV exports | test_publishing |
| Brute force and floods | per-address and per-account limits | test_auth |
| Direct database access on Supabase | row-level security on every table with no policy | test_ops |
| Dependencies | `pip-audit` and `pnpm audit`: `pip-audit` clean on 2026-11-30; `pnpm audit --prod` on 2026-12-01: 4 moderate, all in test tooling pulled in by expo-router (jest > glob), not in shipped code | run before release |

**Known limits.** Rate limits are per process: use a shared limiter (or the host's) with several API processes. CSP allows inline scripts (Next.js bootstrap) but no third-party origin. After signing out, a copied access token works for up to 30 minutes (password change and deactivation are immediate). An administrator may approve their own submission (audited). `commercialise` rights are recorded, not enforced. With Supabase login, deleting a SceneSeen account does not delete the Supabase login. There is no e-mail verification or password reset by e-mail: that needs a mail provider (Supabase Auth has both). FFmpeg runs as the worker's user: run the worker in a container. No penetration test has been done. PDPL, copyright and personality rights need a lawyer.

**Repository.** It is public. Do not commit frames, catalogues, credentials or contracts. `.env`, `data/`, weights and generated files are ignored.

## Checks that run on this Mac without a network
- `tests/platform/test_routes_need_sign_in.py`: calls every write route without signing in. A new route must refuse, or be added to the short public list on purpose.
- `semgrep scan --metrics=off --config infra/semgrep.yml backend sceneseen apps/web/src mobile/src packages scripts`: local rules, no download.
- `trivy fs --scanners secret,misconfig --offline-scan --skip-check-update .` and `gitleaks detect --redact`.
- Not covered until approved downloads: known vulnerabilities in dependencies, the public Semgrep packs, and the built container image.
