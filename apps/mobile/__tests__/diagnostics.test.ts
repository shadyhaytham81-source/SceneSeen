import { ApiError } from "@sceneseen/api-client";
import { assertRenderable, classifyFailure, describeScan, formatReport, idleResult, RenderError, REQUEST_ID, sanitise, type TestResult } from "../src/lib/diagnostics";
import { CaptureError, FileError } from "../src/lib/scanErrors";
import { newRequestId } from "../src/lib/scanRun";
import { product, scan } from "./fixtures";

jest.mock("expo-asset", () => ({ Asset: { fromModule: () => ({ downloadAsync: async () => {}, localUri: "file:///bundled/diag-scene.jpg", uri: "http://x/diag-scene.jpg" }) } }));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })) }));
jest.mock("../src/lib/upload", () => ({ toUpload: jest.fn(async () => new Blob(["jpeg"], { type: "image/jpeg" })) }));
jest.mock("../src/lib/normalise", () => ({ normaliseImage: jest.fn(async (uri: string) => ({ uri, width: 640, height: 360, changed: false })) }));

describe("failure classification: where a request broke and why", () => {
  it.each([
    [new ApiError(0, "network", "No connection."), "send", "network"],
    [new ApiError(0, "timeout", "The server took too long to answer."), "send", "timeout"],
    [new ApiError(0, "request_failed", "The request could not be sent (`uri` is not supported)."), "build-request", "request"],
    [new ApiError(0, "cancelled", "Cancelled."), "send", "cancelled"],
    [new ApiError(401, "unauthorized", "Sign in."), "http-status", "auth"],
    [new ApiError(403, "forbidden", "No."), "http-status", "auth"],
    [new ApiError(422, "validation", "Bad image."), "http-status", "validation"],
    [new ApiError(413, "too_large", "Too big."), "http-status", "validation"],
    [new ApiError(404, "not_found", "No."), "http-status", "validation"],
    [new ApiError(429, "rate", "Slow down."), "http-status", "rate"],
    [new ApiError(503, "ai_unavailable", "Recognition is off."), "http-status", "model"],
    [new ApiError(500, "internal", "Oops"), "http-status", "server"],
    [new FileError("File does not exist"), "prepare-file", "file"],
    [new CaptureError("camera", "no uri"), "prepare-file", "camera"],
    [new SyntaxError("Unexpected token <"), "parse", "parse"],
    [new RenderError("detected_items is not a list"), "render", "render"],
  ] as const)("%#: %s", (e, stage, kind) => {
    expect(classifyFailure(e, "send")).toMatchObject({ stage, kind });
  });
  it("a plain error is classified by the stage it happened in", () => {
    expect(classifyFailure(new TypeError("Network request failed"), "send").kind).toBe("network");
    expect(classifyFailure(new TypeError("body is not supported"), "send").kind).toBe("request");
    expect(classifyFailure(new Error("denied"), "prepare-file").kind).toBe("file");
    expect(classifyFailure(new Error("x"), "build-request").kind).toBe("request");
    const abort = new Error("aborted"); abort.name = "AbortError";
    expect(classifyFailure(abort, "send").kind).toBe("timeout");
  });
});

describe("sanitised output", () => {
  it("removes tokens, e-mail addresses, long secrets and home directories", () => {
    const dirty = "Bearer abc.def-ghi failed for shady@example.com token=sekret123 file:///Users/shady/Library/Caches/img-1.jpg /Users/shady/x " + "A".repeat(40);
    const clean = sanitise(dirty);
    for (const leak of ["abc.def-ghi", "shady@example.com", "sekret123", "/Users/shady", "A".repeat(40)]) expect(clean).not.toContain(leak);
    expect(clean).toContain("img-1.jpg");
  });
  it("is cut to a screen-friendly length", () => expect(sanitise("x ".repeat(500)).length).toBeLessThanOrEqual(240));
  it("request ids made by the app are accepted by the API's rule", () => {
    for (let i = 0; i < 50; i++) expect(newRequestId("diag")).toMatch(REQUEST_ID);
  });
});

describe("what a scan answer means", () => {
  it("known scene, discovery, and choose-a-scene", () => {
    expect(describeScan(scan({ outcome: "recognised" })).path).toBe("known scene");
    expect(describeScan(scan({ outcome: "manual" })).path).toBe("known scene");
    expect(describeScan(scan({ outcome: "ambiguous" })).path).toBe("choose scene");
    const u = describeScan(scan({ outcome: "unknown", detected_items: [{ label: "bag", category: "bags", detection_confidence: 1, box: [0, 0, 1, 1], message: null, similar: [{ label: "Similar", similarity: 0.5, product: product("p") }] }] }));
    expect(u).toMatchObject({ path: "discovery", items: 1 });
    expect(u.text).toBe("outcome=unknown path=discovery items=1 similar=1");
  });
  it("render check: a malformed answer fails in the render stage", () => {
    expect(() => assertRenderable(scan({}))).not.toThrow();
    expect(() => assertRenderable({ ...scan({}), detected_items: undefined } as never)).toThrow(RenderError);
    expect(() => assertRenderable(scan({ detected_items: [{ label: "x", category: "y", detection_confidence: 1, box: [0, 0, 2, 1], message: null, similar: [] }] }))).toThrow(/box/);
  });
});

