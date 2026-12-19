import type { Me } from "@sceneseen/api-client";

export interface OpsNavItem { id: string; label: string }
/** Operators and administrators. (The shared client types only list admin, verifier and viewer; the API also issues "operator".) */
export const isOperator = (me: Pick<Me, "role">) => (me.role as string) === "admin" || (me.role as string) === "operator";
export const isAdmin = (me: Pick<Me, "role">) => me.role === "admin";

/** /studio for internal content operators and administrators (producers keep their own pages). */
export const STUDIO_OPS_NAV: OpsNavItem[] = [
  { id: "", label: "Content Library" }, { id: "upload", label: "Upload Content" }, { id: "queue", label: "Processing Queue" }, { id: "scenes", label: "Scene Explorer" },
  { id: "review", label: "Object Review" }, { id: "publishing", label: "Publishing" }, { id: "recognition", label: "Recognition Lab" },
];
/** /control for administrators: platform data first, then people and records. */
export const CONTROL_NAV: OpsNavItem[] = [
  { id: "", label: "Overview" }, { id: "analytics", label: "Platform analytics" }, { id: "applications", label: "Brand applications" }, { id: "claims", label: "Brand claims" }, { id: "verification", label: "Verification" }, { id: "brands", label: "Brand Data Hub" }, { id: "catalogue", label: "Product Catalogue" },
  { id: "scraping", label: "Scraping Jobs" }, { id: "library", label: "Content Library" }, { id: "queue", label: "AI Processing Queue" }, { id: "similarity", label: "Similarity Lab" },
  { id: "recognition", label: "Recognition Lab" }, { id: "health", label: "System Health" }, { id: "users", label: "Users" }, { id: "organisations", label: "Organisations" },
  { id: "products", label: "Moderation" }, { id: "audit", label: "Audit log" }, { id: "messages", label: "Messages" }, { id: "clients", label: "API clients" },
];
