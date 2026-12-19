import "server-only";
import type { Session } from "@sceneseen/api-client";
import { API } from "./config";

export const hosted = () => process.env.AUTH_PROVIDER === "supabase";

function provider(path: string, data?: unknown, token?: string) {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || new URL(url).origin !== url || !url.startsWith("https://") || !key || key.startsWith("sb_secret_"))
    throw Error("Missing hosted sign-in configuration");
  return fetch(url + "/auth/v1/" + path, {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000),
    headers: { apikey: key, "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}
function unavailable(status: number) {
  const message = status === 429 ? "Too many attempts. Try again later." :
    status === 503 ? "Sign-in is unavailable. Try again shortly." :
    "Check your email and password. Confirm your email before signing in.";
  return Response.json({error:{code:"auth_failed",message}}, {status});
}
function valid(data: Partial<Session>) {
  return typeof data.access_token === "string" && !!data.access_token && typeof data.refresh_token === "string" &&
    !!data.refresh_token && Number.isFinite(data.expires_in) && Number(data.expires_in)>0;
}
// Internal response consumed only by the session route, which returns the verified profile.
export async function hostedSignIn(mode: "register"|"login", input: Record<string,unknown>) {
  const { email, password, name } = input;
  if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) return unavailable(400);
  const register = mode === "register";
  const r = await provider(register ? "signup" : "token?grant_type=password", {
    email: email.trim(), password, ...(register && typeof name === "string" ? {data:{name:name.trim().slice(0,120)}} : {}),
  });
  if (!r.ok) return unavailable(r.status === 429 ? 429 : r.status >= 500 ? 503 : 400);
  const data = await r.json();
  if (register && !data.access_token && data.id) return Response.json({confirmation_required:true});
  if (!valid(data)) return unavailable(503);
  const profile = await fetch(API + "/api/v1/me", { cache:"no-store", redirect:"error", signal:AbortSignal.timeout(12000),
    headers:{ authorization:"Bearer " + data.access_token } });
  if (!profile.ok) {
    await hostedLogout(data.access_token).catch(()=>undefined);
    return unavailable(profile.status >= 500 ? 503 : 403);
  }
  return Response.json({access_token:data.access_token,refresh_token:data.refresh_token,expires_in:data.expires_in,user:await profile.json()});
}
export async function hostedRefresh(refresh_token: string): Promise<Session|"ended"|"later"> {
  const r = await provider("token?grant_type=refresh_token", {refresh_token});
  if (!r.ok) return [400,401,403].includes(r.status) ? "ended" : "later";
  const data = await r.json();
  return valid(data) ? data : "later";
}
export async function hostedLogout(token: string) {
  await provider("logout?scope=local", undefined, token);
}
