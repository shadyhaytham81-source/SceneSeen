import { describe, expect, it, vi } from "vitest";
import { ApiError, createClient, money, storeLink, timecode } from "./index";

const res = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("client", () => {
  it("sends the token and drops empty query values", async () => {
    const f = vi.fn(async () => res(200, { items: [], total: 0 }));
    await createClient({ baseUrl: "http://a/api/v1", getToken: () => "tok", fetch: f as unknown as typeof fetch }).discover.products({ q: "a b", type: "" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://a/api/v1/products?q=a%20b");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
  });
  it("turns the API error shape into ApiError", async () => {
    const c = createClient({ baseUrl: "x", fetch: (async () => res(409, { error: { code: "rights_missing", message: "No" } })) as unknown as typeof fetch });
    await expect(c.studio.publish("1")).rejects.toMatchObject({ status: 409, code: "rights_missing", message: "No" } satisfies Partial<ApiError>);
  });
  it("refreshes once and retries once", async () => {
    let n = 0;
    const onUnauthorized = vi.fn(async () => true);
    const c = createClient({ baseUrl: "x", getToken: () => "t", onUnauthorized, fetch: (async () => (n++ === 0 ? res(401, {}) : res(200, { id: "1" }))) as unknown as typeof fetch });
    expect(await c.me.get()).toEqual({ id: "1" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    const always = createClient({ baseUrl: "x", getToken: () => "t", onUnauthorized: async () => true, fetch: (async () => res(401, {})) as unknown as typeof fetch });
    await expect(always.me.get()).rejects.toMatchObject({ status: 401 });
  });
  it("explains a lost connection", async () => {
    const c = createClient({ baseUrl: "x", fetch: (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch });
    await expect(c.discover.home()).rejects.toMatchObject({ status: 0, code: "network" });
    for (const m of ["Network request failed", "fetch failed: The Internet connection appears to be offline.", "Failed to fetch", "Load failed", "Could not connect to the server."]) {
      const n = createClient({ baseUrl: "x", fetch: (async () => { throw new TypeError(m); }) as unknown as typeof fetch });
      await expect(n.discover.home()).rejects.toMatchObject({ code: "network" });
    }
  });
  it("never calls a request that could not be built a connection problem (the iPhone upload bug)", async () => {
    const c = createClient({ baseUrl: "x", fetch: (async () => { throw new Error("`uri` is not supported for React Native's FormData"); }) as unknown as typeof fetch });
    const e = await c.discover.home().catch((x) => x);
    expect(e).toMatchObject({ status: 0, code: "request_failed" });
    expect(e.message).toMatch(/could not be sent/);
  });
  it("cancels a scan for real: before and during the request, against a real server", async () => {
    const { createServer } = await import("node:http");
    let closed = 0;
    const srv = createServer((req) => { req.on("close", () => undefined); req.socket.on("close", () => closed++); }).listen(0);   // never answers
    const c = createClient({ baseUrl: `http://127.0.0.1:${(srv.address() as { port: number }).port}` });
    const early = new AbortController(); early.abort();
    await expect(c.scans.create(new Blob(["a"]), {}, early.signal)).rejects.toMatchObject({ code: "cancelled" });
    const mid = new AbortController(), p = c.scans.create(new Blob(["a"]), {}, mid.signal);
    setTimeout(() => mid.abort(), 150);
    await expect(p).rejects.toMatchObject({ code: "cancelled" });
    await new Promise((r) => setTimeout(r, 150));
    expect(closed).toBeGreaterThan(0);                        // the connection itself was dropped
    srv.closeAllConnections(); srv.close();
  });
  it("formats", () => {
    expect(timecode(65.9)).toBe("1:05"); expect(timecode(3725)).toBe("1:02:05");
    expect(money(null, "EGP")).toBeNull(); expect(money(1200, "EGP")).toContain("1,200");
    expect(storeLink("http://a", "p", { label: "exact" })).toBe("http://a/r/p?l=exact");
  });
  it("scans.region posts the crop to the scan with the guest token and a request id", async () => {
    const f = vi.fn(async () => res(200, { item: { label: "shirt", category: "tops", similar: [], message: null } }));
    const c = createClient({ baseUrl: "http://a/api/v1", fetch: f as unknown as typeof fetch });
    const out = await c.scans.region("s 1", new Blob(["x"]), { label: "top" }, "scantok", undefined, "reg12345678");
    expect(out.item.category).toBe("tops");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://a/api/v1/scans/s%201/region");
    expect(init.method).toBe("POST");
    const h = init.headers as Record<string, string>;
    expect(h["x-scan-token"]).toBe("scantok"); expect(h["x-request-id"]).toBe("reg12345678");
    expect(h["content-type"]).toBeUndefined();                       // multipart: the boundary is set by fetch
    const fd = init.body as FormData;
    expect(fd.get("label")).toBe("top"); expect(fd.get("image")).toBeInstanceOf(Blob);
  });
  it("scans.region on a server without the endpoint is a 404 ApiError the app can handle", async () => {
    const c = createClient({ baseUrl: "x", fetch: (async () => res(404, { error: { code: "not_found", message: "Not found" } })) as unknown as typeof fetch });
    await expect(c.scans.region("s", new Blob(["x"]))).rejects.toMatchObject({ status: 404 });
  });
});
