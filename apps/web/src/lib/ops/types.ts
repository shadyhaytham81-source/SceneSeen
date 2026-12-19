import type { Job, Page } from "@sceneseen/api-client";

export type ShowKind = "series" | "movie" | "standalone";
export interface OpsMe { id: string; email: string; name: string; role: string; studio_org_id: string; max_video_mb: number; chunk_mb: number }
export interface OpsOrg { id: string; name: string; kind: "production" | "brand"; slug: string; builtin: boolean }
export interface OpsShow { id: string; title: string; title_ar: string | null; slug: string; kind: ShowKind; synopsis: string; description: string; year: number | null; release_date: string | null; poster_url: string | null; credit: string | null; org_id: string; org_name: string | null; episodes: number | null; created_at: string }
export interface OpsEpisodeRow { id: string; show_id: string; show_title: string; show_kind: ShowKind; org_id: string; season: number; number: number; title: string; title_ar: string | null; description: string; release_at: string | null; status: "draft" | "processing" | "review" | "published" | "unpublished"; duration: number | null; has_video: boolean; video_bytes: number | null; video_sha256: string | null; analysis_version: string | null; created_at: string }
export interface OpsShowDetail extends OpsShow { seasons: { id: string; number: number; episodes: OpsEpisodeRow[] }[] }
export interface UploadSession { id: string; episode_id: string; filename: string; size: number; received: number; status: "open" | "completed" | "cancelled" | "expired"; complete: boolean; chunk_max_bytes: number; created_at: string; updated_at: string }
export interface OpsEpisodeDetail extends OpsEpisodeRow { rights: { scope: string; grantor: string; reference: string; valid_until: string | null }[]; job: OpsJob | null; open_uploads: UploadSession[] }
export interface UploadUnchanged { status: "unchanged"; message: string; episode_id: string; sha256: string }
export interface UploadDone { duration: number | null; width?: number; height?: number; bytes: number; sha256: string; unchanged: boolean; episode_id: string; analysis_job: OpsJob | null }

export interface OpsJob extends Omit<Job, "created_at"> {
  max_attempts: number; worker: string | null; created_at: string; started_at: string | null; elapsed_seconds: number | null; versions: Record<string, string>; run_id: string | null;
  episode: { id: string; label: string; show_id: string; show_title: string; season: number; number: number; status: string } | null; brand: { id: string; name: string; slug: string } | null; log_lines: number | null;
}
export interface JobLogLine { id: number; at: string; level: string; message: string }
export interface JobSummary { by_status: Record<"queued" | "running" | "done" | "failed" | "cancelled", number>; by_kind: { kind: string; status: string; count: number }[]; oldest_queued_seconds: number | null }

export interface OpsBrand { id: string; name: string; slug: string; partner_verified: boolean; description: string; website: string | null; logo_url: string | null; price_tier: "budget" | "mid" | "premium" | null; visible: boolean; org_id: string; imported: boolean; publication_policy: "manual" | "auto"; products: number; sources: number; last_sync_at: string | null; created_at: string }
export interface SourceSettings { interval_hours?: number; delay_seconds?: number; max_pages?: number; max_products?: number; max_images?: number; download_images?: boolean; images_if_robots_unreadable?: boolean; format?: "template" | "shopify" | "woocommerce"; currency?: string; mapping?: Record<string, string> }
export interface RunOut { id: string; source_id: string | null; brand_id: string; job_id: string | null; status: "queued" | "running" | "done" | "failed" | "cancelled"; trigger: string; created_at: string; started_at: string | null; finished_at: string | null; discovered: number; created: number; updated: number; unchanged: number; duplicates: number; failed: number; images_downloaded: number; images_failed: number; embed_job_id: string | null; error_count: number; embedded?: number; embedding_pending?: number; stage?: string | null; progress?: number | null; errors?: { row?: number; reason?: string; url?: string; message?: string }[]; log?: (string | { at?: string; message?: string })[]; robots?: Record<string, unknown> }
export interface OpsSource { id: string; brand_id: string; kind: string; url: string | null; settings: SourceSettings; enabled: boolean; last_sync_at: string | null; last_status: string | null; created_at: string; last_run: RunOut | null }
export interface OpsBrandDetail extends OpsBrand { images: { total: number; embedded: number; failed: number }; sources_list: OpsSource[] }
export interface Adapter { kind: string; label: string; input: "url" | "file" | "none" | "optional url"; example?: string; note?: string; settings?: Record<string, unknown> }
export interface Adapters { items: Adapter[]; defaults: SourceSettings; min_delay_seconds: number; user_agent: string }

