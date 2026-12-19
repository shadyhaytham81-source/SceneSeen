"use client";
import { download } from "@/lib/work/io";
import { ops, rest } from "./http";

/** Brand lifecycle, imports and analytics (docs/API_OPS.md, "Update 3 Dec"). Shapes are copied from backend/routes/lifecycle.py and analytics_api.py. */
type Q = Record<string, string | number | boolean | null | undefined>;
const e = encodeURIComponent;

export type Integration = "csv_upload" | "xlsx_upload" | "shopify" | "woocommerce" | "feed" | "api" | "none";
export interface Application {
  id: string; name: string; kind: string; status: string; logo_url: string | null; admin_note: string | null;
  application: { website?: string; description?: string; categories?: string[]; contact_name?: string; contact_phone?: string; ownership_evidence?: string; requested_integration?: Integration };
}
export interface Claim { id: string; brand_id: string; brand: string | null; org_id: string; org: string | null; status: "pending" | "approved" | "rejected"; evidence: string; note: string | null; created_at: string; decided_at: string | null }
export type Decision = "approve" | "reject" | "request_info" | "suspend" | "reinstate";

export interface ImportPreview {
  preview_id: string; columns: string[]; mapping: Record<string, string>; suggested_mapping: Record<string, string>; fields: Record<string, string>; required: string[]; missing_required: string[];
  total_rows: number; valid_rows: number; invalid_rows: number; errors: { row: number; reason: string }[]; warnings: { row?: number; reason?: string; message?: string }[];
  sample: { row: number; title: string; sku: string | null; price: number | null; images: unknown; detected_type: string | null }[]; can_confirm: boolean; writes_nothing: boolean;
}
export interface ImportConfirmed { created: number; updated: number; errors: { row: number; reason: string }[]; job?: { id: string } | null }
export interface BulkImages { received: number; added: number; matched: { file: string; product_id: string; status: string }[]; unmatched: { file: string; reason: string }[]; errors: unknown[] }

export interface Exposure {
  totals: { appearances: number; observed_screen_time_seconds: number; episodes: number; shows: number; products: number };
  appearances: { product_id: string | null; product: string | null; episode_id: string; show: string; season: number; episode: number; seconds: number; appearances: number }[];
  scene_distribution: { episode_id: string; scene: number; seconds: number }[]; definitions: Record<string, string>; unavailable: Record<string, null>; note: string;
}
export interface Rate { recommendations: number; impressions: number; clicks: number; click_through_rate: number | null }
export interface Discovery {
  period: { start: string; end: string };
  totals: { recommendations_generated: number; attributed_scans: number; impressions: number; product_views: number; saves: number; saves_net: number; store_clicks: number; click_through_rate: number | null };
  exact_vs_similar: Record<"exact" | "similar", Rate>;
  top_products: { product_id: string; title: string; recommendations: number; impressions: number; views: number; saves: number; clicks: number; click_through_rate: number | null }[];
  by_category: { category: string; recommendations: number; impressions: number; clicks: number }[];
  by_source_content: { episode_id: string; label: string; recommendations: number; impressions: number; clicks: number }[];
  trend: { day: string; recommendations: number; impressions: number; views: number; clicks: number }[];
  definitions: Record<string, string>; unavailable: Record<string, null>;
}
export interface Platform {
  period: { start: string; end: string };
  brands: { applications_by_status: Record<string, number>; total: number; partner_verified: number };
  products: { by_publication: Record<string, number>; total: number; with_images: number; embedded: number; embedding_coverage: number | null };
  imports: { failed_imports: number; failed_runs: number };
  viewers: { scans: number; scenes_recognised: number; recognition_rate: number | null; recommendations_generated: number; recommendation_coverage: number | null; impressions: number; product_views: number; store_clicks: number; saves: number };
  top_brands: { brand_id: string; name: string; clicks: number; impressions: number }[];
  top_categories: { category: string; recommendations: number; clicks: number }[];
  unmet_demand: { objects_without_relevant_match: number; objects_total: number; by_category: { category: string; objects: number }[]; meaning: string };
  definitions: Record<string, string>; unavailable: Record<string, null>;
}
export interface Member { user_id: string; email: string; name: string; role: "owner" | "member" | "stylist"; can_catalogue?: boolean; can_analytics?: boolean }

export const life = {
  application: (orgId: string) => rest<Application>("GET", `/organizations/${e(orgId)}/application`),
  saveApplication: (orgId: string, b: Partial<Application["application"]>) => rest<Application>("PATCH", `/organizations/${e(orgId)}/application`, { body: b }),
  decide: (orgId: string, b: { action: Decision; note?: string; adopt_brand_id?: string }) => rest<{ id: string; status: string; brand_id: string | null }>("POST", `/admin/organizations/${e(orgId)}/decision`, { body: b }),
  claims: (q?: { status?: string; limit?: number; offset?: number }) => rest<{ items: Claim[]; total: number }>("GET", "/admin/claims", { query: q as Q }),
  decideClaim: (id: string, b: { approve: boolean; note: string }) => rest<Claim>("POST", `/admin/claims/${e(id)}/decision`, { body: b }),
  assignOwner: (brandId: string, b: { org_id: string; note: string }) => rest<unknown>("POST", `/admin/brands/${e(brandId)}/owner`, { body: b }),
  setPartner: (brandId: string, b: { verified: boolean; note: string }) => rest<{ id: string; partner_verified: boolean; partner_note: string | null }>("PUT", `/admin/brands/${e(brandId)}/partner`, { body: b }),
  setMember: (orgId: string, b: { email: string; role: Member["role"]; can_catalogue?: boolean; can_analytics?: boolean }) => rest<unknown>("PUT", `/admin/organizations/${e(orgId)}/members`, { body: b }),
  members: (orgId: string) => rest<{ id: string; name: string; members: Member[] }>("GET", `/admin/organizations/${e(orgId)}/members`),

  /** `base` is "/brand/{id}" for a brand's own workspace and "/ops/brands/{id}" for Control: the same pipeline. */
  preview: (base: string, file: File, mapping?: Record<string, string>) => { const f = new FormData(); f.append("file", file); if (mapping) f.append("mapping", JSON.stringify(mapping)); return rest<ImportPreview>("POST", `${base}/imports/preview`, { form: f }); },
  confirm: (base: string, preview_id: string, mapping?: Record<string, string>) => rest<ImportConfirmed>("POST", `${base}/imports/confirm`, { body: { preview_id, ...(mapping ? { mapping } : {}) } }),
  bulkImages: (base: string, files: File[]) => { const f = new FormData(); files.forEach((x) => f.append("files", x)); return rest<BulkImages>("POST", `${base}/images/bulk`, { form: f }); },
  template: (kind: "template.xlsx" | "template.csv" | "example.csv") => download(`/brand/${kind}`, `sceneseen-${kind}`),
  discoveryCsv: (brandId: string, query: string) => download(`/brand/${e(brandId)}/analytics/discovery.csv${query}`, "sceneseen-discovery.csv"),

  exposure: (brandId: string, q?: Q) => rest<Exposure>("GET", `/brand/${e(brandId)}/analytics/exposure`, { query: q }),
  discovery: (brandId: string, q?: Q) => rest<Discovery>("GET", `/brand/${e(brandId)}/analytics/discovery`, { query: q }),
  platform: (q?: Q) => ops<Platform>("GET", "/analytics/platform", { query: q }),
};
