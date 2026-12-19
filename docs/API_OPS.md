# Operator API (`/api/v1/ops`)

For the operator workspace. Every route needs a bearer token of a user with role **operator** or **admin** (admins can do everything operators can). Others get `403`, guests `401`. Errors always look like `{"error": {"code", "message", ...}}`. Lists are `{"items": [...], "total": n}` with `limit` / `offset`. Every change is written to the audit log with `by: "operator"`. Machine-readable: `docs/openapi.json` (regenerate: `python -m backend openapi docs/openapi.json`).

**Design choices.** Operators act on content of *any* production organisation through these routes (their role is the permission, no membership needed). Content created without `org_id` goes to the built-in approved production organisation **SceneSeen Studio**; brands created without `org_id` go to the built-in brand organisation **SceneSeen Catalogue**. Both are ordinary organisations, so Studio screens, publishing and rights rules work unchanged. `python -m backend dev-accounts` also makes operators owners of Studio so the existing Studio screens open for them. Review, identification and publishing of *other* organisations' episodes stay in the Studio API (membership or admin).

Roles: `viewer | verifier | operator | admin`. Only admins set roles (`PATCH /admin/users/{id}` accepts `operator`).

## Accounts (CLI)
```
python -m backend dev-accounts            # asks e-mail, name, password twice (never echoed, stored as Argon2 only)
python -m backend dev-accounts --list     # operators and admins, no secrets
python -m backend dev-accounts --role admin
```
An existing admin is never demoted. Scripts may set `SCENESEEN_OPERATOR_PASSWORD` (and `SCENESEEN_OPERATOR_EMAIL`).

## Basics
| | |
|---|---|
| `GET /ops/me` | `{id,email,name,role,studio_org_id,max_video_mb,chunk_mb}` |
| `GET /ops/organizations?kind=production\|brand` | `{items:[{id,name,kind,slug,builtin}]}` |

## 1. Content
Shows: `kind` is `series | movie | standalone`. A movie or standalone is created with its single season 1 / episode 1 (named after the show); series start empty.

| | |
|---|---|
| `GET /ops/shows?q&kind&org_id` | list (searches title and Arabic title) |
| `POST /ops/shows` | create |
| `GET /ops/shows/{id}` | with `seasons[].episodes[]` |
| `PATCH /ops/shows/{id}` | `title,title_ar,description,release_date,year,credit` (kind cannot change) |
| `PUT /ops/shows/{id}/poster` | multipart `image` |
| `POST /ops/shows/{id}/seasons` | `{number}`; 409 if it exists |
| `POST /ops/shows/{id}/episodes` | `{season=1,number,title,title_ar,description,release_at}`; movie/standalone: only 1/1 |
| `GET /ops/episodes?q&status&show_id&org_id&has_video` | list across organisations |
| `GET /ops/episodes/{id}` | detail, `rights`, latest `job`, `open_uploads` |
| `PATCH /ops/episodes/{id}` | `title,title_ar,description,release_at` |
| `PUT /ops/episodes/{id}/rights/{scope}` , `DELETE` | `scope`: analyse, retain, publish, commercialise |
| `POST /ops/episodes/{id}/analyse` | 202 job; needs `analyse` rights and a video |

```
POST /ops/shows
{"title":"Layali Cairo","title_ar":"ليالي القاهرة","kind":"series","description":"Nights in the city","release_date":"2026-03-01"}
-> 201 {"id","title","title_ar","slug","kind":"series","description","release_date":"2026-03-01","year":2026,"poster_url":null,"org_id","org_name":"SceneSeen Studio","episodes":0,...}

PUT /ops/episodes/{id}/rights/analyse    {"grantor":"Delta Films","reference":"Contract 7","valid_until":null}
```

