/** Shapes returned by backend/serializers.py and backend/routes/*. Change both together (tests/platform/test_contract.py checks them). */
export type ID = string;
export type Label = "exact" | "similar";
export type Surface = "web" | "mobile" | "widget" | "qr";
export interface Page<T> { items: T[]; total: number }

export interface BrandRef { id: ID; name: string; slug: string; partner_verified: boolean }
export interface Brand extends BrandRef { description: string; website: string | null; logo_url: string | null; price_tier: string | null }
/** demo = fictional demonstration brand; partner = verified by an admin with a note; catalogue = listed, not a verified partner. */
export type BrandStatus = "partner" | "catalogue" | "demo";
export interface BrandSummary extends Brand {
  status: BrandStatus; product_count: number; photos: string[]; focus: string[];
  /** Verified (Exact) appearances in published episodes only. */
  on_screen: { products: number; episodes: number; seconds: number };
}
/** One moment in a published episode: where on the frame (box, fractions) and when. */
export interface BrandMoment {
  scene: { id: ID; number: number; title: string }; frame_url: string | null; box: [number, number, number, number] | null; time: number; object: string;
  episode: EpisodeLine; show: Show; product: Product;
}
export interface BrandDetail extends BrandSummary {
  appears_in: { show: string; episodes: { season: number; episode: number; episode_id: ID }[] }[];
  /** A person verified this product in the scene. */
  appearances: (BrandMoment & { seconds: number | null })[];
  /** AI only: an unidentified object whose closest catalogue match is this brand's product. Never the same item. */
  similar_on_screen: (BrandMoment & { similarity: number })[];
}

export interface Product {
  id: ID; title: string; price: number | null; compare_at_price: number | null; currency: string; available: boolean; category: string;
  product_type: string | null; umbrella: string | null; colors: string[]; image_url: string | null; brand: BrandRef;
}
export interface Variant { id: ID; name: string; color: string | null; size: string | null; price: number | null; sku: string | null }
export interface ProductFull extends Product { description: string; images: string[]; sku: string | null; variants: Variant[] }
export interface ProductDetail extends ProductFull { verified_in: { episode: EpisodeLine; show: Show }[]; more: Product[]; store_path: string }

export interface Show { id: ID; title: string; title_ar: string | null; slug: string; kind: "series" | "movie"; synopsis: string; year: number | null; poster_url: string | null; credit: string | null }
export interface EpisodeLine { id: ID; season: number; number: number; title: string; duration: number | null }
export interface ShowDetail extends Show { seasons: { number: number; episodes: (EpisodeLine & { counts: { scenes: number; exact: number; objects: number }; thumb_url: string | null })[] }[] }

/** Exact = a person verified this very product with evidence, and it can still be shown. */
export interface Exact { label: "Exact"; brand: string | null; brand_id: ID | null; variant: string | null; verified_by: EvidenceKind; verified_at: string | null; product: Product }
/** The maker is verified, the exact item is not known (or no longer offered). Never shown as Exact. */
export interface BrandKnown { label: "Brand confirmed"; brand: string; brand_id: ID | null; verified_by: EvidenceKind; verified_at: string | null }
/** similarity is a cosine similarity, never a probability. Do not show it to viewers as a percentage. */
export interface Similar { label: "Similar"; similarity: number; product: Product }
export interface SceneObject { instance_id: ID; label: string; category: string; crop_url: string | null; first_seen: number; last_seen: number; appearances: number; exact: Exact | null; brand_known: BrandKnown | null; similar: Similar[]; spots: Spot[] }
/** Where the object was really observed: box = x1,y1,x2,y2 as fractions of the frame. Empty when no coordinates exist. */
export interface Spot { frame_url: string; time: number; box: [number, number, number, number] }
export interface Scene { id: ID; number: number; start: number; end: number; title: string; thumb_url: string | null; objects: SceneObject[]; exact_count: number; similar_count: number }
export interface EpisodeDetail extends EpisodeLine { show: Show; version: number; scenes: Scene[] }
export interface SceneDetail extends Scene { episode: EpisodeLine; show: Show }
export interface Home { demo: boolean; shows: Show[]; as_seen: Product[]; trending: Product[]; new_products: Product[] }
export interface Facets { umbrellas: { id: string; name: string; count: number; types: { id: string; name: string; count: number }[] }[] }
export interface SearchResult { episodes: (EpisodeLine & { show: Show })[]; shows: Show[]; products: Product[]; product_total: number; brands: BrandSummary[] }
export interface QRTarget { kind: "show" | "episode" | "scene"; path: string; code: string; campaign: string | null; episode_id?: ID; scene_id?: ID; show_slug?: string }

