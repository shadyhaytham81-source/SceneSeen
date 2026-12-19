import type { Me, OrgRef, Placement, StudioEpisode } from "@sceneseen/api-client";

export type Section = "studio" | "brand" | "admin";
const approved = (me: Me, kind: OrgRef["kind"]) => me.organizations.filter((o) => o.status === "approved" && o.kind === kind);

/** Which workspaces a person may open. Verifiers see only the admin portal's verification queue. */
export function sectionsFor(me: Me): Section[] {
  const out: Section[] = [];
  if (me.role === "admin" || approved(me, "production").length) out.push("studio");
  if (me.role === "admin" || approved(me, "brand").length) out.push("brand");
  if (me.role === "admin" || me.role === "verifier") out.push("admin");
  return out;
}
export const canOpen = (me: Me, s: Section) => sectionsFor(me).includes(s);
/** Organisations a person may create things in. */
export const workOrgs = (me: Me, kind: OrgRef["kind"]) => approved(me, kind);
export const ownedOrgs = (me: Me) => me.organizations.filter((o) => o.status === "approved" && o.role === "owner");
export const isOwner = (me: Me, orgId: string) => me.role === "admin" || me.organizations.some((o) => o.id === orgId && o.role === "owner" && o.status === "approved");

export interface AdminNavItem { id: string; label: string }
export const ADMIN_NAV: (AdminNavItem & { verifierOk?: boolean })[] = [
  { id: "", label: "Overview" }, { id: "verification", label: "Verification", verifierOk: true }, { id: "users", label: "Users" }, { id: "organisations", label: "Organisations" },
  { id: "products", label: "Products" }, { id: "episodes", label: "Episodes" }, { id: "jobs", label: "Jobs" }, { id: "audit", label: "Audit log" }, { id: "messages", label: "Messages" }, { id: "clients", label: "API clients" },
];
export const adminNavFor = (me: Me) => (me.role === "admin" ? ADMIN_NAV : ADMIN_NAV.filter((n) => n.verifierOk));

type Flags = Pick<StudioEpisode, "can_edit" | "can_verify" | "can_approve">;
export const episodeGate = (ep: Flags) => ({ edit: ep.can_edit, verify: ep.can_verify, approve: ep.can_approve, readOnly: !ep.can_verify && !ep.can_edit });
/** Nobody approves their own submission, except an administrator. */
export function canDecide(ep: Flags, me: Me, p: Pick<Placement, "status" | "submitted_by">, action: "approve" | "reject" | "revoke" | "withdraw" | "dispute"): boolean {
  const own = p.submitted_by === me.id;
  switch (action) {
    case "approve": return ep.can_approve && (p.status === "pending" || p.status === "disputed") && (!own || me.role === "admin");
    case "reject": return ep.can_approve && (p.status === "pending" || p.status === "disputed");
    case "revoke": return ep.can_approve && (p.status === "approved" || p.status === "disputed");
    case "withdraw": return p.status === "pending" && (own || me.role === "admin") && ep.can_verify;
    case "dispute": return p.status === "approved" && ep.can_verify;
  }
}
