export interface ProbeResult { url: string; ok: boolean; status: number | null; ms: number; body: string | null; error: string | null }

/** One GET with a timeout, for the Diagnostics screen. Never throws; the body is cut short so a huge page cannot flood the screen. */
export async function probe(url: string, timeoutMs = 8000, f: typeof fetch = fetch): Promise<ProbeResult> {
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await f(url, { signal: ctl.signal, headers: { accept: "application/json" } });
    const text = await r.text();
    return { url, ok: r.ok, status: r.status, ms: Date.now() - t0, body: text.slice(0, 600), error: null };
  } catch (e) {
    const msg = ctl.signal.aborted ? `no answer within ${timeoutMs} ms` : e instanceof Error ? e.message : String(e);
    return { url, ok: false, status: null, ms: Date.now() - t0, body: null, error: msg };
  } finally { clearTimeout(timer); }
}
