import { ApiError, type Scan } from "@sceneseen/api-client";
import { CaptureError, FileError } from "./scanErrors";

/** Where a request failed, in order: the file, the request, the wire, the status, the body, the screen. */
export type Stage = "prepare-file" | "build-request" | "send" | "http-status" | "parse" | "render";
export type FailureKind = "network" | "request" | "file" | "auth" | "validation" | "rate" | "timeout" | "model" | "server" | "parse" | "render" | "cancelled" | "camera" | "unknown";
export type TestStatus = "idle" | "running" | "pass" | "fail" | "skip";

export interface TestResult {
  id: string; name: string; status: TestStatus; endpoint: string;
  httpStatus: number | null; ms: number | null;
  stage: Stage | null; kind: FailureKind | null; error: string | null;
  requestId: string | null; detail: string | null;
}
export const idleResult = (id: string, name: string, endpoint: string): TestResult => ({ id, name, status: "idle", endpoint, httpStatus: null, ms: null, stage: null, kind: null, error: null, requestId: null, detail: null });

/** The shape of a response that cannot be drawn (a field is missing or has the wrong type). */
export class RenderError extends Error {
  constructor(message: string) { super(message); this.name = "RenderError"; }
}

/** Messages of fetch implementations (browsers, React Native, expo/fetch) for a real network failure. */
const NETWORK = /network|internet|offline|could not connect|couldn.t connect|connection|unreachable|failed to fetch|load failed|host|socket|ECONN|ENOTFOUND|EAI_AGAIN/i;

export interface Failure { stage: Stage; kind: FailureKind; message: string }
/**
 * Puts one failure into a stage and a kind. `hint` is the stage the test was in when it threw; typed errors override it
 * (an HTTP answer is always "http-status", a response that is not JSON is always "parse").
 */
export function classifyFailure(e: unknown, hint: Stage): Failure {
  const message = sanitise(e instanceof Error ? e.message : String(e));
  if (e instanceof ApiError) {
    if (e.status === 0) {
      if (e.code === "cancelled") return { stage: "send", kind: "cancelled", message };
      if (e.code === "timeout") return { stage: "send", kind: "timeout", message };
      if (e.code === "network") return { stage: "send", kind: "network", message };
      return { stage: "build-request", kind: "request", message };               // "request_failed": the app could not build or hand over the request
    }
    const s = e.status;
    const kind: FailureKind = s === 401 || s === 403 ? "auth" : s === 429 ? "rate" : s === 503 ? "model" : s >= 500 ? "server" : "validation";
    return { stage: "http-status", kind, message: `${s} ${e.code}: ${message}` };
  }
  if (e instanceof FileError) return { stage: "prepare-file", kind: "file", message };
  if (e instanceof CaptureError) return { stage: "prepare-file", kind: "camera", message };
  if (e instanceof RenderError) return { stage: "render", kind: "render", message };
  if (e instanceof SyntaxError) return { stage: "parse", kind: "parse", message };
  if (e instanceof Error && e.name === "AbortError") return { stage: "send", kind: "timeout", message: "no answer in time" };
  if (hint === "prepare-file") return { stage: hint, kind: "file", message };
  if (hint === "build-request") return { stage: hint, kind: "request", message };
  if (hint === "send") return { stage: hint, kind: NETWORK.test(message) ? "network" : "request", message };
  if (hint === "parse") return { stage: hint, kind: "parse", message };
  if (hint === "render") return { stage: hint, kind: "render", message };
  return { stage: hint, kind: "unknown", message };
}

