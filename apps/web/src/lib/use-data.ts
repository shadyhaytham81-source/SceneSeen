"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError } from "@sceneseen/api-client";

/** Load, reload and optionally poll. Ignores answers that arrive after the inputs changed. */
export function useData<T>(load: () => Promise<T>, deps: unknown[], o: { poll?: (d: T) => number | null | undefined } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadRef = useRef(load); loadRef.current = load;
  const pollRef = useRef(o.poll); pollRef.current = o.poll;
  const reload = useCallback(async () => {
    const id = ++run.current;
    if (timer.current) clearTimeout(timer.current);
    setLoading(true);
    try {
      const d = await loadRef.current();
      if (id !== run.current) return;
      setData(d); setError(null);
      const ms = pollRef.current?.(d);
      if (ms) timer.current = setTimeout(() => void reload(), ms);
    } catch (e) { if (id === run.current) setError(e as Error); }
    finally { if (id === run.current) setLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void reload(); return () => { run.current++; if (timer.current) clearTimeout(timer.current); }; }, deps);
  return { data, error, loading, reload, setData };
}
