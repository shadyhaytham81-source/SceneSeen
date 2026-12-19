"use client";
import { createClient } from "@sceneseen/api-client";
/** Browser client: same origin, cookies only. */
export const api = createClient({ baseUrl: "/api/proxy" });
export async function signIn(mode: "login" | "register", b: { email: string; password: string; name?: string }) {
  const r = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode, ...b }) });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.error?.message ?? "Could not sign in."), { fields: d.error?.fields });
  if (d.confirmation_required) return null;
  return d.user as import("@sceneseen/api-client").Me;
}
export const signOut = () => fetch("/api/session", { method: "DELETE" });
/** Where a person lands after signing in. */
export function homeFor(me: import("@sceneseen/api-client").Me): string {
  if (me.role === "admin") return "/control";
  if (me.role === "verifier") return "/control";
  if ((me.role as string) === "operator") return "/studio";
  const ok = me.organizations.filter((o) => o.status === "approved");
  if (ok.some((o) => o.kind === "production")) return "/studio";
  if (ok.some((o) => o.kind === "brand")) return "/business";
  if (me.organizations.some((o) => o.kind === "brand")) return "/business"; // an application that is not approved yet shows its status there
  return "/";
}
