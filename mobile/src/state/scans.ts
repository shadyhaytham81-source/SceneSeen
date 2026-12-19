import { choose, platform, type Choice, type Choices } from '@/api/platform';
import { api } from '@/api/client';
import { ApiError } from '@/api/error';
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
  sceneNumber?: number;
  show?: string;
  choices?: Choices; // several scenes fit: the viewer says which
  ratings?: Record<string, Verdict | null>; // by match id
};

const KEEP = 12;
const store = createStore<Scan[]>(platform ? 'sceneseen.platform-scans.v1' : 'sceneseen.scans.v1', [], (all) => platform ? [] : all.filter((s) => s.status === 'done'));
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

const matchedFirst = (items: ItemResult[]) => items.sort((a, b) => Number(b.matches.length > 0) - Number(a.matches.length > 0));

export async function runScan(id: string) {
  const photo = uploads.get(id);
  if (!photo) return;
  patch(id, { status: 'working' });
  try {
    const {items, sceneNumber, show, choices} = await api.scan(await toUpload(photo.uploadUri), photo.kind);
    uploads.delete(id);
    // Items we can match come first.
    patch(id, { status: 'done', items: matchedFirst(items), sceneNumber, show, choices });
  } catch (e) {
    // Only a photo the server refused is the photo's fault; an ended sign-in or a busy server is worth another try.
    patch(id, { status: e instanceof ApiError && [400, 413, 415, 422].includes(e.status) ? 'unreadable' : 'offline' });
  }
}

/** The viewer says which scene it is. False when it couldn't be saved; the choice then stays on screen. */
export async function chooseScene(id: string, pick: Choice): Promise<boolean> {
  const choices = store.get().find((s) => s.id === id)?.choices;
  if (!choices) return false;
  try {
    const { items, sceneNumber, show } = await choose(choices, pick);
    patch(id, { items: matchedFirst(items), sceneNumber, show, choices: undefined });
    return true;
  } catch {
    return false;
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
