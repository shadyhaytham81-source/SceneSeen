"use client";
import { labs, ops, opsDownload } from "./http";
import type * as T from "./types";

type Q = Record<string, string | number | boolean | null | undefined>;
const e = encodeURIComponent;
const get = <R>(p: string, query?: Q) => ops<R>("GET", p, { query });
const post = <R>(p: string, body?: unknown) => ops<R>("POST", p, { body });
const patch = <R>(p: string, body: unknown) => ops<R>("PATCH", p, { body });

/** Every call goes to /api/v1/ops/* (documented in docs/API_OPS.md). */
export const opsApi = {
  me: () => get<T.OpsMe>("/me"),
  organizations: (kind?: "production" | "brand") => get<{ items: T.OpsOrg[] }>("/organizations", { kind }),
  shows: (q?: { q?: string; kind?: T.ShowKind; org_id?: string; limit?: number; offset?: number }) => get<T.Page<T.OpsShow>>("/shows", q),
  show: (id: string) => get<T.OpsShowDetail>(`/shows/${e(id)}`),
  createShow: (b: { org_id?: string; kind: T.ShowKind; title: string; title_ar?: string | null; description?: string; release_date?: string | null; year?: number | null; credit?: string | null }) => post<T.OpsShow>("/shows", b),
  updateShow: (id: string, b: Partial<{ title: string; title_ar: string | null; description: string; release_date: string | null; year: number | null; credit: string | null }>) => patch<T.OpsShow>(`/shows/${e(id)}`, b),
  createEpisode: (showId: string, b: { season: number; number: number; title?: string; title_ar?: string | null; description?: string; release_at?: string | null }) => post<T.OpsEpisodeRow>(`/shows/${e(showId)}/episodes`, b),
  episodes: (q?: { q?: string; status?: string; show_id?: string; org_id?: string; has_video?: boolean; limit?: number; offset?: number }) => get<T.Page<T.OpsEpisodeRow>>("/episodes", q),
  episode: (id: string) => get<T.OpsEpisodeDetail>(`/episodes/${e(id)}`),
  updateEpisode: (id: string, b: Partial<{ title: string; title_ar: string | null; description: string; release_at: string | null }>) => patch<T.OpsEpisodeRow>(`/episodes/${e(id)}`, b),
  analyse: (id: string) => post<T.OpsJob>(`/episodes/${e(id)}/analyse`),
  /** Resumable upload. `rights` records the analyse permission in the same step. */
  initUpload: (episodeId: string, b: { filename: string; size: number; sha256?: string; rights?: { grantor: string; reference: string; valid_until?: string | null } }) => post<T.UploadSession | T.UploadUnchanged>(`/episodes/${e(episodeId)}/uploads`, b),
  upload: (id: string) => get<T.UploadSession>(`/uploads/${e(id)}`),
  completeUpload: (id: string, analyse: boolean) => post<T.UploadDone>(`/uploads/${e(id)}/complete`, { analyse }),
  cancelUpload: (id: string) => ops<void>("DELETE", `/uploads/${e(id)}`),

  jobs: (q?: { status?: string; kind?: string; episode_id?: string; brand_id?: string; limit?: number; offset?: number }) => get<T.Page<T.OpsJob>>("/jobs", q),
  jobSummary: () => get<T.JobSummary>("/jobs/summary"),
  jobLog: (id: string, after = 0) => get<{ items: T.JobLogLine[]; next_after: number; job_status: string }>(`/jobs/${e(id)}/log`, { after, limit: 500 }),
  cancelJob: (id: string) => post<T.OpsJob>(`/jobs/${e(id)}/cancel`),
  retryJob: (id: string) => post<T.OpsJob>(`/jobs/${e(id)}/retry`),

  brands: (q?: { q?: string; visible?: boolean; limit?: number; offset?: number }) => get<T.Page<T.OpsBrand>>("/brands", q),
  brand: (id: string) => get<T.OpsBrandDetail>(`/brands/${e(id)}`),
  createBrand: (b: { name: string; description?: string; website?: string | null; price_tier?: T.OpsBrand["price_tier"]; visible?: boolean }) => post<T.OpsBrand>("/brands", b),
  updateBrand: (id: string, b: Partial<{ name: string; description: string; website: string | null; price_tier: T.OpsBrand["price_tier"]; visible: boolean; publication_policy: "manual" | "auto" }>) => patch<T.OpsBrand>(`/brands/${e(id)}`, b),
  publication: (id: string, b: { action: "publish" | "unpublish" | "remove" | "restore" | "reject"; note?: string }) => post<T.OpsProduct>(`/products/${e(id)}/publication`, b),
  adapters: () => get<T.Adapters>("/adapters"),
  sources: (q?: { brand_id?: string; kind?: string; limit?: number; offset?: number }) => get<T.Page<T.OpsSource>>("/sources", q),
  createSource: (brandId: string, b: { kind: string; url?: string | null; settings?: T.SourceSettings; enabled?: boolean }) => post<T.OpsSource>(`/brands/${e(brandId)}/sources`, b),
  updateSource: (id: string, b: { url?: string | null; settings?: T.SourceSettings; enabled?: boolean }) => patch<T.OpsSource>(`/sources/${e(id)}`, b),
  deleteSource: (id: string) => ops<void>("DELETE", `/sources/${e(id)}`),
  sync: (id: string) => post<T.RunOut & { job: T.OpsJob }>(`/sources/${e(id)}/sync`),
  uploadSource: (id: string, file: File) => { const f = new FormData(); f.append("file", file); return ops<T.RunOut & { job: T.OpsJob }>("POST", `/sources/${e(id)}/upload`, { form: f }); },
  runs: (q?: { brand_id?: string; source_id?: string; status?: string; limit?: number; offset?: number }) => get<T.Page<T.RunOut>>("/runs", q),
  run: (id: string) => get<T.RunOut>(`/runs/${e(id)}`),
  cancelRun: (id: string) => post<T.RunOut>(`/runs/${e(id)}/cancel`),

  products: (q: Q) => get<T.Page<T.OpsProduct>>("/products", q),
  quality: (brand_id?: string) => get<T.Quality>("/products/quality", { brand_id }),
  product: (id: string) => get<T.OpsProduct>(`/products/${e(id)}`),
  updateProduct: (id: string, b: Partial<{ title: string; category: string; description: string; url: string; price: number | null; compare_at_price: number | null; currency: string; sku: string | null; colors: string[]; available: boolean; visible: boolean; product_type: string }>) => patch<T.OpsProduct>(`/products/${e(id)}`, b),
  archive: (id: string) => post<T.OpsProduct>(`/products/${e(id)}/archive`),
  unarchive: (id: string) => post<T.OpsProduct>(`/products/${e(id)}/unarchive`),
  bulk: (b: { ids: string[]; action: "hide" | "unhide" | "archive" | "unarchive" | "reembed" | "set_type" | "publish" | "unpublish"; product_type?: string }) => post<T.BulkResult>("/products/bulk", b),
  reclassify: (b: { brand_id?: string; apply: boolean; include_archived?: boolean }) => post<T.Reclassify>("/products/reclassify", b),
  exportProducts: (q: Q, format: "csv" | "json") => opsDownload("/products/export", { ...q, format }, `sceneseen-products.${format}`),

  health: () => get<T.OpsHealth>("/health"),

  similarityModels: () => labs<{ active: string; models: T.SimilarityModel[] }>("GET", "/similarity/models"),
  /** Exactly one of `image` or `occurrence_id`. Scores are cosine similarity, never a probability. */
  similarity: (b: { image?: Blob; occurrence_id?: string; brand_ids?: string[]; type?: string; umbrella?: string; model?: string; k: number; min_similarity?: number | null; unfiltered?: boolean; include_hidden?: boolean }) => {
    const f = new FormData();
    if (b.image) f.append("image", b.image, "query.jpg");
    if (b.occurrence_id) f.append("occurrence_id", b.occurrence_id);
    f.append("brand_ids", (b.brand_ids ?? []).join(","));
    for (const [k, v] of Object.entries({ type: b.type, umbrella: b.umbrella, model: b.model })) if (v) f.append(k, v);
    f.append("k", String(b.k));
    if (b.min_similarity !== null && b.min_similarity !== undefined) f.append("min_similarity", String(b.min_similarity));
    f.append("unfiltered", String(!!b.unfiltered)); f.append("include_hidden", String(!!b.include_hidden));
    return labs<T.SimilarityResult>("POST", "/similarity", { form: f });
  },
  recognition: (image: Blob, o: { episode_id?: string; published_only?: boolean } = {}) => {
    const f = new FormData();
    f.append("image", image, "photo.jpg");
    if (o.episode_id) f.append("episode_id", o.episode_id);
    f.append("published_only", String(!!o.published_only));
    return labs<T.RecognitionResult>("POST", "/recognition", { form: f });
  },
  indexHealth: () => labs<T.IndexHealth>("GET", "/index-health"),
  rebuildIndex: (episodeId: string, o: { every_seconds?: number; dedup_hamming?: number } = {}) => labs<{ job_id: string; kind: string; status: string; episode_id: string }>("POST", `/index/${e(episodeId)}`, { query: o }),
};
