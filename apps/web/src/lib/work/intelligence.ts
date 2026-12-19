export interface SharedTotals {
  products: number; indexed: number; photos: number; missing: number; missing_colour: number;
  invalid_urls: number; scans: number; generated: number; clicks: number; saves: number; approved: number;
  yes: number; mid: number; no: number; ratings: number;
  detections: number | null; unmatched: number | null; p95_ms: number | null; under_5s: number | null;
}
export interface SharedProduct {
  id: string; title: string; brand_id: string; category: string; price: number | null;
  image_url: string | null; product_url: string | null; colour: string | null;
  photos: number; generated: number; clicks: number; saves: number; yes: number; mid: number; no: number; ratings: number;
}
export interface SharedReport {
  as_of: string; stale: boolean; totals: SharedTotals;
  brands: (SharedTotals & {id: string; name: string})[];
  categories: (SharedTotals & {category: string})[];
  daily: {date:string; scans:number; generated:number; yes:number; mid:number; no:number; clicks:number}[];
  products: SharedProduct[]; product_count: number;
  unmatched: {category:string; count:number}[];
}

type Feedback = Pick<SharedTotals, "yes" | "mid" | "no">;
export const rate = (part: number, whole: number) => whole ? `${(100 * part / whole).toFixed(1)}%` : "—";

export function quality(row: Feedback) {
  const total = row.yes + row.mid + row.no;
  return {
    total,
    positive: rate(row.yes, total),
    negative: rate(row.no, total),
    // Only flag a pattern when several ratings agree. These are votes, not unique people.
    review: total >= 5 && row.no / total >= 0.5,
  };
}

export function opportunities(rows: SharedReport["categories"]) {
  const gaps = rows.filter(x => x.missing).sort((a,b) => b.missing - a.missing);
  const review = rows.filter(x => quality(x).review).sort((a,b) => b.no - a.no);
  const intent = rows.filter(x => x.clicks).sort((a,b) => b.clicks - a.clicks);
  return { gap: gaps[0], review: review[0], intent: intent[0] };
}
