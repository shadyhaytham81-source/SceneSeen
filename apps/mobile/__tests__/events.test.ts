import { ApiError, type Product } from "@sceneseen/api-client";
import { createEventQueue, createExposure, loadSessionId, uuid, type WireEvent } from "../src/lib/events";
import { shopUrl } from "../src/lib/shop";
import { applyFilter, brandsOf, priceCaps } from "../src/lib/similarFilter";
import { memoryKV } from "../src/lib/storage";

const flushAsync = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
/** Manual timers: nothing runs until `run()`. */
function timers() {
  let n = 0; const t = new Map<number, () => void>();
  return { set: (f: () => void) => { t.set(++n, f); return n; }, clear: (id: unknown) => { t.delete(id as number); }, count: () => t.size,
    run: () => { const all = [...t.entries()]; t.clear(); all.forEach(([, f]) => f()); } };
}

describe("uuid and session id", () => {
  it("makes v4 shaped ids", () => expect(uuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
  it("keeps one session id across loads", async () => {
    const kv = memoryKV(); const a = await loadSessionId(kv); const b = await loadSessionId(kv);
    expect(a).toBe(b); expect(a).toHaveLength(36);
  });
});

describe("event queue", () => {
  const make = (send: (e: WireEvent[]) => Promise<void>, o: { retryable?: (e: unknown) => boolean } = {}) => {
    const tm = timers(); let i = 0;
    const q = createEventQueue({ send, sessionId: async () => "sid-1", id: () => `id-${++i}`, setTimer: tm.set, clearTimer: tm.clear, now: () => new Date(0), flushMs: 10, ...o });
    return { q, tm };
  };
  it("batches events and stamps session, id and surface", async () => {
    const send = jest.fn(async () => {});
    const { q, tm } = make(send);
    q.track({ type: "object_selected", object_id: "o1" }); q.track({ type: "impression", product_id: "p1", rec_type: "similar", rank: 2, visible_ratio: 0.5, visible_ms: 1000 });
    expect(send).not.toHaveBeenCalled();
    tm.run(); await flushAsync();
    expect(send).toHaveBeenCalledTimes(1);
    const batch = (send.mock.calls[0] as unknown as [WireEvent[]])[0];
    expect(batch.map((e) => e.event_id)).toEqual(["id-1", "id-2"]);
    expect(batch[0]).toMatchObject({ session_id: "sid-1", surface: "mobile", type: "object_selected" });
    expect(q.pending()).toBe(0);
  });
  it("retries a failed batch with the SAME event ids", async () => {
    const seen: string[][] = []; let fail = true;
    const send = jest.fn(async (b: WireEvent[]) => { seen.push(b.map((e) => e.event_id)); if (fail) throw new ApiError(0, "network", "No connection."); });
    const { q, tm } = make(send);
    q.track({ type: "impression", product_id: "p1" });
    tm.run(); await flushAsync(); expect(q.pending()).toBe(1);
    fail = false; tm.run(); await flushAsync();
    expect(seen).toEqual([["id-1"], ["id-1"]]); expect(q.pending()).toBe(0);
  });
  it("drops a batch the server will never accept (4xx) but not a 429", async () => {
    const retryable = (e: unknown) => !(e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429);
    const a = make(async () => { throw new ApiError(422, "invalid", "x"); }, { retryable });
    a.q.track({ type: "impression" }); a.tm.run(); await flushAsync(); expect(a.q.pending()).toBe(0);
    const b = make(async () => { throw new ApiError(429, "rate", "x"); }, { retryable });
    b.q.track({ type: "impression" }); b.tm.run(); await flushAsync(); expect(b.q.pending()).toBe(1);
  });
  it("never throws from track, even when sending is broken", () => {
    const { q } = make(async () => { throw new Error("boom"); });
    expect(() => q.track({ type: "impression" })).not.toThrow();
  });
  it("sends at most 50 per request", async () => {
    const send = jest.fn(async () => {});
    const tm = timers();
    const q = createEventQueue({ send, sessionId: async () => "s", setTimer: tm.set, clearTimer: tm.clear, batch: 80 });
    for (let i = 0; i < 120; i++) q.track({ type: "impression" });
    tm.run(); await flushAsync();
    expect((send.mock.calls[0] as unknown as [WireEvent[]])[0]).toHaveLength(50);
  });
});

describe("impression visibility rule", () => {
  const make = () => {
    const tm = timers(); const fire = jest.fn(); let t = 0;
    return { tm, fire, ex: createExposure({ fire, setTimer: tm.set, clearTimer: tm.clear, now: () => t }), at: (ms: number) => { t = ms; } };
  };
  it("fires only after the item stayed visible for 1 s", () => {
    const { ex, tm, fire } = make();
    ex.begin("a", { product_id: "p" }); expect(fire).not.toHaveBeenCalled();
    tm.run(); expect(fire).toHaveBeenCalledWith("a", { product_id: "p" }, 1000);
  });
  it("does not fire when it scrolls away before 1 s", () => {
    const { ex, tm, fire } = make();
    ex.begin("a", {}); ex.end("a"); tm.run(); expect(fire).not.toHaveBeenCalled();
  });
  it("reports each item once", () => {
    const { ex, tm, fire } = make();
    ex.begin("a", {}); tm.run(); ex.begin("a", {}); tm.run(); expect(fire).toHaveBeenCalledTimes(1);
  });
  it("reset clears pending timers", () => {
    const { ex, tm, fire } = make();
    ex.begin("a", {}); ex.reset(); tm.run(); expect(fire).not.toHaveBeenCalled();
  });
});

describe("attributed shop link", () => {
  it("carries scan, object, rank, label and session through /r/", () => {
    const u = shopUrl("p 1", { label: "similar", episode: "e1", scan: "s1", object: "o1", rank: 3 }, "sid-1", "http://api:8000");
    expect(u).toBe("http://api:8000/r/p%201?s=mobile&l=similar&e=e1&scan=s1&o=o1&rank=3&sid=sid-1");
  });
  it("omits what it does not know (ranks are 1-based, as the API requires)", () => {
    expect(shopUrl("p", { rank: 1 }, undefined, "http://api")).toBe("http://api/r/p?s=mobile&rank=1");
  });
});

const prod = (id: string, brand: string, price: number | null): Product => ({ id, title: id, price, compare_at_price: null, currency: "EGP", available: true, category: "x", product_type: null, umbrella: null, colors: [], image_url: null, brand: { id: brand, name: brand, slug: brand, partner_verified: false } } as Product);
describe("similar filters", () => {
  const items = [prod("a", "B1", 100), prod("b", "B1", 300), prod("c", "B2", 500), prod("d", "B2", null), prod("e", "B3", 900)];
  it("lists brands, most products first", () => expect(brandsOf(items).map((b) => [b.id, b.n])).toEqual([["B1", 2], ["B2", 2], ["B3", 1]]));
  it("filters by brand", () => expect(applyFilter(items, { brand: "B2", maxPrice: null }).map((p) => p.id)).toEqual(["c", "d"]));
  it("a price ceiling excludes unknown prices", () => expect(applyFilter(items, { brand: null, maxPrice: 500 }).map((p) => p.id)).toEqual(["a", "b", "c"]));
  it("offers ceilings only when prices vary, all below the top price", () => {
    const caps = priceCaps(items); expect(caps.length).toBeGreaterThan(0); expect(Math.max(...caps)).toBeLessThan(900);
    expect(priceCaps([prod("a", "B", 100), prod("b", "B", 100), prod("c", "B", 100)])).toEqual([]);
  });
});
