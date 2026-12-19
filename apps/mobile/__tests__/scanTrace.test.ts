import { ApiError } from "@sceneseen/api-client";
import { createTrace, formatLine } from "../src/lib/scanTrace";
import { CaptureError, mapScanError, type ScanErrorCopy } from "../src/lib/scanErrors";
import { fitWithin } from "../src/lib/normalise";
import { probe } from "../src/lib/probe";

const sink = () => ({ log: jest.fn(), warn: jest.fn() });

describe("scan trace buffer", () => {
  it("logs with the [scan] prefix and keeps lines in order", () => {
    const s = sink(); const t = createTrace({ enabled: true, sink: s, now: () => 1 });
    t.log("capture:pressed"); t.warn("takePictureAsync:rejected", { message: "boom" });
    expect(s.log).toHaveBeenCalledWith("[scan] capture:pressed");
    expect(s.warn).toHaveBeenCalledWith('[scan] takePictureAsync:rejected {"message":"boom"}');
    expect(t.lines().map((l) => l.stage)).toEqual(["capture:pressed", "takePictureAsync:rejected"]);
  });
  it("is a ring: the oldest lines drop once capacity is reached", () => {
    const t = createTrace({ enabled: true, capacity: 3, sink: sink() });
    for (let i = 1; i <= 5; i++) t.log(`s${i}`);
    expect(t.lines().map((l) => l.stage)).toEqual(["s3", "s4", "s5"]);
    expect(t.last(2).map((l) => l.stage)).toEqual(["s4", "s5"]);
    expect(t.lines().map((l) => l.n)).toEqual([3, 4, 5]);
  });
  it("does nothing when disabled (production)", () => {
    const s = sink(); const t = createTrace({ enabled: false, sink: s });
    t.log("x"); t.patchLastScan({ status: 200 }, true);
    expect(t.lines()).toHaveLength(0); expect(t.lastScan()).toBeNull(); expect(s.log).not.toHaveBeenCalled();
  });
  it("tracks the last scan and notifies subscribers", () => {
    const t = createTrace({ enabled: true, sink: sink() }); const fn = jest.fn(); const off = t.subscribe(fn);
    t.patchLastScan({ url: "http://x/api/v1/scans", source: "camera" }, true);
    t.patchLastScan({ status: 503, code: "ai_off" });
    expect(t.lastScan()).toMatchObject({ url: "http://x/api/v1/scans", status: 503, code: "ai_off" });
    off(); t.log("later"); expect(fn).toHaveBeenCalledTimes(2);
  });
  it("survives data that cannot be serialised", () => {
    const a: Record<string, unknown> = {}; a.self = a;
    expect(formatLine({ n: 1, at: 0, level: "log", stage: "s", data: a })).toBe("[scan] s [unserialisable]");
  });
});

const copy: ScanErrorCopy = {
  networkTitle: "net", networkBody: (u) => `net ${u}`, timeoutTitle: "timeout", timeoutBody: "tb", tooLargeTitle: "big", tooLargeBody: "bb", unsupportedTitle: "415", unsupportedBody: "ub",
  unavailableTitle: "off", unavailableBody: "ob", rateTitle: "rate", rateBody: "rb", cameraTitle: "cam", cameraBody: "cb", cameraTimeoutBody: "ctb", unknownTitle: "unk", unknownBody: (d) => `unk ${d}`,
};
describe("scan error mapping", () => {
  const url = "http://192.168.100.108:8000/api/v1";
  it("unreachable server names the API URL", () => {
    const r = mapScanError(new ApiError(0, "network", "No connection. Check your internet and try again."), url, copy);
    expect(r).toMatchObject({ kind: "network", body: `net ${url}` });
  });
  it("a client timeout is told apart from unreachable", () => expect(mapScanError(new ApiError(0, "network", "The server took too long to answer."), url, copy).kind).toBe("timeout"));
  it.each([[413, "tooLarge"], [415, "unsupported"], [503, "unavailable"], [429, "rateLimited"]] as const)("HTTP %i", (status, kind) => expect(mapScanError(new ApiError(status, "x", "m"), url, copy).kind).toBe(kind));
  it("unknown HTTP errors keep status, code and message for support", () => expect(mapScanError(new ApiError(500, "boom", "bad"), url, copy).body).toBe("unk 500 boom: bad"));
  it("camera failures and plain errors", () => {
    expect(mapScanError(new CaptureError("cameraTimeout", "t"), url, copy)).toMatchObject({ kind: "cameraTimeout", body: "ctb" });
    expect(mapScanError(new CaptureError("camera", "t"), url, copy)).toMatchObject({ kind: "camera", body: "cb" });
    expect(mapScanError(new Error("weird"), url, copy)).toMatchObject({ kind: "unknown", body: "unk weird" });
    expect(mapScanError("str", url, copy).kind).toBe("unknown");
  });
});

describe("image sizing", () => {
  it("caps the long side at 1600 keeping the ratio, never upscales", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1600, 1600)).toEqual({ width: 1600, height: 1600 });
  });
});

describe("probe", () => {
  it("reports status, latency and a body", async () => {
    const f = jest.fn(async () => new Response('{"status":"ok"}', { status: 200 })) as unknown as typeof fetch;
    expect(await probe("http://x/health", 1000, f)).toMatchObject({ ok: true, status: 200, body: '{"status":"ok"}', error: null });
  });
  it("never throws on network failure", async () => {
    const f = jest.fn(async () => { throw new TypeError("Network request failed"); }) as unknown as typeof fetch;
    expect(await probe("http://x/health", 1000, f)).toMatchObject({ ok: false, status: null, error: "Network request failed" });
  });
});
