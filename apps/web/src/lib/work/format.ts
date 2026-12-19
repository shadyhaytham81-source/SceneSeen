import type { Job, PlacementStatus } from "@sceneseen/api-client";

/** CTR is null when there were no impressions: show a dash, never 0%. */
export function fmtCtr(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  return `${(v * 100).toFixed(v < 0.1 ? 2 : 1)}%`;
}
/** Click-through for people: "–" when undefined, "No clicks yet" instead of 0.00%. */
export function ctrLabel(c: { click_through_rate: number | null; store_click: number; impression: number }): string {
  if (c.click_through_rate === null || !Number.isFinite(c.click_through_rate)) return "–";
  if (c.store_click === 0 && c.impression > 0) return "No clicks yet";
  return fmtCtr(c.click_through_rate);
}
export const fmtInt = (n: number | null | undefined) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en").format(n));
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
/** 83 -> "1 min 23 s". */
export function fmtSeconds(s: number | null | undefined): string {
  if (s === null || s === undefined) return "–";
  const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return [h && `${h} h`, (h || m) && `${m} min`, !h && `${x} s`].filter(Boolean).join(" ") || "0 s";
}
export const humanize = (s: string) => s.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
export const similarityText = (v: number) => `visual similarity ${v.toFixed(2)}`;
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type Preset = "7" | "30" | "90" | "custom";
export function presetRange(days: number, now = new Date()): { start: string; end: string } {
  const s = new Date(now); s.setDate(s.getDate() - (days - 1));
  return { start: isoDay(s), end: isoDay(now) };
}
export const rangeValid = (start: string, end: string) => /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && start <= end;

export const STAGE_TEXT: Record<string, string> = {
  queued: "Waiting for a worker", starting: "Starting", shots: "Finding shots and scenes", detect: "Looking for objects", detecting: "Looking for objects", embed: "Preparing visual search", embedding: "Preparing visual search", similar: "Finding similar products", scenes: "Grouping scenes", done: "Finished",
};
export const stageText = (stage: string) => STAGE_TEXT[stage] ?? humanize(stage);
export const JOB_KIND: Record<string, string> = { analyse: "Analyse episode", analyse_episode: "Analyse episode", similar_episode: "Refresh similar products", embed_brand: "Prepare catalogue for visual search", embed: "Prepare catalogue for visual search" };
export const jobKind = (k: string) => JOB_KIND[k] ?? humanize(k);
export const jobActive = (j: Pick<Job, "status"> | null | undefined) => !!j && (j.status === "queued" || j.status === "running");
/** What a failed job means for the person who started it. */
export function explainJob(j: Job): string | null {
  if (j.status === "cancelled") return "You stopped this job. Nothing was changed; start it again whenever you like.";
  if (j.status !== "failed") return null;
  const e = (j.error ?? "").toLowerCase();
  if (!e) return "The job stopped unexpectedly. Try again; if it fails again, contact support with the job number.";
  if (/disk|space/.test(e)) return "The server ran out of disk space. Ask an administrator to free space, then retry.";
  if (/video|codec|decode|ffmpeg|read/.test(e)) return "The video could not be read. Upload an MP4 (H.264) and analyse again.";
  if (/timeout|timed out|stuck/.test(e)) return "The job took too long and was stopped. Retrying usually works.";
  return "The job failed. The technical message is below; retrying often helps.";
}
export const placementTone = (s: PlacementStatus): "good" | "warn" | "bad" | "idle" =>
  s === "approved" ? "good" : s === "pending" || s === "disputed" ? "warn" : s === "rejected" || s === "revoked" ? "bad" : "idle";
export function errMsg(e: unknown): string {
  if (e instanceof Error) {
    const f = (e as { fields?: { field: string; message: string }[] }).fields;
    return f?.length ? `${e.message} (${f.map((x) => `${x.field}: ${x.message}`).join("; ")})` : e.message;
  }
  return "Something went wrong.";
}

/** Every day from start to end, with 0 where the API sent nothing: a day without events had none. */
export function fillDays<T extends { date: string }>(start: string, end: string, rows: T[], zero: (date: string) => T): T[] {
  const by = new Map(rows.map((r) => [r.date, r]));
  const out: T[] = [];
  const d = new Date(`${start.slice(0, 10)}T00:00:00Z`), last = new Date(`${end.slice(0, 10)}T00:00:00Z`);
  for (let n = 0; d <= last && n < 800; n++, d.setUTCDate(d.getUTCDate() + 1)) { const k = d.toISOString().slice(0, 10); out.push(by.get(k) ?? zero(k)); }
  return out;
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then the date. The exact time belongs in a title. */
export function relTime(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "–";
  const s = Math.round((now.getTime() - d.getTime()) / 1000);
  if (s < 0) return fmtDateTime(iso);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return fmtDate(iso);
}
const PAST: Record<string, string> = { approve: "approved", reject: "rejected", revoke: "revoked", create: "created", update: "updated", delete: "deleted", publish: "published", unpublish: "unpublished", login: "signed in", logout: "signed out", submit: "submitted", withdraw: "withdrawn", dispute: "disputed", upload: "uploaded", analyse: "analysed", import: "imported", merge: "merged", split: "split", cancel: "cancelled", retry: "retried", handle: "handled", restore: "restored", remove: "removed", grant: "granted", deactivate: "deactivated", activate: "activated" };
/** "placement.approve" -> "Placement approved". */
export function actionLabel(action: string): string {
  const [entity, ...rest] = action.split(".");
  const verb = rest.join(" ").replace(/_/g, " ");
  const text = `${entity.replace(/_/g, " ")} ${PAST[verb] ?? verb}`.trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