### Upload (resumable)
Types: MP4, MOV, MKV, WebM (checked by extension, container bytes and an FFmpeg probe; note: the probe uses the bundled FFmpeg, not `ffprobe`). Max size `MAX_VIDEO_MB` (default 4096). A rights grant is required; record it in the same call.
```
1) POST /ops/episodes/{id}/uploads
   {"filename":"ep1.mp4","size":734003200,"sha256":"<optional, 64 hex>","rights":{"grantor":"Delta Films","reference":"Contract 7"}}
   -> 201 {"id":"<upload>","received":0,"size":...,"status":"open","complete":false,"chunk_max_bytes":67108864}
   (the same sha256 already on this episode -> 200 {"status":"unchanged"}; on another episode -> 409 duplicate_video)
2) PUT /ops/uploads/{upload}/chunks?offset=0        raw body, <= 64 MB, strictly in order
   -> 200 {"received":8388608,...}
   wrong offset -> 409 {"error":{"code":"offset_mismatch","received":8388608}}   (resume there)
   re-sending a stored chunk -> 200, ignored.   GET /ops/uploads/{upload} tells where to resume.
3) POST /ops/uploads/{upload}/complete   {"analyse": true}     (body optional)
   -> 200 {"sha256","duration","width","height","bytes","unchanged":false,"episode_id","analysis_job":{...}|null}
   not all bytes yet -> 409 {"code":"incomplete","received","size"}
4) DELETE /ops/uploads/{upload}   -> 204 (cancel; deletes the partial file)
```
Duplicate (sha256 over the whole file, at init if announced, always at complete):
```
409 {"error":{"code":"duplicate_video","message":"This exact video is already attached to Layali Cairo, season 1 episode 2.",
     "existing_episode":{"episode_id","show_id","show_title","season":1,"episode":2,"title","org_id","label"},"sha256":"..."}}
```
Other errors: `415` unsupported or corrupt, `413` too large, `422 checksum_mismatch`, `409 rights_missing`, `507 insufficient_storage`. One open upload per episode (a new one replaces it); stale ones expire after 48 h. One-shot alternative: `PUT /ops/episodes/{id}/video?filename=ep1.mp4` (raw body, up to MAX_VIDEO_MB). The Studio `PUT /studio/episodes/{id}/video` now also hashes and answers 409 `duplicate_video` (it names the other episode only if the caller may see it). Videos uploaded before this change have no hash: `python -m backend video-hashes`.

## 2. Processing queue
| | |
|---|---|
| `GET /ops/jobs?status&kind&episode_id&brand_id` | all jobs, newest first |
| `GET /ops/jobs/summary` | counts by status and kind, `oldest_queued_seconds` |
| `GET /ops/jobs/{id}` | one job |
| `GET /ops/jobs/{id}/log?after=<id>&limit` | append-only lines; tail with `after=next_after` |
| `POST /ops/jobs/{id}/cancel` | queued: cancelled now; running: stops at its next progress report |
| `POST /ops/jobs/{id}/retry` | failed/cancelled only; ingestion jobs get a fresh run |

```
{"id","kind":"analyse_episode","status":"running","stage":"detect","progress":0.61,"attempts":1,"max_attempts":3,"error":null,
 "created_at","started_at","finished_at":null,"elapsed_seconds":412.3,"worker":"host:123",
 "versions":{"app":"1.0.0","product_model":"openclip/...","frame_model":"dinov2-small/...","pipeline":"<config hash>"},
 "episode":{"id","label":"Layali S1 E2","show_id","status"},"brand":null,"run_id":null,"log_lines":14,"result":{}}
```
Kinds: `analyse_episode`, `similar_episode`, `embed_brand`, `ingest_source`. For handlers: `jobs.log(job_id, "message", level="info")` or `ctx.log(...)` (own transaction, never raises, masks tokens/passwords, max 5000 lines per job). Recovery after a restart is the lease: a running job whose worker vanished is resumed by the next worker once its lease (90 s) lapses; after 3 attempts it fails with an explanation (test: `test_a_worker_that_died_is_recovered_after_restart`).

## 3. Brand Data Hub
Brands: `GET/POST /ops/brands`, `GET/PATCH/DELETE /ops/brands/{id}`, `PUT /ops/brands/{id}/logo` (multipart `image`). Fields `name, description, website, price_tier, visible`, optional `org_id` on create. `DELETE` is refused (409) while any of its products is used in an identification: hide it instead.

