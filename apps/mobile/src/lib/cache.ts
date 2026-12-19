import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError } from "@sceneseen/api-client";

/** Stale-while-revalidate cache with request de-duplication and retry. No dependencies. */
interface Entry<T = unknown> { data?: T; error?: unknown; at: number; loading: boolean }
const entries = new Map<string, Entry>();
const inflight = new Map<string, Promise<void>>();
const subs = new Map<string, Set<() => void>>();
const EMPTY: Entry = { at: 0, loading: false };

const emit = (k: string) => subs.get(k)?.forEach((f) => f());
const put = (k: string, e: Entry) => { entries.set(k, e); emit(k); };

/** Network errors and 5xx are worth another try; 4xx will not change. */
export const retryable = (e: unknown) => !(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.status === 429;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function withRetry<T>(fn: () => Promise<T>, retries = 2, baseMs = 400): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= retries || !retryable(e)) throw e;
      await wait(baseMs * 2 ** i);
    }
  }
}

export function load<T>(key: string, fetcher: () => Promise<T>, retries = 2): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  const prev = entries.get(key) as Entry<T> | undefined;
  put(key, { ...(prev ?? EMPTY), error: undefined, loading: true });
  const p = withRetry(fetcher, retries).then(
    (data) => put(key, { data, at: Date.now(), loading: false }),
    (error) => put(key, { ...(entries.get(key) ?? EMPTY), error, loading: false }),
  ).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export const invalidate = (prefix: string) => { for (const [k, e] of entries) if (k.startsWith(prefix)) entries.set(k, { ...e, at: 0 }); };
export const seed = <T,>(key: string, data: T) => put(key, { data, at: Date.now(), loading: false });
export const clearCache = () => { entries.clear(); inflight.clear(); };
export const peek = <T,>(key: string) => (entries.get(key) as Entry<T> | undefined)?.data;
export const mutate = <T,>(key: string, fn: (d: T | undefined) => T) => { const e = entries.get(key) ?? EMPTY; put(key, { ...e, data: fn(e.data as T | undefined), error: undefined }); };

export interface QueryResult<T> {
  data: T | undefined; error: unknown; /** first load, nothing to show yet */ loading: boolean; /** background refresh with data on screen */ refreshing: boolean;
  refetch: () => Promise<void>;
}
export function useQuery<T>(key: string | null, fetcher: () => Promise<T>, o: { staleMs?: number; retries?: number } = {}): QueryResult<T> {
  const { staleMs = 30_000, retries = 2 } = o;
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  const subscribe = useCallback((fn: () => void) => {
    if (!key) return () => {};
    let s = subs.get(key); if (!s) subs.set(key, (s = new Set()));
    s.add(fn); return () => { s!.delete(fn); };
  }, [key]);
  const entry = useSyncExternalStore(subscribe, () => (key ? entries.get(key) ?? EMPTY : EMPTY), () => EMPTY) as Entry<T>;

  useEffect(() => {
    if (!key) return;
    const e = entries.get(key);
    if (!e || e.data === undefined || Date.now() - e.at > staleMs) void load(key, () => fetchRef.current(), retries);
  }, [key, staleMs, retries]);

  const refetch = useCallback(async () => { if (key) await load(key, () => fetchRef.current(), retries); }, [key, retries]);
  const hasData = entry.data !== undefined;
  return { data: entry.data, error: hasData ? undefined : entry.error, loading: !hasData && !entry.error && (entry.loading || !!key), refreshing: hasData && entry.loading, refetch };
}

export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Offset pagination: items accumulate; changing `key` starts over. */
export function usePaged<T>(key: string, fetchPage: (offset: number) => Promise<{ items: T[]; total: number }>, pageSize = 20) {
  const [state, setState] = useState<{ items: T[]; total: number; loading: boolean; more: boolean; error: unknown; key: string }>({ items: [], total: 0, loading: true, more: false, error: undefined, key });
  const ref = useRef(fetchPage); ref.current = fetchPage;
  const seq = useRef(0);
  const run = useCallback(async (offset: number, k: string) => {
    const id = ++seq.current;
    setState((s) => ({ ...s, loading: offset === 0 || s.loading, more: offset > 0, error: undefined, ...(offset === 0 && s.key !== k ? { items: [], total: 0 } : {}), key: k }));
    try {
      const r = await withRetry(() => ref.current(offset));
      if (id !== seq.current) return;
      setState((s) => ({ ...s, items: offset === 0 ? r.items : [...s.items, ...r.items], total: r.total, loading: false, more: false }));
    } catch (error) {
      if (id !== seq.current) return;
      setState((s) => ({ ...s, loading: false, more: false, error }));
    }
  }, []);
  useEffect(() => { void run(0, key); }, [key, run]);
  const latest = useRef(state); latest.current = state;
  const loadMore = useCallback(() => {
    const s = latest.current;
    if (!s.loading && !s.more && !s.error && s.items.length < s.total) void run(s.items.length, s.key);
  }, [run]);
  return { ...state, hasMore: state.items.length < state.total, loadMore, refresh: () => run(0, key), pageSize };
}
