import { ApiError } from "@sceneseen/api-client";

export type ScanErrorKind = "network" | "timeout" | "tooLarge" | "unsupported" | "invalidImage" | "auth" | "unavailable" | "rateLimited" | "camera" | "cameraTimeout" | "request" | "file" | "unknown";
export interface ScanErrorInfo { kind: ScanErrorKind; status: number; code: string; title: string; body: string }

/** Marker used for local (non-HTTP) failures so they flow through the same mapper. */
export class CaptureError extends Error {
  constructor(public kind: "camera" | "cameraTimeout", message: string) { super(message); this.name = "CaptureError"; }
}

/** The photo could not be read or turned into an upload part (a missing file, a revoked permission). Not the network, not the server. */
export class FileError extends Error {
  constructor(message: string) { super(message); this.name = "FileError"; }
}

/**
 * Maps a failure to something a person can act on. The API client reports both "unreachable" and "timed out" as status 0 / code "network"
 * and only the message differs, so the timeout is recognised by its message. Pure: copy comes in via `copy`, the URL via `apiUrl`.
 */
export interface ScanErrorCopy {
  networkTitle: string; networkBody: (apiUrl: string) => string; timeoutTitle: string; timeoutBody: string;
  tooLargeTitle: string; tooLargeBody: string; unsupportedTitle: string; unsupportedBody: string; unavailableTitle: string; unavailableBody: string;
  rateTitle: string; rateBody: string;
  /** Optional so older callers keep working: without them 401/403 and 400/422 fall back to the generic wording. */
  authTitle?: string; authBody?: string; invalidTitle?: string; invalidBody?: string;
  cameraTitle: string; cameraBody: string; cameraTimeoutBody: string; unknownTitle: string; unknownBody: (detail: string) => string;
}
export function mapScanError(e: unknown, apiUrl: string, c: ScanErrorCopy): ScanErrorInfo {
  if (e instanceof CaptureError) return { kind: e.kind, status: -1, code: e.kind, title: c.cameraTitle, body: e.kind === "cameraTimeout" ? c.cameraTimeoutBody : c.cameraBody };
  if (e instanceof FileError) return { kind: "file", status: -1, code: "file", title: c.unknownTitle, body: c.unknownBody(e.message) };
  if (e instanceof ApiError) {
    const base = { status: e.status, code: e.code };
    if (e.status === 0 && (e.code === "timeout" || /too long|timed? ?out/i.test(e.message))) return { ...base, kind: "timeout", title: c.timeoutTitle, body: c.timeoutBody };
    if (e.status === 0 && e.code === "network") return { ...base, kind: "network", title: c.networkTitle, body: c.networkBody(apiUrl) };
    if (e.status === 0) return { ...base, kind: "request", title: c.unknownTitle, body: c.unknownBody(e.message) };      // the app could not build the request: a bug, not the Wi-Fi
    if (e.status === 413) return { ...base, kind: "tooLarge", title: c.tooLargeTitle, body: c.tooLargeBody };
    if (e.status === 415) return { ...base, kind: "unsupported", title: c.unsupportedTitle, body: c.unsupportedBody };
    if ((e.status === 401 || e.status === 403) && c.authTitle) return { ...base, kind: "auth", title: c.authTitle, body: c.authBody ?? c.unknownBody(e.message) };
    if ((e.status === 400 || e.status === 422) && c.invalidTitle) return { ...base, kind: "invalidImage", title: c.invalidTitle, body: c.invalidBody ?? c.unknownBody(e.message) };
    if (e.status === 503) return { ...base, kind: "unavailable", title: c.unavailableTitle, body: c.unavailableBody };
    if (e.status === 429) return { ...base, kind: "rateLimited", title: c.rateTitle, body: c.rateBody };
    return { ...base, kind: "unknown", title: c.unknownTitle, body: c.unknownBody(`${e.status} ${e.code}: ${e.message}`) };
  }
  return { kind: "unknown", status: -1, code: "error", title: c.unknownTitle, body: c.unknownBody(e instanceof Error ? e.message : String(e)) };
}
