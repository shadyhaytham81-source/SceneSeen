import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { API } from "@/lib/config";
import { AT, RT, clearSession, clientIp, readCapped, refreshOnce, sameOrigin, setSession } from "@/lib/session";

/** Same-origin door to the API. Adds the bearer token from the httpOnly cookie; refreshes it when it has expired. */
const SEND = ["content-type", "accept", "x-scan-token", "user-agent", "range"];
const BACK = ["content-type", "content-disposition", "cache-control", "retry-after", "x-request-id", "content-range", "accept-ranges"];

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const deny = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });
  if (path[0] === "auth" || path[0] === "integration" || path.some((p) => p === "." || p === ".." || /[\/\\%]/.test(p))) return deny(404, "not_found", "Not found.");
  if (!["GET", "HEAD"].includes(req.method) && !sameOrigin(req)) return deny(403, "forbidden", "This request did not come from SceneSeen.");
  const url = `${API}/api/v1/${path.map(encodeURIComponent).join("/")}${req.nextUrl.search}`;
  const jar = await cookies();
  let at = jar.get(AT)?.value;
  const rt = jar.get(RT)?.value;
  const headers = new Headers();
  for (const h of SEND) { const v = req.headers.get(h); if (v) headers.set(h, v); }
  const ip = clientIp(req);
  for (const [k, v] of Object.entries(ip)) headers.set(k, v);

  if (!at && rt) {
    const s = await refreshOnce(rt, ip);
    if (typeof s === "object") { await setSession(s); at = s.access_token; }
    else if (s === "ended") await clearSession();
    else return deny(503, "unavailable", "SceneSeen is busy right now. Please try again.");
  }
  const big = req.method === "PUT" && path.at(-1) === "video";
  const body = ["GET", "HEAD"].includes(req.method) ? undefined : big ? req.body : await readCapped(req, (at && req.method === "POST" && /^(ops\/)?brands\/[^/]+\/images\/bulk$/.test(path.join("/")) ? 65 : 12) * 1024 * 1024);
  if (body === null && !big) return deny(413, "too_large", "The upload is too large.");
  const go = (t?: string) => {
    if (t) headers.set("authorization", `Bearer ${t}`); else headers.delete("authorization");
    return fetch(url, { method: req.method, headers, body: body as BodyInit | undefined, redirect: "manual", cache: "no-store", ...(big ? { duplex: "half" } : {}) } as RequestInit);
  };
  let r: Response;
  try { r = await go(at); } catch { return deny(503, "unavailable", "SceneSeen is not reachable right now. Please try again."); }
  if (r.status === 401 && at && rt && !big) {
    const s = await refreshOnce(rt, ip);
    if (typeof s === "object") { await setSession(s); r = await go(s.access_token); } else if (s === "ended") await clearSession();
  }
  const out = new Headers();
  for (const h of BACK) { const v = r.headers.get(h); if (v) out.set(h, v); }
  return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: out });
}
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE, handle as HEAD };
