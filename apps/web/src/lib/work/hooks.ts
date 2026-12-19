"use client";
import { useEffect, useMemo, useState } from "react";
import type { OrgKind, OrgRef } from "@sceneseen/api-client";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useMe } from "./context";
import { workOrgs } from "./permissions";

/** Organisations where the person may create things. Administrators can pick any approved one. */
export function useOrgChoices(kind: OrgKind) {
  const me = useMe();
  const mine = useMemo(() => workOrgs(me, kind), [me, kind]);
  const all = useData(() => (me.role === "admin" ? api.admin.organizations({ kind, status: "approved", limit: 100 }) : Promise.resolve(null)), [me.role, kind]);
  const orgs: Pick<OrgRef, "id" | "name">[] = me.role === "admin" && all.data ? all.data.items.map((o) => ({ id: o.id, name: o.name })) : mine;
  return { orgs, loading: me.role === "admin" && all.loading };
}
export function useDebounced<T>(v: T, ms = 300): T {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}
export const PAGE = 20;