Sources: `GET /ops/adapters` (kinds, defaults, user agent), `GET /ops/sources?brand_id&kind`, `POST /ops/brands/{id}/sources`, `GET/PATCH/DELETE /ops/sources/{id}`.
```
POST /ops/brands/{id}/sources
{"kind":"shopify","url":"https://brand.com","settings":{"delay_seconds":2,"max_images":4,"download_images":true},"enabled":true}
kinds: shopify | woocommerce | feed | csv | json | manual | scraper:inyourshoe | scraper:novencci | scraper:ystudios
settings: delay_seconds (>=1), max_pages, max_products, max_images, download_images, images_if_robots_unreadable, format (csv: template|shopify|woocommerce), currency, mapping (feed: {"title":"label",...})
```
Runs: `POST /ops/sources/{id}/sync` (202; asking again while one waits returns the waiting run), `POST /ops/sources/{id}/upload` (multipart `file`, csv/json kinds, max `MAX_CSV_MB`), `GET /ops/runs?brand_id&source_id&status`, `GET /ops/runs/{id}`, `POST /ops/runs/{id}/cancel`.
```
GET /ops/runs/{id}  (poll every second or two)
{"id","source_id","brand_id","job_id","status":"running","stage":"downloading images","progress":0.71,
 "discovered":240,"created":12,"updated":30,"unchanged":198,"duplicates":0,"failed":0,"images_downloaded":31,"images_failed":1,
 "embedded":0,"embedding_pending":31,"embed_job_id":null,"error_count":1,
 "errors":[{"item":"image","reason":"https://...jpg: robots.txt disallows this path: /img/a.jpg"}],"log":["14:02:11 started: shopify for Nile"],
 "robots":{"https://brand.com":{"state":"read|absent|unreadable","detail":"...","proceeded":true}}}
```
Rules each run follows: only the SSRF-safe fetcher (public addresses, redirects re-checked, size caps); at least `INGEST_MIN_DELAY` seconds (default 1) between requests to one host, in all runs of a process; robots.txt read once per host and its Disallow honoured (`urllib.robotparser`: `*`/`$` wildcards inside paths are not understood by it and are treated literally); robots.txt unreadable (5xx/401/403/network) permits only the Shopify/WooCommerce JSON endpoints (and images only if the source sets `images_if_robots_unreadable`), recorded under `robots`; a 404 robots.txt means no restrictions; User-Agent `SceneSeenBot/1.0 (+WEB_URL; ...)`; a 401/403/429 answer fails the run, nothing is worked around. Upsert is incremental (hash of the source row; unchanged rows are not rewritten and keep `updated_at`); new/changed rows are classified with `catalogue.describe`; images are re-encoded and stored; then `embed_brand` is queued. Products a full run no longer lists get `sync_issue = missing_from_source` (never deleted). Not done: HEAD-checking every product link (only "missing from source" is flagged).

## 4. Product catalogue
Filters (list and export): `q` (title/sku), `brand_id`, `umbrella`, `type` (or `unknown`), `colour`, `price_min`, `price_max`, `available`, `visible`, `embedding=ready|waiting|failed|none`, `has_images`, `archived=exclude(default)|only|include`, `issue=no_image|unknown_type|no_price|broken_link|duplicate`, `source_id`; `sort=updated|created|title|price|brand`, `order=asc|desc`.

| | |
|---|---|
| `GET /ops/products` | rows with `issues[]`, `embedding_status`, `images[]`, `archived` |
| `GET /ops/products/{id}` | one |
| `PATCH /ops/products/{id}` | `title,category,description,url,price,compare_at_price,currency,sku,colors,available,visible,product_type` (explicit type overrides the classifier; a type change clears vectors and queues re-embedding; an identity change reopens approved placements) |
| `POST /ops/products/{id}/archive` , `/unarchive` | archived = `moderation: "archived"`: invisible and unmatchable everywhere (all public and matching queries require `approved`); survives re-imports; unarchive restores the previous moderation |
| `POST /ops/products/bulk` | `{"ids":[<=500],"action":"hide\|unhide\|archive\|unarchive\|reembed\|set_type","product_type":"jacket"}` -> `{requested,found,changed,not_found,embed_jobs}` |
| `GET /ops/products/export?format=csv\|json` + filters | up to 50,000 rows; CSV is formula-safe |
| `GET /ops/products/quality?brand_id` | counts: `no_image, unknown_type, no_price, broken_link, duplicate_title, duplicate_image, duplicate, not_embedded, hidden, archived` |
| `POST /ops/products/reclassify` | `{"brand_id":null,"apply":false}` |

