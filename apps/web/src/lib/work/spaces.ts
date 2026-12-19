import type { Me } from "@sceneseen/api-client";

/** One place a signed-in person can go. Derived only from /me: the server still checks every request. */
export interface Space {
  id: "viewer" | "brand" | "production" | "control";
  href: string;
  /** Organisations behind this space (approved ones open it; pending ones are shown as waiting). */
  orgs: { id: string; name: string; pending: boolean }[];
  /** Opened through the administrator role, not through a membership. */
  asAdmin: boolean;
}

const op = (me: Me) => me.role === "operator";

export function spacesFor(me: Me): Space[] {
  const admin = me.role === "admin";
  const orgs = (kind: "brand" | "production") =>
    me.organizations.filter((o) => o.kind === kind).map((o) => ({ id: o.id, name: o.name, pending: o.status !== "approved" }));
  const brand = orgs("brand"), prod = orgs("production");
  const out: Space[] = [{ id: "viewer", href: "/saved", orgs: [], asAdmin: false }];
  if (brand.length || admin) out.push({ id: "brand", href: "/business", orgs: brand, asAdmin: admin && !brand.some((o) => !o.pending) });
  if (prod.length || admin || op(me)) out.push({ id: "production", href: "/studio", orgs: prod, asAdmin: (admin || op(me)) && !prod.some((o) => !o.pending) });
  if (admin || me.role === "verifier") out.push({ id: "control", href: "/control", orgs: [], asAdmin: false });
  return out;
}

export function spaceOfPath(path: string): Space["id"] | null {
  if (path.startsWith("/business")) return "brand";
  if (path.startsWith("/studio")) return "production";
  if (path.startsWith("/control")) return "control";
  return null;
}

export const initials = (me: Pick<Me, "name" | "email">) =>
  (me.name || me.email).split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
