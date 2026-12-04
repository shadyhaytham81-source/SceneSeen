import { api, ApiError } from '@/api/client';
import type { ItemResult, Match, Verdict } from '@/api/types';
import { copy } from '@/copy';
import { toUpload } from '@/lib/toUpload';
import type { PickedPhoto } from '@/lib/pickPhoto';

import { createStore } from './createStore';

export type Scan = {
  id: string;
  photo: { uri: string; width: number; height: number };
  status: 'working' | 'done' | 'offline' | 'unreadable';
  items: ItemResult[];
  ratings?: Record<string, Verdict | null>; // by match id
};

const KEEP = 12;
const store = createStore<Scan[]>('sceneseen.scans.v1', [], (all) => all.filter((s) => s.status === 'done'));
const uploads = new Map<string, PickedPhoto>(); // full-size photos, kept only until their scan succeeds

export const useScans = store.use;
export const useScansReady = store.useReady;

const patch = (id: string, change: Partial<Scan>) =>
  store.set((all) => all.map((s) => (s.id === id ? { ...s, ...change } : s)));

export function startScan(photo: PickedPhoto): string {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  uploads.set(id, photo);
  store.set((all) => [{ id, photo: photo.preview, status: 'working' as const, items: [] }, ...all].slice(0, KEEP));
  void runScan(id);
  return id;
}

export async function runScan(id: string) {
  const photo = uploads.get(id);
  if (!photo) return;
  patch(id, { status: 'working' });
  try {
    const items = await api.scan(await toUpload(photo.uploadUri), photo.kind);
    uploads.delete(id);
    // Items we can match come first.
    items.sort((a, b) => Number(b.matches.length > 0) - Number(a.matches.length > 0));
    patch(id, { status: 'done', items });
  } catch (e) {
    patch(id, { status: e instanceof ApiError && e.status < 500 ? 'unreadable' : 'offline' });
  }
}

/** Shows the rating at once and puts the old one back if it can't be saved. Returns what went wrong, if anything. */
export async function rateMatch(scanId: string, itemId: string, match: Match, verdict: Verdict | null) {
  const before = store.get().find((s) => s.id === scanId)?.ratings?.[match.id] ?? null;
  const show = (v: Verdict | null) =>
    store.set((all) => all.map((s) => (s.id === scanId ? { ...s, ratings: { ...s.ratings, [match.id]: v } } : s)));
  show(verdict);
  try {
    await api.rate(itemId, match.product.id, verdict);
    return null;
  } catch (e) {
    show(before);
    return e instanceof ApiError && e.status === 404 ? copy.rate.tooOld : copy.rate.notSaved;
  }
}

export function removeScan(id: string) {
  uploads.delete(id);
  store.set((all) => all.filter((s) => s.id !== id));
}
