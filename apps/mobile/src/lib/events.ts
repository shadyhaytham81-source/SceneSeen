import { ApiError } from "@sceneseen/api-client";
import { api } from "./api";
import { prefsKV, type KV } from "./storage";
import { scanTrace } from "./scanTrace";
import { isUuid } from "./discover";

/** Client event types the API accepts (docs/API_OPS.md "Events"). Server-only types (store_click, recommendation_generated) are never sent from here. */
export type ClientEventType = "impression" | "object_selected";
export interface EventInput {
  type: ClientEventType; product_id?: string; scan_id?: string; scene_id?: string; object_id?: string; episode_id?: string;
  recommendation_id?: string; rec_type?: "exact" | "similar"; rank?: number; visible_ratio?: number; visible_ms?: number;
}
export interface WireEvent extends EventInput { event_id: string; at: string; session_id: string; surface: "mobile" }

/** RFC 4122 v4. Not cryptographic: these ids only de-duplicate retries, they identify nobody. */
export function uuid(rand: () => number = Math.random): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = Math.floor(rand() * 16); return (c === "x" ? r : (r & 3) | 8).toString(16); });
}

/** Persistent, random, pseudonymous: no user id, device id or address. */
export async function loadSessionId(kv: KV, make: () => string = uuid): Promise<string> {
  const KEY = "sceneseen.sid";
  const have = await kv.get(KEY).catch(() => null);
  if (have) return have;
  const id = make();
  await kv.set(KEY, id).catch(() => {});
  return id;
}

export interface QueueDeps {
  send: (events: WireEvent[]) => Promise<void>;
  sessionId: () => Promise<string>;
  id?: () => string; now?: () => Date;
  /** Timers are injected so tests run without waiting. */
  setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (t: unknown) => void;
  flushMs?: number; batch?: number; maxQueue?: number; maxAttempts?: number;
  /** false = the batch can never succeed (a 4xx other than 408/429): drop it instead of retrying. */
  retryable?: (e: unknown) => boolean;
}
/**
 * Batched, idempotent event sender. `track` never blocks and never throws. A failed batch keeps its event ids and is retried with backoff,
 * so the server de-duplicates a batch that actually arrived but whose answer was lost.
 */
export function createEventQueue(d: QueueDeps) {
  const flushMs = d.flushMs ?? 2000, batch = Math.min(d.batch ?? 20, 50), maxQueue = d.maxQueue ?? 500, maxAttempts = d.maxAttempts ?? 6;
  const setT = d.setTimer ?? ((f, ms) => setTimeout(f, ms)), clearT = d.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const mk = d.id ?? uuid, now = d.now ?? (() => new Date());
  let q: Omit<WireEvent, "session_id">[] = [], timer: unknown = null, busy = false, attempts = 0;
  const schedule = (ms: number) => { if (timer == null) timer = setT(() => { timer = null; void flush(); }, ms); };
  async function flush(): Promise<void> {
    if (busy || !q.length) return;
    busy = true;
    const chunk = q.slice(0, batch);
    try {
      const sid = await d.sessionId();
      await d.send(chunk.map((e) => ({ ...e, session_id: sid })));
      q = q.slice(chunk.length); attempts = 0;
    } catch (e) {
      if (d.retryable && !d.retryable(e)) { q = q.slice(chunk.length); attempts = 0; }
      else if (++attempts >= maxAttempts) { q = q.slice(chunk.length); attempts = 0; }
    } finally { busy = false; }
    if (q.length) schedule(attempts ? Math.min(30000, flushMs * 2 ** attempts) : 0);
  }
  return {
    track(e: EventInput) {
      try {
        q.push({ ...e, event_id: mk(), at: now().toISOString(), surface: "mobile" });
        if (q.length > maxQueue) q = q.slice(q.length - maxQueue);
        schedule(q.length >= batch ? 0 : flushMs);
      } catch { /* analytics must never break the screen */ }
    },
    flush, pending: () => q.length, stop: () => { if (timer != null) clearT(timer); timer = null; },
  };
}

let sid: Promise<string> | null = null;
export const events = createEventQueue({
  sessionId: () => (sid ??= loadSessionId(prefsKV)),
  send: async (batch) => { await api.raw("POST", "/events", { events: batch }, {}, true, 10000); },
  retryable: (e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429),
});
/** Fire and forget. */
export const track = (input: EventInput) => {
  // Local object ids ("detected-0", "region-1") are not UUIDs: the API would refuse the whole batch. They are dropped from the event; a selection without a real object is not an event.
  const e = input.object_id && !isUuid(input.object_id) ? { ...input, object_id: undefined } : input;
  if (e.type === "object_selected" && !e.object_id) return;
  events.track(e);
  if (__DEV__) scanTrace.log(`event:${e.type}`, { product: e.product_id, rank: e.rank, rec: e.rec_type, object: e.object_id });
};

/** Context that ties an impression, a click or a view to the scan that produced it. */
export interface RecContext { scan_id?: string; scene_id?: string; episode_id?: string; object_id?: string }

export interface ExposureDeps { fire: (id: string, payload: Omit<EventInput, "type">, ms: number) => void; setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (t: unknown) => void; now?: () => number; minMs?: number }
/**
 * Impression rule: an item counts after it has been at least 50 % visible (the caller reports that, e.g. FlatList itemVisiblePercentThreshold 50)
 * for 1 s without interruption. Each id fires once. `visible_ratio` is sent as 0.5, the threshold, because nothing finer is measured.
 */
export function createExposure(d: ExposureDeps) {
  const minMs = d.minMs ?? 1000, setT = d.setTimer ?? ((f, ms) => setTimeout(f, ms)), clearT = d.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)), now = d.now ?? Date.now;
  const timers = new Map<string, { t: unknown; since: number }>(), fired = new Set<string>();
  const end = (id: string) => { const x = timers.get(id); if (x) { clearT(x.t); timers.delete(id); } };
  return {
    begin(id: string, payload: Omit<EventInput, "type">) {
      if (fired.has(id) || timers.has(id)) return;
      const since = now();
      timers.set(id, { since, t: setT(() => { timers.delete(id); fired.add(id); d.fire(id, payload, Math.max(minMs, now() - since)); }, minMs) });
    },
    end,
    reset() { [...timers.keys()].forEach(end); fired.clear(); },
    pending: () => timers.size,
  };
}
