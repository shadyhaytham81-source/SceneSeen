import { Asset } from "expo-asset";
import * as ImagePicker from "expo-image-picker";
import { ApiError, createClient } from "@sceneseen/api-client";
import { API_BASE, API_ORIGIN } from "../config";
import { session } from "./api";
import { uuid } from "./events";
import { assertRenderable, classifyFailure, describeScan, idleResult, sanitise, type Stage, type TestResult } from "./diagnostics";
import { newRequestId, runScan } from "./scanRun";
import type { Step } from "./scanPhase";

export type TestId = "health" | "me" | "events" | "upload" | "gallery" | "camera" | "scene";
export interface TestDef { id: TestId; name: string; endpoint: string; auto: boolean; hint: string }
/** The seven checks, in the order a request travels: reach the server, authenticate, send JSON, send a file, from the library, from the camera, the whole analysis. */
export const TESTS: TestDef[] = [
  { id: "health", name: "a. Server reachable", endpoint: "GET /health", auto: true, hint: "The phone reaches the API." },
  { id: "me", name: "b. Signed-in request", endpoint: "GET /api/v1/me", auto: true, hint: "Your sign-in is accepted. Skipped as a guest." },
  { id: "events", name: "c. Small JSON request", endpoint: "POST /api/v1/events", auto: true, hint: "Dry run: one event the server rejects by design, so nothing is recorded." },
  { id: "upload", name: "d. Upload a bundled image", endpoint: "POST /api/v1/scans (kind=upload)", auto: true, hint: "A 640 px JPEG shipped inside the app, sent as a file part." },
  { id: "gallery", name: "e. Pick from the library, scan", endpoint: "POST /api/v1/scans (kind=upload)", auto: false, hint: "You choose a photo; it is resized and uploaded like a real scan." },
  { id: "camera", name: "f. Camera capture, scan", endpoint: "POST /api/v1/scans (kind=camera)", auto: false, hint: "A small camera view; you press Capture." },
  { id: "scene", name: "g. Full scene analysis", endpoint: "POST /api/v1/scans + render check", auto: true, hint: "The bundled frame through the whole pipeline: outcome, path, items." },
];
export const defOf = (id: TestId): TestDef => TESTS.find((t) => t.id === id)!;
export const initialResults = (): Record<TestId, TestResult> => Object.fromEntries(TESTS.map((t) => [t.id, idleResult(t.id, t.name, t.endpoint)])) as Record<TestId, TestResult>;

/** A client with the app's own sign-in that also remembers the HTTP status of the last answer (the typed client hides it on success). */
export function diagClient() {
  const seen: { status: number | null } = { status: null };
  const spy = (async (input: RequestInfo | URL, init?: RequestInit) => { const r = await fetch(input, init); seen.status = r.status; return r; }) as typeof fetch;
  return { seen, client: createClient({ baseUrl: API_BASE, getToken: session.getToken, onUnauthorized: session.refreshOnce, fetch: spy, timeoutMs: 15000 }) };
}

/** The bundled test image (a frame of the authorised demo video) as a local file the upload can read. */
async function bundledUri(): Promise<string> {
  const a = Asset.fromModule(require("../../assets/diag-scene.jpg") as number);
  await a.downloadAsync();
  const uri = a.localUri ?? a.uri;
  if (!uri) throw new Error("the bundled image has no local file");
  return uri;
}

export interface RunContext { signedIn: boolean; /** photo for the camera test, from the small camera view */ uri?: string; signal?: AbortSignal }
interface Body { rid: string; mark: (s: Stage) => void; http: (s: number) => void }
const STEP_STAGE: Record<Step, Stage> = { preparing: "prepare-file", uploading: "send", analysing: "render" };

/** Runs one test and always answers with a result; it never throws. */
export async function runTest(id: TestId, ctx: RunContext): Promise<TestResult> {
  const def = defOf(id);
  const { seen, client } = diagClient();
  const rid = newRequestId("diag");
  const t0 = Date.now();
  let stage: Stage = "build-request";
  const base = idleResult(id, def.name, def.endpoint);
  const done = (r: Partial<TestResult>): TestResult => ({ ...base, requestId: rid, ms: Date.now() - t0, httpStatus: seen.status, ...r });
  const body: Body = { rid, mark: (s) => { stage = s; }, http: (s) => { seen.status = s; } };
  try {
    const out = await bodies[id]({ client, ctx, ...body });
    if (out.skip) return done({ status: "skip", error: out.skip, httpStatus: null });
    return done({ status: "pass", detail: out.detail ?? null });
  } catch (e) {
    const f = classifyFailure(e, stage);
    return done({ status: "fail", stage: f.stage, kind: f.kind, error: f.message, httpStatus: e instanceof ApiError && e.status > 0 ? e.status : seen.status });
  }
}