describe("the shared report", () => {
  const env = { api: "http://192.168.1.2:8000/api/v1", signedIn: true, platform: "ios", appVersion: "1.0.0", sdk: "58.0.0", at: "2026-12-04T10:00:00Z" };
  const pass: TestResult = { ...idleResult("health", "a. Server reachable", "GET /health"), status: "pass", httpStatus: 200, ms: 12, requestId: "diagabc123456789", detail: "status=ok" };
  const fail: TestResult = { ...idleResult("upload", "d. Upload", "POST /api/v1/scans"), status: "fail", httpStatus: null, ms: 40, stage: "build-request", kind: "request", error: "uri is not supported", requestId: "diagxyz123456789" };
  it("lists every result with endpoint, status, time, stage, error and request id, and nothing personal", () => {
    const text = formatReport([pass, fail, idleResult("me", "b", "GET /me")], env, ["12:00:00.000 upload:start {}"]);
    for (const part of ["PASS  a. Server reachable", "GET /health", "http: 200", "12 ms", "FAIL  d. Upload", "failed at: build-request   kind: request", "uri is not supported", "diagabc123456789", "diagxyz123456789", "1 passed, 1 failed", "upload:start"]) expect(text).toContain(part);
    expect(text).not.toMatch(/@|bearer|token/i);
    expect(text).not.toContain("NOT RUN");
  });
});

describe("runTest against a fake server", () => {
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const real = global.fetch;
  afterEach(() => { global.fetch = real; });
  const load = () => (jest.requireActual("../src/lib/diagTests") as typeof import("../src/lib/diagTests"));

  it("health passes and sends a request id the server can echo", async () => {
    const seen: string[] = [];
    global.fetch = jest.fn(async (_u: unknown, init?: RequestInit) => { const rid = (init?.headers as Record<string, string>)["x-request-id"]!; seen.push(rid); return json(200, { status: "ok" }, { "x-request-id": rid }); }) as never;
    const r = await load().runTest("health", { signedIn: false });
    expect(r).toMatchObject({ status: "pass", httpStatus: 200 });
    expect(r.requestId).toBe(seen[0]);
    expect(r.requestId).toMatch(REQUEST_ID);
  });
  it("health on a dead network fails in `send` as network, with a duration", async () => {
    global.fetch = jest.fn(async () => { throw new TypeError("Network request failed"); }) as never;
    const r = await load().runTest("health", { signedIn: false });
    expect(r).toMatchObject({ status: "fail", stage: "send", kind: "network", httpStatus: null });
    expect(r.ms).not.toBeNull();
  });
  it("health that answers 500 fails at http-status with the status", async () => {
    global.fetch = jest.fn(async () => json(500, { error: { code: "internal", message: "boom" } })) as never;
    expect(await load().runTest("health", { signedIn: false })).toMatchObject({ status: "fail", stage: "http-status", kind: "server", httpStatus: 500 });
  });
  it("me is skipped for a guest", async () => {
    const fetchSpy = jest.fn(); global.fetch = fetchSpy as never;
    expect(await load().runTest("me", { signedIn: false })).toMatchObject({ status: "skip", error: "not signed in" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it("me with a 401 is an auth failure", async () => {
    global.fetch = jest.fn(async () => json(401, { error: { code: "unauthorized", message: "Sign in." } })) as never;
    expect(await load().runTest("me", { signedIn: true })).toMatchObject({ status: "fail", kind: "auth", stage: "http-status", httpStatus: 401 });
  });
  it("events is a dry run: passes only when the server rejects the event and records nothing", async () => {
    global.fetch = jest.fn(async () => json(200, { accepted: 0, duplicates: 0, rejected: [{ event_id: "x", reason: "unknown or unavailable product" }] })) as never;
    const ok = await load().runTest("events", { signedIn: false });
    expect(ok.status).toBe("pass"); expect(ok.detail).toMatch(/nothing recorded/);
    global.fetch = jest.fn(async () => json(200, { accepted: 1, duplicates: 0, rejected: [] })) as never;
    expect(await load().runTest("events", { signedIn: false })).toMatchObject({ status: "fail", stage: "render" });
  });
  it("a body that is not JSON fails in `parse`", async () => {
    global.fetch = jest.fn(async () => new Response("<html>proxy</html>", { status: 200 })) as never;
    expect(await load().runTest("events", { signedIn: false })).toMatchObject({ status: "fail", stage: "parse", kind: "parse" });
  });
  it("scene analysis: bundled image through the whole pipeline reports outcome, path and items", async () => {
    const answer = scan({ outcome: "unknown", episode: null, detected_items: [{ label: "bag", category: "bags", detection_confidence: 1, box: [0.1, 0.1, 0.5, 0.5], message: null, similar: [] }] });
    global.fetch = jest.fn(async () => json(201, answer)) as never;
    const r = await load().runTest("scene", { signedIn: false });
    expect(r).toMatchObject({ status: "pass", httpStatus: 201 });
    expect(r.detail).toMatch(/outcome=unknown path=discovery items=1/);
  });
  it("upload answered 503 is a model failure; answered with a broken shape is a render failure", async () => {
    global.fetch = jest.fn(async () => json(503, { error: { code: "ai_unavailable", message: "off" } })) as never;
    expect(await load().runTest("upload", { signedIn: false })).toMatchObject({ status: "fail", kind: "model", httpStatus: 503, stage: "http-status" });
    global.fetch = jest.fn(async () => json(201, { id: "s", outcome: "recognised" })) as never;
    expect(await load().runTest("upload", { signedIn: false })).toMatchObject({ status: "fail", stage: "render", kind: "render" });
  });
  it("gallery picker closed without a photo is a skip, not a failure; camera without a photo asks for one", async () => {
    expect(await load().runTest("gallery", { signedIn: false })).toMatchObject({ status: "skip" });
    expect(await load().runTest("camera", { signedIn: false })).toMatchObject({ status: "skip" });
  });
});
