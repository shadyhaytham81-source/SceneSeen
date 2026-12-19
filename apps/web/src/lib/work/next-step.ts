import type { BrandProduct, RecentUpload, StudioEpisode } from "@sceneseen/api-client";
import { jobActive } from "./format";

type Tone = "good" | "warn" | "bad" | "idle" | "info";
export interface ProductState {
  /** Where the product stands for viewers. Exactly one, whatever else is missing. */
  tone: Tone; label: string;
  /** What that means, or what is still missing, in a few words. */
  note?: string;
  /** The one thing the brand can do about it, and the part of the product page that does it. */
  fix?: { label: string; at: "photos" | "details" };
}

/** One status and at most one action per product. The most blocking problem wins. */
export function productState(p: Pick<BrandProduct, "publication_status" | "visible" | "available" | "validation_issues" | "image_status" | "product_type">): ProductState {
  if (p.publication_status === "removed") return { tone: "bad", label: "Removed by SceneSeen", note: "Contact SceneSeen to bring it back" };
  if (p.publication_status === "rejected") return { tone: "bad", label: "Rejected", note: "Viewers cannot see it" };
  if (p.publication_status === "archived") return { tone: "idle", label: "Archived" };
  const has = (i: string) => p.validation_issues.includes(i);
  const ready = p.image_status.some((i) => i.status === "ready"), loading = p.image_status.some((i) => i.status === "waiting");
  const failed = p.image_status.length > 0 && !ready && !loading;
  const photos = { label: failed ? "Replace photo" : "Add photo", at: "photos" as const }, details = (label: string) => ({ label, at: "details" as const });
  const gap: Pick<ProductState, "note" | "fix"> =
    has("no_title") ? { note: "No name", fix: details("Add name") }
    : has("bad_url") ? { note: "The shop link does not work", fix: details("Fix link") }
    : failed ? { note: "The photo could not be loaded", fix: photos }
    : p.image_status.length === 0 ? { note: "No photo, so scenes cannot be matched to it", fix: photos }
    : loading && !ready ? { note: "Preparing the photo for matching" }
    : !p.product_type ? { note: "Category not recognised, so scenes cannot be matched to it", fix: details("Set category") }
    : has("no_price") ? { note: "No price shown", fix: details("Add price") }
    : has("duplicate_sku") ? { note: "Another product has the same SKU", fix: details("Fix SKU") }
    : {};
  const at = (tone: Tone, label: string, note?: string): ProductState => ({ tone, label, note: gap.note ?? note, fix: gap.fix });
  if (!p.visible) return at("idle", "Hidden by you");
  if (p.publication_status === "unpublished") return at("idle", "Unpublished");
  if (p.publication_status === "pending_review") return at("warn", "Waiting for review", "SceneSeen checks it first");
  return at("good", "Live", p.available ? undefined : "Sold out");
}

export interface UploadStep { kind: "wait" | "retry" | "video" | "analyse" | "review" | "publish" | "live" | "open"; label: string; tab?: "review" | "publish" }

/** What a person has to do next with an uploaded title. `ep` is loaded separately, so it can be missing for a moment. */
export function uploadStep(u: Pick<RecentUpload, "job" | "analysis_version" | "has_video" | "can_edit">, ep?: Pick<StudioEpisode, "objects" | "publication"> | null): UploadStep {
  if (jobActive(u.job)) return { kind: "wait", label: "Processing" };
  if (!u.can_edit) return { kind: "open", label: "Open" };
  if (u.job?.status === "failed") return { kind: "retry", label: "Retry analysis" };
  if (!u.has_video && !u.analysis_version) return { kind: "video", label: "Add video" };
  if (!u.analysis_version) return { kind: "analyse", label: "Analyse" };
  if (!ep) return { kind: "open", label: "Open" };
  const left = ep.objects.suggested ?? 0;
  if (left) return { kind: "review", label: `Review ${left} ${left === 1 ? "object" : "objects"}`, tab: "review" };
  if (ep.publication?.live) return { kind: "live", label: "Open" };
  return (ep.objects.confirmed ?? 0) > 0 ? { kind: "publish", label: "Publish", tab: "publish" } : { kind: "open", label: "Open" };
}
/** Steps that wait for a person, not for the machine. */
export const needsYou = (s: UploadStep) => !["wait", "live", "open"].includes(s.kind);
