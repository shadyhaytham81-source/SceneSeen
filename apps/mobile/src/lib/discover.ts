import type { Product, Scan } from "@sceneseen/api-client";
import { validBox } from "./photoBox";
import type { DiscoverItem } from "./region";

const dedupe = (a: Product[]) => a.filter((p, i) => a.findIndex((x) => x.id === p.id) === i);

/**
 * What the viewer can explore in a scene we did not recognise: the objects found in their own photo, each with its own Similar products.
 * Nothing here is Exact: nobody confirmed these items. The id is the position, stable for the life of one scan.
 */
export function discoverItems(scan: Scan): DiscoverItem[] {
  return scan.detected_items.map((d, i) => ({
    id: `detected-${i}`, label: d.label, category: d.category, box: validBox(d.box) ? d.box : null,
    similar: dedupe(d.similar.map((s) => s.product)), message: d.message,
  }));
}

/** The item to show first: the one the viewer chose, else the first with products, else the first. */
export function pickDiscoverItem(items: DiscoverItem[], selected?: string | null): DiscoverItem | null {
  return items.find((i) => i.id === selected) ?? items.find((i) => i.similar.length > 0) ?? items[0] ?? null;
}

/** Event ids on the wire must be UUIDs; local ids ("detected-0", "region-1") are not and must never be sent. */
export const isUuid = (v: string | null | undefined): v is string => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Names for a list of items; repeats get a number ("Jewelry 1", "Jewelry 2") so chips and hotspots can be told apart by sight and by screen reader. */
export function displayNames(items: DiscoverItem[], name: (i: DiscoverItem) => string): Record<string, string> {
  const base = items.map(name);
  const total = new Map<string, number>(), seen = new Map<string, number>();
  for (const b of base) total.set(b, (total.get(b) ?? 0) + 1);
  return Object.fromEntries(items.map((it, i) => {
    const b = base[i]!;
    const n = (seen.get(b) ?? 0) + 1; seen.set(b, n);
    return [it.id, (total.get(b) ?? 0) > 1 ? `${b} ${n}` : b];
  }));
}
/** The server's own sentence for "nothing close", shown only when it says more than the heading already does. */
export const sameSentence = (a: string, b: string) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