export interface ScanCandidate { show_id: ID; show_title: string; episode_id: ID; season: number; episode: number; scene_id: ID | null; scene_number: number | null; time: number; visual_similarity: number; matched_points: number }
export interface Scan {
  id: ID; outcome: "recognised" | "ambiguous" | "unknown" | "manual"; reason: string | null; candidates: ScanCandidate[];
  episode: (EpisodeLine & { show: Show }) | null; scene: Scene | null;
  detected_items: { label: string; category: string; detection_confidence: number; box: number[]; message: string | null; similar: Similar[] }[];
  /** Which path produced what: "known" (recognised scene) or "unknown" (objects found in the photo itself). */
  discovery?: { mode: "known" | "unknown"; recognition: { status: "recognised" | "ambiguous" | "unknown" | "timeout" | "manual"; ms: number | null }; objects: { source: string; count: number };
    similar: { source: string; count: number }; timings_ms: Record<string, number | null> };
  detection_note: string | null; processing_ms: number | null; created_at: string; scan_token?: string | null;
}
/** One object detected in the viewer's own photo. `box` = [x1, y1, x2, y2] as fractions of the uploaded image. */
export type DetectedItem = Scan["detected_items"][number];
/** Answer of `POST /scans/{id}/region`: look-alikes for an area the viewer selected on the photo. Never Exact. */
export interface RegionItem { label: string; category: string | null; similar: Similar[]; message: string | null }
export interface RegionResult { item: RegionItem }
export interface ScanSummary { id: ID; outcome: Scan["outcome"]; created_at: string; episode: Scan["episode"]; scene: { id: ID; number: number; thumb_url: string | null } | null; items: number }

export type OrgKind = "brand" | "production";
export interface OrgRef { id: ID; name: string; kind: OrgKind; status: "pending" | "approved" | "suspended"; role: "owner" | "member" | "stylist" }
export interface Me {
  id: ID; email: string; name: string; role: "viewer" | "verifier" | "operator" | "admin"; locale: "en" | "ar"; organizations: OrgRef[];
  /** True for accounts signed in through Supabase (no local password). Optional: older servers do not send it. */
  external?: boolean;
  /** Signed, expiring link to the profile picture; null when there is none. Optional: older servers do not send it. */
  avatar_url?: string | null;
}
export interface Session { access_token: string; refresh_token: string; token_type: "bearer"; expires_in: number; user: Me }