Duplicates: same brand and same normalised title (lower-case, non-word characters removed), or the same image sha256 on another product.

### Migration note: re-classification (fixes "T-shirt" filed as shirt)
Old rows keep the type they were given when imported. No re-import is needed:
```
python -m backend reclassify [--brand SLUG]            # dry run: prints counts, transitions, a sample
python -m backend reclassify [--brand SLUG] --apply    # writes, queues embed_brand per brand
POST /ops/products/reclassify {"apply": false}         # same, as an endpoint; first the dry run, then {"apply": true}
-> {"dry_run","applied","scanned","changed","type_changes","colour_only_changes","kept_unrecognised","placements_reopened",
    "transitions":[{"from":"shirt","to":"tshirt","count":41}],"sample":[{product_id,title,from_type,to_type,placements_reopened,...}],"embed_jobs":[...]}
```
Notes: a product the rules no longer recognise keeps its type; products whose type changed are re-embedded (the garment crop depends on the type); because the type is part of a product's identity, **approved placements of a product whose type changes are reopened for review and leave Exact until re-approved** (the dry run shows the count per product); an explicit `PATCH product_type` override is replaced by the next `--apply` if the classifier now disagrees.

## 5. System health
`GET /ops/health` -> `status ok|degraded` plus `database {ok,latency_ms,migration,server,pgvector}`, `storage {kind,path,disk_free_gb,disk_total_gb,disk_used_percent,warning,open_upload_bytes}`, `worker {alive,heartbeat_age_seconds,workers[{worker,host,pid,seconds_ago,alive,current_job_id}],running_jobs_with_live_lease,warning?}`, `queue {queued,running,done,failed,cancelled,oldest_queued_seconds,expired_leases}`, `ai {enabled,models[{name,version,loaded_in_api_process,available}]}`, `recognition_index {reference_frames,frames_with_vectors,episodes_indexed,published_episodes_indexed,avg_frames_per_episode,last_indexed_at,frame_models}`, `versions {app,python,platform,migration,product_model,frame_model,pipeline,ingest_user_agent,environment,auth_provider}`. Workers report every ~10 s (`worker_heartbeats`); alive = seen in the last 45 s. Status is `degraded` when jobs wait and no worker has reported, or disk is low. Model "loaded" is per process: a separate worker loads its own copy.

`GET /ready` (public) also reports `recognition {enabled, reference_frames, index_available, models_loadable, weights_found, hf_home}`.

## Environment
`INGEST_MIN_DELAY` (seconds, default 1), `MAX_VIDEO_MB`, `MAX_CSV_MB`, `HF_HOME` (default `~/.cache/sceneseen-hf` when that folder exists; set before start-up). A model that cannot load during a scan answers `503 ai_unavailable`; error responses (including 500) carry CORS headers for allowed origins.

---

# Update 3 Dec (second brief): roles, brand lifecycle, publication, imports, events, analytics

## Roles (enforced in the backend)
viewer · brand member (per brand: owners have everything, other members have `can_catalogue` and `can_analytics`) · production operator (`operator`) · administrator (`admin`).
- **operator or admin:** content (`/ops/shows|episodes|uploads|organizations|me`), processing queue (`/ops/jobs*`, but operators do not see or touch `embed_brand` and `ingest_source` jobs), labs (`/ops/labs` of the AI agent).
- **admin only (Control):** `/ops/brands*`, `/ops/sources*`, `/ops/runs*`, `/ops/adapters`, `/ops/products*`, `/ops/health`, `/ops/analytics/platform`, `/admin/*`.
- Brands see only their own data: `Access.brand(id, "catalogue"|"analytics")`; a missing permission is `403 permission_missing`; another brand is `404`. Pending, rejected, info-requested and suspended organisations have no brand access at all.
- Business and Control share ONE catalogue service: `catalogue.upsert`, `services/importer.py` (preview/confirm/bulk images/templates), `services/ingest.py` (sources, scrapers), the same `products` table and the same embedding job. Control routes only choose the brand; they add no logic.

