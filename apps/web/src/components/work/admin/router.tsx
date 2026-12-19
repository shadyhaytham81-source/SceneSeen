"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useMe } from "@/lib/work/context";
import { Intelligence } from "./intelligence";
import { AdminOverview } from "./overview";
import { Audit, Clients, Messages } from "./misc";
import { Episodes, Jobs, Products } from "./content";
import { Organisations, Users } from "./people";
import { Verification } from "./verification";
import { controlOps } from "@/components/ops/router";

export function AdminRouter({ path }: { path: string[] }) {
  const me = useMe();
  const router = useRouter();
  const [a] = path;
  const verifierOnly = me.role === "verifier";
  useEffect(() => { if (verifierOnly && a !== "verification") router.replace("/control/verification"); }, [verifierOnly, a, router]);
  if (verifierOnly && a !== "verification") return <p role="status">Opening the verification queue…</p>;
  if (a === "intelligence" && me.role === "admin") return <Intelligence />;
  const ops = me.role === "admin" ? controlOps(path) : null;
  if (ops) return ops;
  switch (a) {
    case undefined: return <AdminOverview />;
    case "verification": return <Verification />;
    case "users": return <Users />;
    case "organisations": return <Organisations />;
    case "products": return <Products />;
    case "episodes": return <Episodes />;
    case "jobs": return <Jobs />;
    case "audit": return <Audit />;
    case "messages": return <Messages />;
    case "clients": return <Clients />;
    default: return <p>That page does not exist.</p>;
  }
}
