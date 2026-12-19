import type { Instance, Review, Timeline } from "@sceneseen/api-client";

/** Objects that count: still in play. "Not commercial" and "Removed" are decisions to leave them out. */
export const COUNTED: Review[] = ["suggested", "confirmed"];

export type Interval = [number, number];

/** Union of intervals: overlapping or touching ones merge, the gaps between them stay out. */
export function mergeIntervals(iv: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [a, b] of iv.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const totalOf = (iv: Interval[]) => mergeIntervals(iv).reduce((s, [a, b]) => s + (b - a), 0);

export interface ScreenTimeRow { id: string; label: string; review: Review; product: string | null; crop_url: string | null; seconds: number; appearances: number; first: number; spans: Interval[] }

/**
 * Screen time per object from its appearances. An appearance spans the shot it is in (backend/services/instances.py creates
 * every occurrence with its shot's start and end), so the intervals are the object's shots; repeats of one shot count once
 * and nothing between two appearances is counted. It is an upper bound: the object may not be visible for the whole shot.
 */
export function screenTime(objects: Instance[], shots: Timeline["shots"], duration: number | null) {
  const byId = new Map(shots.map((s) => [s.id, s] as const));
  const rows: ScreenTimeRow[] = [];
  for (const o of objects) {
    if (!COUNTED.includes(o.review)) continue;
    const iv = o.shot_ids.map((id) => byId.get(id)).filter((s): s is NonNullable<typeof s> => !!s).map((s) => [s.start, s.end] as Interval);
    const spans = mergeIntervals(iv);
    if (!spans.length) continue;
    const product = o.placement?.status === "approved" ? (o.placement.product?.title ?? o.placement.brand) : null;
    rows.push({ id: o.id, label: o.label, review: o.review, product, crop_url: o.crop_url, seconds: totalOf(spans), appearances: new Set(o.shot_ids).size, first: spans[0][0], spans });
  }
  const any = totalOf(rows.flatMap((r) => r.spans));
  return { rows, any, share: duration && duration > 0 ? Math.min(1, any / duration) : null };
}

/** 0:22, 1:07, 1:02:05 */
export function clock(s: number): string {
  const t = Math.max(0, Math.floor(s)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`;
}

/** Seconds on screen, one decimal under a minute: 4.2 s, 1 min 05 s */
export function onScreen(s: number): string {
  if (s < 60) return `${s < 10 ? s.toFixed(1).replace(/\.0$/, "") : Math.round(s)} s`;
  const t = Math.round(s);
  return `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, "0")} s`;
}
