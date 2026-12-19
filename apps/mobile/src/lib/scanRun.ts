import { ApiError, type Scan } from "@sceneseen/api-client";
import { api } from "./api";
import { normaliseImage } from "./normalise";
import { scanTrace as trace } from "./scanTrace";
import { toUpload } from "./upload";
import { API_BASE } from "../config";
import { FileError } from "./scanErrors";
import type { Source, Step } from "./scanPhase";

export { FileError };

/** Ids the API echoes in `x-request-id` and logs, so a failure on the phone can be found in the server log. The API accepts [A-Za-z0-9]{8,32}. */
export function newRequestId(prefix = "scan"): string {
  let r = "";
  while (r.length < 10) r += Math.random().toString(36).slice(2);
  return (prefix + r).replace(/[^A-Za-z0-9]/g, "").slice(0, 24);
}

/** File size in KB for the trace only. Never throws. */
async function fileKb(uri: string): Promise<number | null> {
  if (!__DEV__) return null;
  try { return Math.round((await (await fetch(uri)).blob()).size / 1024); } catch { return null; }
}

export interface RunScanOptions {
  uri: string; source: Source;
  signal?: AbortSignal; requestId?: string;
  /** Returns false once this scan is no longer wanted (replaced, cancelled, screen left): the run then stops with a "cancelled" error. */
  isCurrent?: () => boolean;
  onStep?: (s: Step) => void;
  /** Skip the resize/EXIF pass (Diagnostics uploads a bundled file as is). */
  normalise?: boolean;
  client?: Pick<typeof api, "scans">;
}
export interface RunScanResult { scan: Scan; uri: string; width: number; height: number; requestId: string; ms: number }

const cancelled = () => new ApiError(0, "cancelled", "Cancelled.");

/**
 * The one upload pipeline: normalise -> build the upload part -> POST /scans -> result. Used by the scanner and by Diagnostics, so Diagnostics
 * exercises exactly the code that fails on the phone. Every await is followed by a check: a replaced or cancelled run throws "cancelled"
 * and never reaches the caller's state.
 */
export async function runScan(o: RunScanOptions): Promise<RunScanResult> {
  const t0 = Date.now();
  const guard = () => { if (o.signal?.aborted || (o.isCurrent && !o.isCurrent())) throw cancelled(); };
  const rid = o.requestId ?? newRequestId();
  const client = o.client ?? api;
  o.onStep?.("preparing");
  const img = o.normalise === false ? { uri: o.uri, width: 0, height: 0 } : await normaliseImage(o.uri);
  guard();
  let body: Blob;
  try { body = await toUpload(img.uri); } catch (e) { throw new FileError(e instanceof Error ? e.message : String(e)); }
  guard();
  const kb = await fileKb(img.uri);
  guard();
  trace.log("upload:start", { requestId: rid, url: `${API_BASE}/scans`, uri: img.uri, width: img.width, height: img.height, kb, source: o.source, timeoutMs: 60000 });
  trace.patchLastScan({ requestId: rid });
  o.onStep?.("uploading");
  const scan = await client.scans.create(body, { kind: o.source, surface: "mobile" }, o.signal, rid);
  guard();
  o.onStep?.("analysing");
  return { scan, uri: img.uri, width: img.width, height: img.height, requestId: rid, ms: Date.now() - t0 };
}
