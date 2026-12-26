import { Image } from 'react-native';

import { api, ApiError } from '@/api/client';
import type { Choice, ItemResult, Match, Option, Verdict } from '@/api/types';
import { copy } from '@/copy';
import { toUpload } from '@/lib/toUpload';
import type { PickedPhoto } from '@/lib/pickPhoto';

import { createStore } from './createStore';

export type Scan = {
  id: string;
  serverId?: string; // the backend's id, needed to fix a garment's type or colour
  photo: { uri: string; width: number; height: number };
  status: 'working' | 'done' | 'offline' | 'unreadable';
  items: ItemResult[];
  ratings?: Record<string, Verdict | null>; // by match id
  settled?: string[]; // garments whose quick question was answered or skipped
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
    const { scanId, items, still } = await api.scan(await toUpload(photo.uploadUri), photo.kind);
    uploads.delete(id);
    // Items we can match come first.
    items.sort((a, b) => Number(b.matches.length > 0) - Number(a.matches.length > 0));
    const shown = still ? { photo: { uri: still, ...(await sizeOf(still)) } } : {};
    patch(id, { status: 'done', serverId: scanId, items, ...shown });
  } catch (e) {
    patch(id, { status: e instanceof ApiError && e.status < 500 ? 'unreadable' : 'offline' });
  }
}

const sizeOf = (uri: string) =>
  new Promise<{ width: number; height: number }>((resolve) =>
    Image.getSize(uri, (width, height) => resolve({ width, height }), () => resolve({ width: 16, height: 9 })),
  );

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

const questions = new Map<string, Promise<Option[]>>();
const PATIENCE = 2500; // ms: a slow answer is not worth waiting for, the products are ready

/** The choices of "Pick the closest one", asked once per garment. Empty: nothing to ask, or it took too long. */
export function questionFor(scanId: string, itemId: string): Promise<Option[]> {
  const scan = store.get().find((s) => s.id === scanId);
  if (!scan?.serverId || scan.settled?.includes(itemId)) return Promise.resolve([]);
  const known = questions.get(itemId);
  if (known) return known;
  const late = new Promise<Option[]>((resolve) => setTimeout(() => resolve([]), PATIENCE));
  const asked = Promise.race([api.options(scan.serverId, itemId).catch(() => []), late]);
  questions.set(itemId, asked);
  return asked;
}

/** The question was answered or skipped: it is not asked again for this garment. */
export function settle(scanId: string, itemId: string) {
  store.set((all) => all.map((s) => (s.id === scanId ? { ...s, settled: [...(s.settled ?? []), itemId] } : s)));
}

/** Tap to fix: products for what the viewer says the garment is. Returns what went wrong, if anything. */
export async function refineItem(scanId: string, itemId: string, choice: Choice, asked = false): Promise<string | null> {
  const serverId = store.get().find((s) => s.id === scanId)?.serverId;
  if (!serverId) return copy.look.expired;
  try {
    const fixed = await api.refine(serverId, itemId, { ...choice, asked });
    store.set((all) =>
      all.map((s) =>
        s.id === scanId ? { ...s, items: s.items.map((i) => (i.item.id === itemId ? fixed : i)) } : s,
      ),
    );
    return null;
  } catch (e) {
    return e instanceof ApiError && (e.status === 409 || e.status === 404) ? copy.look.expired : copy.look.failed;
  }
}

export function removeScan(id: string) {
  uploads.delete(id);
  store.set((all) => all.filter((s) => s.id !== id));
}
