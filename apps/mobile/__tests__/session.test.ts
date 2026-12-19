import { ApiError, type Me, type Session } from "@sceneseen/api-client";
import { createSessionManager } from "../src/lib/session";
import { memoryKV } from "../src/lib/storage";

const user: Me = { id: "u1", email: "a@b.co", name: "A", role: "viewer", locale: "en", organizations: [] };
const sess = (n: number, expires = 900): Session => ({ access_token: `access${n}`, refresh_token: `refresh${n}`, token_type: "bearer", expires_in: expires, user });

async function setup(refresh: jest.Mock) {
  const kv = memoryKV();
  const m = createSessionManager({ kv, refresh });
  await m.set(sess(0));
  return { m, kv };
}

describe("session refresh", () => {
  it("runs ONE refresh for many parallel 401s and sends the refresh token once", async () => {
    let release!: (s: Session) => void;
    const refresh = jest.fn(() => new Promise<Session>((r) => { release = r; }));
    const { m } = await setup(refresh);
    const calls = [m.refreshOnce(), m.refreshOnce(), m.refreshOnce(), m.refreshOnce()];
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith("refresh0");
    release(sess(1));
    expect(await Promise.all(calls)).toEqual([true, true, true, true]);
    expect(await m.getToken()).toBe("access1");
  });

  it("uses the rotated refresh token next time (never the old one)", async () => {
    const refresh = jest.fn(async (t: string) => (t === "refresh0" ? sess(1) : sess(2)));
    const { m } = await setup(refresh);
    await m.refreshOnce();
    await m.refreshOnce();
    expect(refresh.mock.calls.map((c) => c[0])).toEqual(["refresh0", "refresh1"]);
  });

  it("refreshes before use when the access token is about to expire, once for parallel callers", async () => {
    const refresh = jest.fn(async () => sess(1));
    const kv = memoryKV();
    let now = 0;
    const m = createSessionManager({ kv, refresh, now: () => now });
    await m.set(sess(0, 60));
    now = 40_000; // 20 s left, inside the 30 s skew
    const tokens = await Promise.all([m.getToken(), m.getToken(), m.getToken()]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(tokens).toEqual(["access1", "access1", "access1"]);
  });

  it("ends the session when the server rejects the refresh token", async () => {
    const { m, kv } = await setup(jest.fn(async () => { throw new ApiError(401, "unauthorized", "no"); }));
    expect(await m.refreshOnce()).toBe(false);
    expect(m.store.get().user).toBeNull();
    expect(await kv.get("sceneseen.session.v1")).toBeNull();
  });

  it("keeps the session through a network failure", async () => {
    const { m } = await setup(jest.fn(async () => { throw new ApiError(0, "network", "offline"); }));
    expect(await m.refreshOnce()).toBe(false);
    expect(m.store.get().user).not.toBeNull();
    expect(m.refreshToken()).toBe("refresh0");
  });

  it("restores from storage on load", async () => {
    const { kv } = await setup(jest.fn());
    const m2 = createSessionManager({ kv, refresh: jest.fn() });
    await m2.load();
    expect(m2.store.get()).toMatchObject({ ready: true, user: { id: "u1" } });
    expect(m2.refreshToken()).toBe("refresh0");
  });
});
