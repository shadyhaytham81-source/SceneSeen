import { cookies } from "next/headers";
import type { Session } from "@sceneseen/api-client";
import { API } from "@/lib/config";
import { hosted, hostedLogout, hostedSignIn } from "@/lib/hosted-auth";
import { AT, RT, refreshOnce, clearSession, clientIp, readCapped, sameOrigin, setSession } from "@/lib/session";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: { code: "forbidden", message: "This request did not come from SceneSeen." } }, { status: 403 });
  let data_: { mode?: string } = {};
  try { data_ = JSON.parse(new TextDecoder().decode((await readCapped(req, 10_000)) ?? new ArrayBuffer(0))); } catch { /* not JSON */ }
  if (!data_ || typeof data_ !== "object") return new Response(null, { status: 400 });
  const { mode, ...body } = data_;
  if (mode !== "login" && mode !== "register") return Response.json({ error: { code: "bad_request", message: "Unknown request." } }, { status: 400 });
  let r: Response;
  try {
    r = hosted() ? await hostedSignIn(mode, body) : await fetch(`${API}/api/v1/auth/${mode}`, { method: "POST", headers: { "content-type": "application/json", ...clientIp(req) }, body: JSON.stringify(body), cache: "no-store" });
  } catch { return Response.json({ error: { code: "unavailable", message: "SceneSeen is not reachable right now. Please try again." } }, { status: 503 }); }
  const data = await r.json();
  if (!r.ok) return Response.json(data, { status: r.status });
  if (data.confirmation_required) return Response.json({ confirmation_required: true });
  await setSession(data as Session);
  return Response.json({ user: (data as Session).user });          // tokens never reach page scripts
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return new Response(null, { status: 403 });
  const rt = (await cookies()).get(RT)?.value;
  if (hosted()) {
    let token = (await cookies()).get(AT)?.value;
    if (!token && rt) {
      const fresh = await refreshOnce(rt);
      if (typeof fresh === "object") token = fresh.access_token;
    }
    if (token) await hostedLogout(token).catch(() => undefined);
  } else if (rt) await fetch(`${API}/api/v1/auth/logout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refresh_token: rt }) }).catch(() => undefined);
  await clearSession();
  return new Response(null, { status: 204 });
}