## Brand lifecycle
`POST /organizations` (kind brand): `name, website, description, categories[], contact_name, contact_phone, ownership_evidence, requested_integration (csv_upload|xlsx_upload|shopify|woocommerce|feed|api|none)` -> `pending`. A brand with the same normalised name or website host is refused: `409 duplicate_brand` (for an imported, claimable brand the answer carries `existing_brand` so the applicant can claim it).
- Applicant: `GET/PATCH /organizations/{id}/application` (back to `pending` after an information request), `PUT /organizations/{id}/logo`.
- Admin: `POST /admin/organizations/{id}/decision {action: approve|reject|request_info|suspend|reinstate, note, adopt_brand_id?}`. Notes are required for reject, request_info, suspend and are shown to the applicant. Approving a brand application creates its brand from the application, or adopts an imported brand (`adopt_brand_id`). Every decision is audited.
- Admin creation: `POST /ops/brands` (lands in the built-in "SceneSeen Catalogue" organisation = an imported brand: no owner, never a partner).
- Ownership: `POST /admin/brands/{id}/owner {org_id, note}` (verified assignment). Claims: `POST /claims {brand_id, org_id, evidence}` by an owner of an approved brand organisation (only imported brands can be claimed), `GET /claims`, admin `GET /admin/claims`, `POST /admin/claims/{id}/decision {approve, note}`.
- Team: `PUT /admin/organizations/{id}/members {email, role, can_catalogue?, can_analytics?}` (owners and admins), `GET .../members` shows both flags.
- **Partner flag:** `partner_verified` is false for every brand until an admin sets it with a note (`PUT /admin/brands/{id}/partner`). Approval, ownership and claims never set it. All public brand and product JSON carry it; no public text calls an unverified brand a partner.

## Product schema and publication
New fields: `title_ar, subcategory, attributes (JSON), validation_status (valid|attention|invalid), validation_issues[], publication_status`, image `provenance`, `ai_supported_type` (false = stored only, the classifier does not know the type). `external_id` is `source_id`, unique per brand; `(brand_id, sku)` is unique where a SKU exists (a second holder in an import keeps no SKU and gets the warning `duplicate_sku`).
- **publication_status** (column `moderation`): `published` (approved), `pending_review`, `unpublished`, `removed` (emergency), `rejected`, `archived`. Only `published` is ever listed, searched, matched or recommended (`similar.sellable`). It is independent of the brand's approval.
- **A product can only be published with a title, a valid http(s) link and at least one real stored image** (`no_title`, `bad_url`, `no_image` block; `no_price`, `unknown_type`, `duplicate_sku` are warnings). Imported products start as `pending_review` until an image is stored (download, upload, bulk) and, under the brand's `publication_policy`, `auto` publishes them at that moment (`publication.refresh`, run after image arrival and embedding), `manual` waits for an administrator. Default policy is `auto`; set per brand with `PATCH /ops/brands/{id} {"publication_policy": "manual"}`.
- Admin: `POST /ops/products/{id}/publication {action: publish|unpublish|remove|restore|reject, note}` (409 `not_publishable` lists the blocking issues; `remove` is the emergency removal and only `restore` followed by `publish` brings it back); bulk `publish|unpublish`; list filters `publication=` and `validation=`; `GET /ops/products/quality`.
- Scale: indexes on `(brand_id, moderation, updated_at)`, `(moderation, product_type)`, `(brand_id, sku)` unique, `image sha256`, `event created_at`; trigram GIN indexes on lower(title) and lower(sku) are created when the server has `pg_trgm` (Supabase and most servers; the embedded dev server does not). All lists are paginated (max 100); exports stream 50,000 rows at most.

