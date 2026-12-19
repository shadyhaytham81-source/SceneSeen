import type { Counts } from "@sceneseen/api-client";
import { isoDay } from "./format";

export interface Delta { dir: "up" | "down"; pct: number }
/** A change is shown only against a real previous value above zero; otherwise nothing is shown. */
export function deltaOf(cur: number | null | undefined, prev: number | null | undefined): Delta | null {
  if (cur === null || cur === undefined || prev === null || prev === undefined || !(prev > 0) || cur === prev) return null;
  return { dir: cur > prev ? "up" : "down", pct: Math.round((Math.abs(cur - prev) / prev) * 100) };
}
/** Percentage-point change for ratios (click-through), same rule. */
export function deltaPoints(cur: number | null | undefined, prev: number | null | undefined): Delta | null {
  if (cur === null || cur === undefined || prev === null || prev === undefined || !(prev > 0) || cur === prev) return null;
  return { dir: cur > prev ? "up" : "down", pct: Math.round(Math.abs(cur - prev) * 1000) / 10 };
}
/** The period of the same length that ends the day before `start`. */
export function previousRange(start: string, end: string): { start: string; end: string } {
  const s = new Date(`${start}T00:00:00Z`), e = new Date(`${end}T00:00:00Z`);
  const days = Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1;
  const pe = new Date(s); pe.setUTCDate(pe.getUTCDate() - 1);
  const ps = new Date(pe); ps.setUTCDate(ps.getUTCDate() - (days - 1));
  const f = (d: Date) => isoDay(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  return { start: f(ps), end: f(pe) };
}
export interface Split { exact: number; similar: number; exactPct: number; basis: "store clicks" | "impressions" }
/** Exact vs similar share. Clicks when there are any, otherwise impressions; null when neither kind has activity. */
export function splitOf(exact: Counts, similar: Counts): Split | null {
  for (const [key, basis] of [["store_click", "store clicks"], ["impression", "impressions"]] as const) {
    const a = exact[key], b = similar[key];
    if (a + b > 0) return { exact: a, similar: b, exactPct: Math.round((a / (a + b)) * 100), basis };
  }
  return null;
}
/** Index of the day a marker belongs to, or null when it falls outside the shown days. */
export function markerIndex(date: string, days: { date: string }[]): number | null {
  const i = days.findIndex((d) => d.date === date.slice(0, 10));
  return i < 0 ? null : i;
}
/** Fraction (0..1) along the x axis for a marker, null when outside. */
export function markerFraction(date: string, days: { date: string }[]): number | null {
  const i = markerIndex(date, days);
  return i === null ? null : days.length <= 1 ? 0.5 : i / (days.length - 1);
}

/** The publish summary in one sentence, from real counts. */
export function publishSentence(p: { exact: number; brand_only: number; waiting_for_approval: number; generic: number; scenes: number }): string {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const parts = [p.exact > 0 ? `${n(p.exact, "Exact product goes", "Exact products go")} live` : "No Exact product goes live yet"];
  if (p.brand_only > 0) parts.push(`${n(p.brand_only, "object shows", "objects show")} the brand only`);
  if (p.generic > 0) parts.push(`${n(p.generic, "object has", "objects have")} no match and ${p.generic === 1 ? "stays" : "stay"} hidden or show${p.generic === 1 ? "s" : ""} Similar only`);
  if (p.waiting_for_approval > 0) parts.push(`${p.waiting_for_approval} wait${p.waiting_for_approval === 1 ? "s" : ""} for a verifier and ${p.waiting_for_approval === 1 ? "is" : "are"} left out`);
  return `${parts.join("; ")}.`;
}
