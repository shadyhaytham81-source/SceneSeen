/**
 * Dev-only scan trace. Every stage of a scan (permission, camera, capture, normalise, upload, result) is written to the Metro terminal
 * ("[scan] ...") and kept in a small in-memory ring buffer that the Diagnostics screen reads. Nothing is stored or sent anywhere.
 * Never put tokens, passwords or image bytes in `data`.
 */
export interface TraceLine { n: number; at: number; level: "log" | "warn"; stage: string; data?: Record<string, unknown> }
export interface LastScan { startedAt: number; url: string | null; source: string | null; status: number | null; code: string | null; outcome: string | null; error: string | null; ms: number | null; requestId?: string | null }

type Sink = { log: (...a: unknown[]) => void; warn: (...a: unknown[]) => void };
export interface Trace {
  log(stage: string, data?: Record<string, unknown>): void;
  warn(stage: string, data?: Record<string, unknown>): void;
  lines(): readonly TraceLine[];
  last(count: number): TraceLine[];
  clear(): void;
  subscribe(fn: () => void): () => void;
  lastScan(): LastScan | null;
  patchLastScan(p: Partial<LastScan>, fresh?: boolean): void;
}

export const formatLine = (l: TraceLine): string => `[scan] ${l.stage}${l.data ? ` ${safeJson(l.data)}` : ""}`;
function safeJson(d: Record<string, unknown>): string { try { return JSON.stringify(d); } catch { return "[unserialisable]"; } }

export function createTrace(opts: { enabled: boolean; capacity?: number; sink?: Sink; now?: () => number }): Trace {
  const cap = opts.capacity ?? 200, now = opts.now ?? Date.now, sink = opts.sink ?? console;
  let buf: TraceLine[] = [], n = 0, scan: LastScan | null = null;
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  const add = (level: "log" | "warn", stage: string, data?: Record<string, unknown>) => {
    if (!opts.enabled) return;
    const line: TraceLine = { n: ++n, at: now(), level, stage, data };
    buf.push(line);
    if (buf.length > cap) buf = buf.slice(buf.length - cap);
    sink[level](formatLine(line));
    emit();
  };
  return {
    log: (s, d) => add("log", s, d), warn: (s, d) => add("warn", s, d),
    lines: () => buf, last: (c) => buf.slice(-c), clear: () => { buf = []; emit(); },
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
    lastScan: () => scan,
    patchLastScan: (p, fresh) => {
      if (!opts.enabled) return;
      scan = fresh ? { startedAt: now(), url: null, source: null, status: null, code: null, outcome: null, error: null, ms: null, ...p } : scan ? { ...scan, ...p } : null;
      emit();
    },
  };
}

export const scanTrace: Trace = createTrace({ enabled: __DEV__ });