/** Text that may be shown and shared: no tokens, no e-mail addresses, no long secrets, no home directories. Cut to 240 characters. */
export function sanitise(s: string): string {
  return s
    .replace(/bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "[jwt]")
    .replace(/(token|password|secret|authorization)(["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1$2[redacted]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/file:\/\/\/?\S*\/([^/\s]+)/g, "file://…/$1")
    .replace(/\/Users\/[^/\s]+/g, "/Users/…")
    .replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]")
    .slice(0, 240);
}

/** A new random request id the API accepts (8-32 letters and digits) and echoes. */
export const REQUEST_ID = /^[A-Za-z0-9]{8,32}$/;

export interface ScanSummaryLine { outcome: Scan["outcome"]; path: "known scene" | "discovery" | "choose scene"; items: number; text: string }
/** What a scan answer means for the screen: known scene (recognised or picked), discovery (unknown scene, products from the photo), or the viewer must choose. */
export function describeScan(scan: Scan): ScanSummaryLine {
  const known = scan.outcome === "recognised" || scan.outcome === "manual";
  const path = known ? "known scene" : scan.outcome === "ambiguous" ? "choose scene" : "discovery";
  const items = known ? scan.scene?.objects.length ?? 0 : scan.detected_items.length;
  const similar = known ? (scan.scene?.objects ?? []).reduce((n, o) => n + o.similar.length, 0) : scan.detected_items.reduce((n, d) => n + d.similar.length, 0);
  return { outcome: scan.outcome, path, items, text: `outcome=${scan.outcome} path=${path} items=${items} similar=${similar}` };
}

/** Throws a RenderError when the answer cannot be drawn. This is the "render" stage: the same shapes the results sheet reads. */
export function assertRenderable(scan: Scan): void {
  const bad = (m: string): never => { throw new RenderError(m); };
  if (!scan || typeof scan !== "object") bad("scan is not an object");
  if (typeof scan.id !== "string" || !scan.id) bad("scan.id missing");
  if (!["recognised", "ambiguous", "unknown", "manual"].includes(scan.outcome)) bad(`unknown outcome ${String(scan.outcome)}`);
  if (!Array.isArray(scan.detected_items)) bad("detected_items is not a list");
  if (!Array.isArray(scan.candidates)) bad("candidates is not a list");
  for (const [i, d] of scan.detected_items.entries()) {
    if (!Array.isArray(d.box) || d.box.length !== 4 || d.box.some((v) => typeof v !== "number" || v < 0 || v > 1)) bad(`detected_items[${i}].box is not four fractions`);
    if (!Array.isArray(d.similar)) bad(`detected_items[${i}].similar is not a list`);
    for (const s of d.similar) if (!s?.product?.id || typeof s.product.title !== "string") bad(`detected_items[${i}] has a product without id or title`);
  }
  if (scan.scene && !Array.isArray(scan.scene.objects)) bad("scene.objects is not a list");
}

export interface ReportEnv { api: string; signedIn: boolean | null; platform: string; appVersion: string; sdk: string; at: string }
const line = (r: TestResult) => [
  `${r.status.toUpperCase()}  ${r.name}`,
  `  endpoint: ${r.endpoint}`,
  `  http: ${r.httpStatus ?? "-"}   time: ${r.ms ?? "-"} ms`,
  ...(r.status === "fail" ? [`  failed at: ${r.stage ?? "-"}   kind: ${r.kind ?? "-"}`, `  error: ${r.error ?? "-"}`] : []),
  ...(r.status === "skip" ? [`  skipped: ${r.error ?? "-"}`] : []),
  ...(r.detail ? [`  result: ${r.detail}`] : []),
  `  request id: ${r.requestId ?? "-"}`,
].join("\n");
/** The text for the share sheet. Built only from sanitised fields: no tokens, no e-mail, no photos. */
export function formatReport(results: TestResult[], env: ReportEnv, trace: string[] = []): string {
  const ran = results.filter((r) => r.status !== "idle");
  const pass = ran.filter((r) => r.status === "pass").length, fail = ran.filter((r) => r.status === "fail").length;
  return [
    `SceneSeen diagnostics ${env.at}`, `API: ${env.api}`, `Platform: ${env.platform}   App: ${env.appVersion}   SDK: ${env.sdk}`,
    `Sign-in: ${env.signedIn === null ? "loading" : env.signedIn ? "signed in" : "guest"}`,
    `Tests: ${pass} passed, ${fail} failed, ${ran.length - pass - fail} skipped`, "",
    ...ran.map(line), ...(trace.length ? ["", "Trace:", ...trace.map(sanitise)] : []),
  ].join("\n");
}
