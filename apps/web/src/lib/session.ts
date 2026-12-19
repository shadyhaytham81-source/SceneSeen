import "server-only";
import { hosted, hostedRefresh } from "./hosted-auth";
import { cookies } from "next/headers";
import type { Session } from "@sceneseen/api-client";
import { API } from "./config";

/** Tokens live only in httpOnly cookies: page scripts can never read them. */
const prod = process.env.NODE_ENV === "production";
export const AT = prod ? "__Host-ss_at" : "ss_at";
export const RT = prod ? "__Host-ss_rt" : "ss_rt";
const opts = { httpOnly: true, secure: prod, sameSite: "lax" as const, path: "/" };

export async function setSession(s: Pick<Session, "access_token" | "refresh_token" | "expires_in">) {
  const c = await cookies();
  c.set(AT, s.access_token, { ...opts, maxAge: s.expires_in });
  c.set(RT, s.refresh_token, { ...opts, maxAge: 30 * 86400 });
}
export async function clearSession() {
  const c = await cookies();
  c.set(AT, "", { ...opts, maxAge: 0 });
  c.set(RT, "", { ...opts, maxAge: 0 });
}

// Refresh tokens rotate and reuse ends the session, so parallel requests of one browser must share one refresh.
/** "ended" only on a definite refusal. A busy or unreachable API must never sign people out. */
export type Refreshed = Session | "ended" | "later";
const flights = new Map<string, Promise<Refreshed>>();
export function refreshOnce(rt: string, ip: Record<string, string> = {}): Promise<Refreshed> {
  let p = flights.get(rt);
  if (!p) {
    p = (async () => {
      try {
        if (hosted()) return await hostedRefresh(rt);
        const r = await fetch(`${API}/api/v1/auth/refresh`, { method: "POST", headers: { "content-type": "application/json", ...ip }, body: JSON.stringify({ refresh_token: rt }), cache: "no-store" });
        return r.ok ? ((await r.json()) as Session) : r.status === 401 ? "ended" : "later";
      } catch { return "later"; }
    })();
    flights.set(rt, p);
    void p.finally(() => setTimeout(() => flights.delete(rt), 15_000));   // late siblings reuse the result
  }
  return p;
}

/** CSRF: state-changing requests must come from our own pages. SameSite=Lax is the first line, this is the second. */
export function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = req.headers.get("origin");
  if (!origin) return site === "same-origin";
  try { return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host")); } catch { return false; }
}

/** The viewer's address, stated to the API with a shared secret (PROXY_SECRET) so per-address limits apply to people, not to this server. */
export function clientIp(req: Request): Record<string, string> {
  const secret = process.env.PROXY_SECRET, n = Number(process.env.WEB_TRUSTED_PROXIES ?? 0);
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const ip = n > 0 ? chain.at(-n) : undefined;                    // only entries written by proxies we run or trust
  return secret && ip ? { "x-sceneseen-proxy": secret, "x-sceneseen-client-ip": ip } : {};
}

/** Read a body, but never more than `max` bytes. null = too large. */
export async function readCapped(req: Request, max: number): Promise<ArrayBuffer | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  if (!req.body) return new ArrayBuffer(0);
  const parts: Uint8Array[] = [];
  let n = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out.buffer;
}