## Imports (Business and Control, one pipeline)
Business: `/brand/{id}/imports/preview`, `/imports/confirm`, `/images/bulk` (needs the catalogue permission). Control: the same under `/ops/brands/{id}/...`. Also `/brand/{id}/imports` (CSV in the Shopify, WooCommerce or SceneSeen template format), sources, feeds, scrapers and periodic sync (above).
```
POST /brand/{id}/imports/preview   multipart file (CSV or XLSX), optional mapping = JSON {"title":"Name","sku":"Code","url":"Link",...}
-> {"preview_id","columns","mapping","suggested_mapping","fields","required":["title","url"],"missing_required":[],"total_rows","valid_rows","invalid_rows",
    "errors":[{"row":3,"reason":"no title"}],"warnings":[...],"sample":[{"row","title","sku","price","images","detected_type"}],"can_confirm","writes_nothing":true}
POST /brand/{id}/imports/confirm   {"preview_id","mapping"?}  -> 201 {created, updated, errors[], job: embed_brand}   (one use; same brand and person only)
GET  /brand/template.xlsx  /brand/template.csv  /brand/example.csv     (public templates and an example)
POST /brand/{id}/images/bulk       multipart files[]: images or a zip, named SKU.jpg, SKU-2.jpg, SKU_front.png (SKU or external id, case-insensitive)
-> {"received","added","matched":[{file,product_id,status}],"unmatched":[{file,reason}],"errors":[...]}
```
Columns: external_id, sku, title (required), title_ar, description, category, subcategory, price, compare_at_price, currency, url (required), image_urls (`|` separated), colour, size, available, attributes (`key=value;key=value`). Every row is imported or listed with its row number: nothing is dropped silently. XLSX: first sheet, formulas are not evaluated, zip bombs refused (openpyxl, MIT). Zip uploads: at most 500 files and 200 MB unpacked, flat names only, no paths, no nested archives, every image decoded and re-encoded.
Pipeline after any import or update: validate, normalise, classify (`catalogue.describe`), deduplicate (`external_id`, `sku`, image sha256), images (stored and re-encoded), embed (`embed_brand` job with real progress; embeddings are reused when image and model version are unchanged), publish by policy. Authorised periodic sync: set `settings.interval_hours` on an enabled source; the worker starts a run when due and nothing is queued (`ingest.schedule_due`).

## Events (one schema)
`POST /events` (public, 120 requests/minute/address) `{"events":[{event_id (client UUID), type, at?, session_id?, product_id?, scan_id?, scene_id?, object_id?, episode_id?, recommendation_id?, rec_type: exact|similar, rank?, surface?, visible_ratio?, visible_ms?}]}` (1 to 50) -> `{accepted, duplicates, rejected:[{event_id, reason}]}`.
- Client types: `impression, product_view, save, unsave, scan_started, scan_completed, scene_recognised, object_selected, qr_scan, episode_view`. Server-only: `recommendation_generated` (written at scan time with rank and type; an object nothing matched writes an `empty` one = unmet demand) and `store_click` (written by the redirect). Clients may not send those.
- **Impression visibility rule:** only counted when `visible_ratio >= 0.5` and `visible_ms >= 1000`; a recommendation that was merely generated is not an impression.
- Idempotent on `event_id`. The brand is derived from the product on the server; unknown or unpublished products are rejected. `session_id` is random and pseudonymous. No user id, address or photo is stored; brands never see identities. Retention `EVENT_RETENTION_DAYS` (default 400, minimum 30): the worker purges daily, or `python -m backend purge-events`.
- Shop: `GET /r/{product_id}?s=surface&l=exact|similar&e=episode&scan=&rec=&o=&rank=&sid=&camp=`. The destination is only the stored product link (http(s)); added parameters are `utm_source=sceneseen`, `utm_medium`, and `utm_campaign` (letters, digits, `-`, `_`); other parameters are validated and never choose the destination. The click is recorded with its context, a failed write never blocks the redirect. A click is never called a purchase. Conversion tracking (Shopify/WooCommerce webhooks, affiliate or server-to-server postbacks) is an interface to design later; nothing records purchases and no metric pretends to.

## Analytics
- **A. Verified screen exposure** (separate from B): `GET /brand/{id}/analytics/exposure?product_id&category&episode_id` -> appearances (product, show, season, episode, observed seconds), `scene_distribution`, totals. Only approved placements in published episodes; never Similar.
- **B. Discovery performance:** `GET /brand/{id}/analytics/discovery?start&end&product_id&category&episode_id&rec_type` -> totals (`recommendations_generated, attributed_scans, impressions, product_views, saves, saves_net, store_clicks, click_through_rate`), `exact_vs_similar`, `top_products`, `by_category`, `by_source_content`, `trend`, `definitions`, `unavailable` (purchases, conversion_rate, revenue, audience_reach, viewer_identities are `null`, never 0; CTR is `null` without impressions). `GET .../discovery.csv` downloads the same.
- Both need the `analytics` permission; an admin may read any brand (read-only, audited as `report.viewed`), also `GET /ops/brands/{id}/report` and the existing `/brand/{id}/report`.
- **Platform (admin):** `GET /ops/analytics/platform?start&end`: applications by status, products by publication status, embedding coverage, failed imports and runs, scans, recognition rate, recommendation coverage, impressions, views, clicks, top brands and categories and **unmet demand** (detected objects with nothing relevant, by category).