/* ---- studio */
export interface Job { id: ID; kind: string; status: "queued" | "running" | "done" | "failed" | "cancelled"; stage: string; progress: number; attempts: number; error: string | null; result: Record<string, unknown>; cancel_requested: boolean; created_at: string; finished_at: string | null; episode_id: ID | null; brand_id: ID | null }
export type EpisodeStatus = "draft" | "processing" | "review" | "published" | "unpublished";
export type GrantScope = "analyse" | "retain" | "publish" | "commercialise";
export interface StudioShow extends Show { org_id: ID; episodes: number }
export interface StudioShowDetail extends Show { org_id: ID; can_edit: boolean; seasons: { id: ID; number: number; episodes: (EpisodeLine & { status: EpisodeStatus; has_video: boolean })[] }[] }
/** One row of the Production upload page: an episode, its latest job and what the analysis found. */
export interface RecentUpload extends EpisodeLine { show: Show; status: string; has_video: boolean; analysis_version: string | null; created_at: string; job: Job | null; scenes: number; objects: number; thumb_url: string | null; can_edit: boolean }
export interface StudioEpisode extends EpisodeLine {
  status: EpisodeStatus; show: Show; org_id: ID; release_at: string | null; has_video: boolean; video_url: string | null; analysis_version: string | null;
  rights: { scope: GrantScope; grantor: string; reference: string; valid_until: string | null }[]; publication: { version: number; created_at: string; live: boolean } | null; job: Job | null;
  objects: Partial<Record<Review, number>>; can_edit: boolean; can_verify: boolean; can_approve: boolean;
}
export interface Timeline {
  duration: number | null;
  scenes: { id: ID; number: number; start: number; end: number; title: string; venue_hint: string | null; corrected: boolean; objects?: number; remaining?: number; thumb_url: string | null }[];
  shots: { id: ID; index: number; scene_id: ID | null; start: number; end: number; unique_group: string | null; is_representative: boolean; thumb_url: string | null }[];
}
export type Review = "suggested" | "confirmed" | "not_commercial" | "removed";
export type EvidenceKind = "stylist" | "production" | "brand" | "manual" | "scene_document";
export type PlacementStatus = "pending" | "approved" | "rejected" | "revoked" | "superseded" | "disputed";
export interface Placement { id: ID; instance_id: ID; status: PlacementStatus; brand_id: ID | null; brand: string | null; product: { id: ID; title: string } | null; variant: { id: ID; name: string } | null; evidence_kind: EvidenceKind; evidence: string; notes: string; submitted_by: ID | null; reviewed_by: ID | null; reviewed_at: string | null; created_at: string }
export interface Instance { id: ID; type_id: string; label: string; category: string; color: string | null; origin: "machine" | "human"; review: Review; commercial_relevance: number; detection_confidence: number | null; crop_url: string | null; appearances: number; observed: number; first_seen: number | null; last_seen: number | null; shot_ids: ID[]; placement: Placement | null; pending: Placement | null }
export interface Occurrence { id: ID; shot_id: ID; start: number; end: number; box: number[]; observed: boolean; detection_confidence: number | null; crop_url: string | null }
export interface InstanceDetail extends Instance { occurrences: Occurrence[]; similar: (Similar & { tier: "strict" | "broad" })[]; events: { action: string; detail: Record<string, unknown>; by: string | null; at: string }[]; identification_history: { action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; note: string; by: string | null; at: string }[] }
export interface PlacementInput { product_id?: ID | null; variant_id?: ID | null; brand_id?: ID | null; brand_text?: string | null; evidence_kind: EvidenceKind; evidence: string; notes?: string }
export interface Preview { exact: number; brand_only: number; waiting_for_approval: number; generic: number; scenes: number; missing_rights: GrantScope[] }
export interface QRCode { id: ID; code: string; kind: "show" | "episode" | "scene" | "campaign"; campaign: string | null; active: boolean; show_id: ID; episode_id: ID | null; scene_id: ID | null; url: string; app_url: string; created_at: string; svg_url: string; png_url: string; scans?: number }
export interface Evaluation { by_type: Record<string, Record<Review, number>>; totals: Record<Review, number>; decided: number; kept_share: number | null; added_by_people: number; edits: Record<string, number>; note: string }
export interface ObjectType { id: string; label: string; category: string; category_name: string }