export type Issue = "no_image" | "unknown_type" | "no_price" | "broken_link" | "duplicate";
export interface OpsProduct {
  id: string; brand: { id: string; name: string; slug: string; visible: boolean }; title: string; category: string; description: string; product_type: string | null; umbrella: string | null; colors: string[]; sku: string | null; price: number | null; compare_at_price: number | null; currency: string; url: string; available: boolean; visible: boolean; archived: boolean; moderation: string; archived_at: string | null; source_id: string | null; source_ref_id: string | null; sync_issue: string | null; last_seen_at: string | null; created_at: string; updated_at: string;
  publication_status: "published" | "pending_review" | "unpublished" | "removed" | "rejected" | "archived"; validation_status: "valid" | "attention" | "invalid"; validation_issues: string[];
  embedding_status: "ready" | "waiting" | "failed" | "none"; image_count: number; issues: Issue[]; images: { id: string; url: string | null; source_url: string | null; sha256: string | null; error: string | null; status: string }[]; variants: { id: string; name: string; sku: string | null; color: string | null; size: string | null; price: number | null }[];
}
export interface Quality { total: number; archived: number; no_image: number; unknown_type: number; no_price: number; broken_link: number; duplicate_title: number; duplicate_image: number; duplicate: number; not_embedded: number; hidden: number }
export interface Reclassify { dry_run: boolean; applied: boolean; scanned: number; changed: number; type_changes: number; colour_only_changes: number; kept_unrecognised: number; placements_reopened: number; transitions: { from: string | null; to: string | null; count: number }[]; sample: { product_id: string; brand_id: string; title: string; category: string; from_type: string | null; to_type: string | null; from_colors: string[]; to_colors: string[]; placements_reopened: number }[]; embed_jobs: string[] }
export interface BulkResult { requested: number; found: number; changed: number; not_found: number; embed_jobs: string[] }

export interface OpsHealth {
  status: string; checked_at: string;
  database: { ok: boolean; latency_ms?: number | null; migration?: string | null; server?: string; pgvector?: string | null };
  storage: { kind: string; path: string; disk_free_gb: number; disk_total_gb: number; disk_used_percent: number; warning: boolean; open_upload_bytes: number };
  worker: { alive: boolean; heartbeat_age_seconds: number | null; workers: { worker: string; host: string; pid: number; last_seen_at: string; seconds_ago: number; alive: boolean; current_job_id: string | null }[]; running_jobs_with_live_lease: number; inline: boolean; warning?: string };
  queue: { queued: number; running: number; done: number; failed: number; cancelled: number; oldest_queued_seconds: number | null; expired_leases: number };
  ai: { enabled: boolean; models: { name: string; version: string | null; loaded_in_api_process: boolean; available: boolean }[]; note: string };
  recognition_index: { reference_frames: number; frames_with_vectors: number; episodes_indexed: number; published_episodes_indexed: number; avg_frames_per_episode: number; last_indexed_at: string | null; frame_models: string[] };
  versions: Record<string, string | null>;
}
export type { Page };

/* ---- labs (backend/routes/labs.py) */
export interface SimilarityModel { id: string; dim: number; license: string; installed: boolean; active: boolean; stored_in_database: boolean; similarity_floor: number }
export interface SimilarityResult {
  query: { kind: "upload" | "occurrence"; occurrence_id?: string; instance_id?: string; type: string | null; label: string; color: string | null; umbrella: string | null };
  model: string; model_version: string; is_active_model: boolean; similarity_floor: number | null; candidate_count: number; message: string | null;
  results: { rank: number; label: "Similar"; similarity: number; tier: "strict" | "broad"; product: import("@sceneseen/api-client").Product }[];
  latency_ms: { decode: number; embed: number; search: number; total: number };
}
export interface RecognitionScene { show_id: string; show_title: string; episode_id: string; season: number; episode: number; scene_id: string | null; scene_number: number | null; time: number; visual_similarity: number; matched_points: number }
export interface RecognitionResult {
  outcome: "recognised" | "ambiguous" | "unknown"; reason: string | null;
  decision: { outcome: string; reason: string; top_matched_points: number; second_matched_points: number; rule: { accept_matched_points: number; margin: number; suggest_matched_points: number; min_cosine: number } };
  candidates: RecognitionScene[]; estimated_time: number | null; scenes: RecognitionScene[];
  top_frames: { frame_id: string; episode_id: string; show_title: string; scene_id: string | null; scene_number: number | null; time: number; cosine: number; matched_points: number; view: string | null }[];
  frames_searched: number; timings_ms: Record<string, number>; searched: string;
  preprocess?: { input_size: number[]; screens: { quad: number[][]; rectified_size: number[]; rectified_jpeg: string }[]; views: { kind: "screen" | "whole"; size: number[]; letterbox_trim: number[] | null }[] };
}
export interface IndexEpisode { episode_id: string; show: string; season: number; episode: number; status: string; published: boolean; duration_s: number | null; scenes: number; shots: number; frames: number; shots_with_frames: number; coverage_seconds_per_frame: number | null; largest_gap_s: number | null; model_versions: Record<string, number>; up_to_date: boolean; indexed_at: string | null; problems: string[] }
export interface IndexHealth {
  index_version: string; frame_model: string; sampling: { every_seconds: number; dedup_hamming: number }; totals: { episodes: number; frames: number; episodes_without_index: number };
  episodes: IndexEpisode[]; failed_jobs: { id: string; kind: string; episode_id: string | null; error: string | null; at: string }[];
  product_embeddings: { active_model: string; version: string; by_version: Record<string, number>; stale: number };
}
