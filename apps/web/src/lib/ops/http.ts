"use client";
/** Thin typed fetcher for /api/v1/ops/*. Unlike the shared client it keeps the error's extra fields (for example `existing_episode` on a duplicate video). */
export class OpsError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) { super(message); this.name = "OpsError"; }
}
type Q = Record<string, string | number | boolean | null | undefined>;
const qs = (q?: Q) => {
  const e = Object.entries(q ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return e.length ? "?" + e.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&") : "";
};
async function fail(r: Response): Promise<never> {
  let e: { code?: string; message?: string } & Record<string, unknown> = {};
  try { e = ((await r.json()) as { error?: typeof e }).error ?? {}; } catch { /* not JSON */ }
  const { code, message, ...extra } = e;
  throw new OpsError(r.status, code ?? "error", message ?? (r.status === 403 ? "Only operators can do this." : "Something went wrong. Please try again."), extra);
}
type Opt = { query?: Q; body?: unknown; form?: FormData; signal?: AbortSignal };
async function call<T>(base: string, method: string, path: string, o: Opt = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/proxy${base}${path}${qs(o.query)}`, { method, signal: o.signal, headers: { accept: "application/json", ...(o.body !== undefined ? { "content-type": "application/json" } : {}) }, body: o.form ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
  } catch {
    if (o.signal?.aborted) throw new OpsError(0, "cancelled", "Cancelled.");
    throw new OpsError(0, "network", "No connection. Check your internet and try again.");
  }
  if (!r.ok) return fail(r);
  return (r.status === 204 ? undefined : await r.json()) as T;
}
export const ops = <T>(method: string, path: string, o?: Opt) => call<T>("/ops", method, path, o);
/** The AI labs live under /api/v1/labs. */
export const labs = <T>(method: string, path: string, o?: Opt) => call<T>("/labs", method, path, o);
/** Any other API path (/brand, /admin, /organizations, /claims). Errors keep their extra fields. */
export const rest = <T>(method: string, path: string, o?: Opt) => call<T>("", method, path, o);
/** Download a response body as a file (CSV and JSON exports). */
export async function opsDownload(path: string, query: Q, filename: string): Promise<void> {
  const r = await fetch(`/api/proxy/ops${path}${qs(query)}`);
  if (!r.ok) return fail(r);
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
/** PUT a Blob with upload progress (XMLHttpRequest is the only browser API that reports it). Resolves with the parsed JSON body. */
export function putBlob<T>(path: string, query: Q, blob: Blob, onProgress: (loaded: number) => void, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", `/api/proxy/ops${path}${qs(query)}`);
    x.setRequestHeader("content-type", "application/octet-stream");
    x.setRequestHeader("accept", "application/json");
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded); };
    x.onload = () => {
      let body: unknown = null;
      try { body = JSON.parse(x.responseText); } catch { /* empty */ }
      if (x.status >= 200 && x.status < 300) return resolve(body as T);
      const e = ((body as { error?: { code?: string; message?: string } } | null)?.error ?? {}) as { code?: string; message?: string } & Record<string, unknown>;
      const { code, message, ...extra } = e;
      reject(new OpsError(x.status, code ?? "error", message ?? `Upload failed (${x.status}).`, extra));
    };
    x.onerror = () => reject(new OpsError(0, "network", "The connection dropped during the upload."));
    x.onabort = () => reject(new OpsError(0, "cancelled", "Upload cancelled."));
    if (signal?.aborted) return x.abort();
    signal?.addEventListener("abort", () => x.abort(), { once: true });
    x.send(blob);
  });
}