/* ---- brand */
export interface BrandWork extends Brand { visible: boolean; org_id: ID; catalogue: { products: number; searchable_products: number; images: number; images_ready: number; images_failed: number }; job: Job | null }
export interface BrandProduct extends ProductFull { url: string; visible: boolean; moderation: "pending" | "approved" | "rejected" | "archived" | "unpublished" | "removed"; publication_status: "published" | "pending_review" | "unpublished" | "removed" | "rejected" | "archived"; validation_status: "valid" | "attention" | "invalid"; validation_issues: string[]; title_ar: string | null; subcategory: string | null; attributes: Record<string, string>; ai_supported_type: boolean; source_id: string; updated_at: string; image_status: { id: ID; url: string | null; source_url: string | null; status: "ready" | "waiting" | "failed"; error: string | null }[] }
export interface ProductInput { title: string; category?: string; description?: string; url: string; price?: number | null; compare_at_price?: number | null; currency?: string; sku?: string | null; colors?: string[]; available?: boolean; visible?: boolean; variants?: { name?: string; sku?: string | null; color?: string | null; size?: string | null; price?: number | null }[] }
export interface CatalogueImport { id: ID; format: string; filename: string; status: string; created: number; updated: number; errors: { row: number; reason: string }[]; created_at: string; job?: Job }
export interface BrandPlacement { id: ID; status: PlacementStatus; object: string; product: { id: ID; title: string } | null; variant: string | null; show: Show; episode: EpisodeLine; evidence_kind: EvidenceKind; verified_at: string | null; observed_seconds: number | null;
  /** Optional (newer servers): merged [start, end] seconds on screen, the episode length, and the frame/crop of the longest appearance (signed, expiring). */
  spans?: [number, number][]; duration?: number | null; first_seen?: number | null; frame_url?: string | null; crop_url?: string | null; box?: number[] | null }
export interface Counts { impression: number; product_view: number; store_click: number; save: number; scan: number; qr_scan: number; click_through_rate: number | null }
export interface BrandReport { demo: boolean; markers: { date: string; label: string }[]; brand_id: ID; start: string; end: string; engagement: Counts; engagement_exact: Counts; engagement_similar: Counts; products: (Counts & { product_id: ID; title: string; similar_impressions?: number })[]; episodes: (Counts & { episode_id: ID; show: string; season: number; episode: number })[]; daily: { date: string; impressions: number; views: number; clicks: number }[]; observed_screen_time: { product_id: ID | null; product: string | null; episode_id: ID; show: string; season: number; episode: number; seconds: number; appearances: number }[]; unavailable: string[]; definitions: Record<string, string>; insights: string[] }

/* ---- admin */
export interface AdminUser { id: ID; email: string; name: string; role: Me["role"]; active: boolean; created_at: string; last_login_at: string | null; organizations: { id: ID; name: string; role: string; kind: OrgKind }[] }
export interface Org { id: ID; kind: OrgKind; name: string; slug: string; status: OrgRef["status"]; contact_email: string | null; created_at: string; application?: Record<string, unknown>; members: { user_id: ID; email: string; name: string; role: OrgRef["role"] }[] }
export interface OrgWithInvitation extends Org { invitation: { email: string; role: OrgRef["role"]; url: string; valid_days: number } | null }
export interface VerificationItem extends Placement { object: string; crop_url: string | null; product_detail: Product | null; show: Show; episode: EpisodeLine; submitted_by_name: string | null; own_submission: boolean }
export interface AuditEntry { id: number; at: string; actor: string | null; action: string; entity: string; entity_id: string | null; detail: Record<string, unknown> }
export interface Overview { days: number; engagement: Counts; daily: { date: string; events: number }[]; counts: Record<"users" | "brands" | "products" | "shows" | "published_episodes" | "approved_placements" | "pending_placements" | "disputed_placements" | "pending_organizations" | "failed_jobs" | "open_messages", number> }
export interface Health { database: string; migration: string; ai: string; auth_provider: string; storage: string; environment: string; disk_free_gb: number; disk_warning: boolean; queue: Partial<Record<Job["status"], number>>; workers: string[]; stuck_jobs: ID[] }
export interface Message { id: ID; topic: string; name: string; email: string; message: string; created_at: string; handled: boolean }