type Client = ReturnType<typeof diagClient>["client"];
interface Args extends Body { client: Client; ctx: RunContext }
interface Out { detail?: string; skip?: string }
const jsonOf = async (r: Response, mark: Body["mark"]): Promise<unknown> => { mark("parse"); return r.json(); };

const bodies: Record<TestId, (a: Args) => Promise<Out>> = {
  async health({ rid, mark, http, ctx }) {
    mark("build-request");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const onAbort = () => ctl.abort();
    ctx.signal?.addEventListener("abort", onAbort);
    try {
      mark("send");
      const r = await fetch(`${API_ORIGIN}/health`, { signal: ctl.signal, headers: { accept: "application/json", "x-request-id": rid } });
      http(r.status); mark("http-status");
      if (!r.ok) throw new ApiError(r.status, "health", `GET /health answered ${r.status}`);
      const j = (await jsonOf(r, mark)) as { status?: string };
      mark("render");
      if (j.status !== "ok") throw new Error(`unexpected body ${sanitise(JSON.stringify(j))}`);
      return { detail: `status=ok, x-request-id echoed: ${r.headers.get("x-request-id") === rid ? "yes" : "no"}` };
    } finally { clearTimeout(timer); ctx.signal?.removeEventListener("abort", onAbort); }
  },

  async me({ client, rid, mark, ctx }) {
    if (!ctx.signedIn) return { skip: "not signed in" };
    mark("send");
    const r = await client.raw("GET", "/me", undefined, { "x-request-id": rid }, true, 15000, ctx.signal);
    const j = (await jsonOf(r, mark)) as { id?: string; role?: string; roles?: unknown };
    mark("render");
    if (!j || typeof j !== "object" || !j.id) throw new Error("the answer has no user id");
    return { detail: "signed-in answer accepted (no personal data shown)" };
  },

  async events({ client, rid, mark, ctx }) {
    mark("build-request");
    // An impression without a product is rejected by the server before anything is stored: a real JSON POST that records nothing.
    const eventId = uuid();
    const payload = { events: [{ event_id: eventId, type: "impression", visible_ratio: 0.1, visible_ms: 10, surface: "mobile" }] };
    mark("send");
    const r = await client.raw("POST", "/events", payload, { "x-request-id": rid }, true, 15000, ctx.signal);
    const j = (await jsonOf(r, mark)) as { accepted?: number; duplicates?: number; rejected?: { reason?: string }[] };
    mark("render");
    if (typeof j.accepted !== "number" || !Array.isArray(j.rejected)) throw new Error("the answer is not {accepted, duplicates, rejected}");
    if (j.accepted !== 0 || j.rejected.length !== 1) throw new Error(`the dry-run event was not rejected (accepted=${j.accepted}): analytics may have recorded it`);
    return { detail: `dry run: rejected by the server (${sanitise(j.rejected[0]?.reason ?? "no reason")}); nothing recorded` };
  },

  async upload({ client, rid, mark, ctx }) {
    mark("prepare-file");
    const uri = await bundledUri();
    const r = await runScan({ uri, source: "upload", requestId: rid, client, normalise: false, signal: ctx.signal, onStep: (s) => mark(STEP_STAGE[s]) });
    assertRenderable(r.scan);
    return { detail: `scan created, ${describeScan(r.scan).text}` };
  },

  async gallery({ client, rid, mark, ctx }) {
    mark("prepare-file");
    const pick = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, allowsEditing: false });
    const a = pick.assets?.[0];
    if (pick.canceled || !a) return { skip: "picker closed without a photo" };
    const r = await runScan({ uri: a.uri, source: "upload", requestId: rid, client, signal: ctx.signal, onStep: (s) => mark(STEP_STAGE[s]) });
    mark("render"); assertRenderable(r.scan);
    return { detail: `picked ${a.width}x${a.height} -> sent ${r.width}x${r.height}, ${describeScan(r.scan).text}` };
  },

  async camera({ client, rid, mark, ctx }) {
    mark("prepare-file");
    if (!ctx.uri) return { skip: "open the camera view and press Capture" };
    const r = await runScan({ uri: ctx.uri, source: "camera", requestId: rid, client, signal: ctx.signal, onStep: (s) => mark(STEP_STAGE[s]) });
    mark("render"); assertRenderable(r.scan);
    return { detail: `captured, sent ${r.width}x${r.height}, ${describeScan(r.scan).text}` };
  },

  async scene({ client, rid, mark, ctx }) {
    mark("prepare-file");
    const uri = await bundledUri();
    const r = await runScan({ uri, source: "upload", requestId: rid, client, signal: ctx.signal, onStep: (s) => mark(STEP_STAGE[s]) });
    mark("render"); assertRenderable(r.scan);
    const d = describeScan(r.scan);
    if (d.items === 0 && r.scan.outcome !== "ambiguous") throw new Error(`the answer drew nothing (${d.text})`);
    return { detail: `${d.text} in ${r.ms} ms` };
  },
};