## Live Similar
Publication freezes what is on screen and the verified Exact identities; Similar is never stored in it (`snapshot.similar` is empty). Public scene and episode responses call `similar.live` per object (`services/livesim.py`) with an in-process cache keyed by the catalogue version, which every publish, unpublish, archive, import, edit and re-embed bumps (`publication.bump`). A product imported today appears for last week's episode; an unpublished or removed one disappears from the next response. Existing frozen `SimilarMatch` rows are no longer read by public routes.


## Scans: two paths in one response (4 Dec 2026)
`POST /scans` (multipart `image`, optional `kind`, `episode_id`, `surface`, `session_id`) runs two paths side by side and always answers with both:
- **Path A, known scene:** recognition (scene, episode, `candidates`; Exact comes only from the recognised scene's verified placements). It has a time budget (`SCENESEEN_RECOGNITION_BUDGET_S`, default 4 s from the start of the request). If it does not finish, the scan carries on as an unknown scene (`outcome: "unknown"`, `reason` says recognition took too long, `discovery.recognition.status: "timeout"`).
- **Path B, any scene:** objects in the photo (clothing worn by people, accessories, electronics, furniture; each with its own box and crop) and **live Similar** from the whole published catalogue, strict kind first. Always runs, recognised or not.

Response (unchanged keys: `id, outcome, reason, candidates, episode, scene, detected_items, detection_note, processing_ms, created_at, scan_token`) plus
`discovery: {mode: "known"|"unknown", recognition: {status: "recognised"|"ambiguous"|"unknown"|"timeout"|"manual", ms}, objects: {source: "photo", count}, similar: {source: "live_catalogue", count}, timings_ms: {detection, recognition, similar}}`. `mode` is "known" only when the scene was recognised. `GET /scans/{id}` returns the same `discovery`. `detected_items[]` is `{label, category, detection_confidence, box [x1,y1,x2,y2 as fractions], message, similar: [{label: "Similar", similarity, product}]}`; cosine `similarity` is never a probability. Objects with no relevant product have `similar: []`, a `message`, and an `empty` recommendation event (unmet demand).

### Region search
`POST /scans/{scan_id}/region` (multipart `image` = the JPEG/PNG/WebP crop the viewer drew, cropped on the device; optional form `label` (<= 80 chars, e.g. the tapped item's label or the viewer's word), `surface` (web|mobile, default mobile), `session_id`). Authorised like `GET /scans/{id}`: the signed-in owner, or a guest with header `x-scan-token`; anyone else gets 404. Rate limit 40 per minute. Image limits as scans (8 MB, JPEG/PNG/WebP, >= 32 px). The crop is processed in memory, never stored, and does not create a scan.
Response `200 {"item": {"label": str, "category": str|null, "similar": [<as detected_items[].similar>], "message": str|null}}`. The kind of thing is read from `label` when it names a catalogue kind ("jacket", "tank top"), else the crop is classified as clothing (FashionCLIP zero-shot), else the taxonomy objects are searched inside it; if nothing is recognisable `similar` is `[]`, `category` may be `null` and `message` says so (no filler). Each call records `recommendation_generated` events (rank, product, `recommendation_id = "<scan_id>:r<n>"`) or one `empty` event. Errors: 404 (scan), 413/415/422 (image), 429, 503 `ai_unavailable`.

### Labs
`POST /labs/scene-objects` (operator): every clothing proposal (source `owl` | `person-upper` | `person-lower`, detector score, clothing margin, accepted, type) plus the final objects and the active rule. `POST /labs/similarity` accepts `scene=true` to rank like a scan does for a crop of a photo or film frame.
