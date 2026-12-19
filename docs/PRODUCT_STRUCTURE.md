# Product structure and requirements (owner briefs of 3 Dec 2026)

This is the binding checklist. Each line gets a state and evidence in `docs/FUNCTIONAL_AUDIT.md`.

## Structure: one backend, one database, one AI engine

| Surface | Who | Where |
|---|---|---|
| Consumer mobile app | viewers only | `apps/mobile`. Tabs: Home, Discover, Scan, Saved, Profile. No admin or processing functions |
| Public website | viewers | `apps/web` (site) |
| **SceneSeen Studio** | production teams, internal content operators | `/studio`: content library (movies, series, seasons, episodes, standalone), upload, AI processing queue, scenes, detection and tracking, interactive review, product matching, evidence-based verification, publishing, Recognition Lab |
| **SceneSeen Business** | brands (own data only) | `/business`: dashboard, catalogue management, imports, images and variants, verified screen appearances, screen time, engagement, reports, team |
| **SceneSeen Control** | administrators | `/control`: brands (manual creation, applications, ownership, permissions), data sources, scrapers, scraping jobs, imports, global catalogue, classification and embeddings, index health, data quality, content and AI processing management, Similarity Lab, Recognition Lab, users and permissions, audit, system health, platform analytics |

Roles: viewer · brand member (per brand, with catalogue and/or analytics permission) · production operator · administrator. Enforced in the backend.

## AI pipelines (shared engine)

- **A. Video intelligence:** upload, shots, scenes, detection, tracking, individual crops, embeddings, matching, review, publication, recognition index.
- **B. Product intelligence:** import or permitted scraping, cleaning, dedup, classification, images, embeddings, searchable index. Runs automatically on import or update. Reuses embeddings when image and model version are unchanged.
- **C. Live recognition:** capture, screen preprocessing, scene recognition, objects, Exact and Similar, interactive results. Unknown scene: generic detection plus similar products when reliable.

## Catalogue and brands

- **Brand application:** name, logo, website, description, categories, contact, ownership evidence, requested integration. Pending until an admin approves, with no catalogue or analytics access before that.
- **Admin actions:** approve, reject, request information, create manually, assign verified ownership, grant or revoke catalogue and analytics permissions, suspend, manage team, audit.
- **Imported brands** (no account) are never shown as official partners. Approved brands can claim their imported catalogue after ownership verification. No duplicate brands.
- **Imports:** CSV, XLSX, JSON, Shopify and WooCommerce exports, feeds, authorised store APIs, bulk images with metadata, manual entry, existing scraper outputs. Templates and examples, column mapping, preview, row-level errors, valid rows imported, nothing dropped silently.
- **Scraping:** reusable adapters, existing scrapers integrated, start, monitor, retry, incremental sync, authorised periodic sync, upload external scraper output. Robots, terms, rate limits, no CAPTCHA or auth bypass, SSRF-safe, no claim that any site can be scraped.
- **Product schema:** external ID, SKU, EN and AR name, description, category and subcategory, attributes, variants, colours, sizes, price, currency, availability, URL, images with provenance, source, import and sync timestamps, embedding model and version, indexing, validation and publication status. Uniqueness, foreign keys, indexes, dedup. AI-supported categories are marked apart from stored-only ones.
- **Publication is separate from brand approval.** Policies: manual review, auto-publish for trusted brands, admin unpublish, emergency removal. Unpublished products never appear in public search or similarity results.
- **Scale:** more than 100,000 products. Paginated, indexed queries; never load the catalogue into a client.

## Similarity

- **Live and dynamic.** Similar products are retrieved from the current published catalogue, not frozen at processing or publication time, with correct invalidation. A product imported today can appear for an episode processed last week, without reprocessing.
- **Category-aware;** colour and shape where reliable. Never filler results. Cosine is never shown as a probability.
- **Exact only by verified evidence for a specific occurrence.** Never from a score. No brand attribution without evidence.
- **Ranking by relevance only.** No hidden partner boost. Sponsored results, if ever added, are labelled.

## Shopping and analytics

- **Shop:** validate product and URL, record an attributed click (product, brand, scan, recommendation context), redirect safely (no open redirect, http(s) only, authorised campaign parameters), never block the shopper on analytics, never call a click a purchase.
- **Events:** scan started and completed, scene recognised, object selected, recommendation generated vs impression (with a visibility rule), product viewed, saved and unsaved, shop clicked, QR scanned. Unique event ID (idempotent), timestamp, and the relevant IDs (product, brand, scan, scene, object, recommendation) with type Exact or Similar, rank, source content and a pseudonymous session. Dedup, retention, no viewer identity or scan images ever shown to brands.
- **Business analytics:**
  - A. Verified screen exposure: appearances, shows and episodes, observed screen time, scene distribution.
  - B. Discovery performance: attributed scans, impressions, views, saves, clicks, click-through rate, Exact vs Similar, top products, category demand, source content, trends.
  - Filters and downloadable reports, each metric defined, unavailable shown as unavailable.
- **Admin analytics:** brands, applications, products (published, indexed), failed imports, embedding coverage, scans, recognition rate, recommendation coverage, impressions, views, clicks, top brands and categories, **unmet demand** (objects with no relevant match).
- **Future conversions** (Shopify, WooCommerce, affiliates, server-to-server): interfaces documented only. No fake purchases.

## Acceptance tests (both briefs, through the real interfaces)

1. Brand applies → pending cannot manage a catalogue → admin approves → brand sees only its own workspace.
2. Brand imports a catalogue in Business. Admin imports another (permitted) brand in Control. Images and URLs validated, real embeddings, products published, visible in the global catalogue.
3. Admin opens Studio, uploads a new authorised video (`data/acceptance/the_office_hour_e1.mp4`), processes it, reviews scenes and objects, retrieves Similar products from the new catalogues, publishes.
4. **iPhone (owner):** scan the playing video → correct scene → select object → Similar products with real images → product page → save → Shop opens the right brand page.
5. The events are recorded. The right brand dashboard shows the engagement; another brand cannot see it.
6. Import one more relevant product after processing. It becomes eligible without reprocessing. Unpublish a product and it disappears from recommendations.
7. Restart and everything persists. An unindexed video is safely rejected or gets generic discovery.
