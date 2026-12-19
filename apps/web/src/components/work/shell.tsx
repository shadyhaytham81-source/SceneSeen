"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Menu, X, LayoutGrid, Clapperboard, ListChecks, Wrench, Upload, ListVideo, ScanLine, ScanEye, MonitorPlay, FlaskConical, Users, Package, ChartColumn, BadgeCheck, Building2, FileText, Activity, type LucideIcon } from "lucide-react";
import { ApiError } from "@sceneseen/api-client";
import { BrandMark, Wordmark } from "@/components/brand/logo";
import { ErrorNote, cx } from "@/components/ui";
import { api, homeFor } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { LoadMark } from "./kit";
import { MeProvider, ToastProvider } from "@/lib/work/context";
import { adminNavFor, canOpen, ownedOrgs, type Section } from "@/lib/work/permissions";
import { PendingBrand } from "./brand/pending";
import { CONTROL_NAV, STUDIO_OPS_NAV, isOperator } from "@/lib/ops/nav";

import { Commands } from "./commands";
import { AccountMenu } from "@/components/site/account-menu";
import { spacesFor } from "@/lib/work/spaces";
import "./work.css";

const icons: Record<string, LucideIcon> = {
  studio: Upload, shows: Clapperboard, jobs: ListChecks, library: Wrench, upload: Upload, queue: ListVideo, scenes: ScanLine, review: ScanEye, publishing: MonitorPlay,
  recognition: FlaskConical, members: Users, products: Package, analytics: ChartColumn, placements: BadgeCheck,
  verification: BadgeCheck, profile: Building2, import: Upload, report: FileText, intelligence: Activity,
};
const group: Record<string, string> = {
  "/control": "Performance", "/control/applications": "Partners", "/control/brands": "Catalogue",
  "/control/library": "Operations", "/control/users": "Administration",
};
interface NavItem { href: string; label: string }
type Area = Section;
const URL_OF: Record<Section, string> = { studio: "studio", brand: "business", admin: "control" };
const sectionOf = (p: string): Area | null => (p.startsWith("/studio") ? "studio" : p.startsWith("/business") ? "brand" : p.startsWith("/control") ? "admin" : null);
const TITLE: Record<Area, string> = { studio: "Production", brand: "Brand", admin: "Control" };

const itemCls = (on: boolean, dense = false) => cx("relative flex min-h-11 items-center rounded-[14px] pl-6 pr-3 text-sm transition-colors duration-150", dense ? "xl:min-h-8" : "xl:min-h-10", on ? "font-medium text-gold before:absolute before:left-2.5 before:top-1/2 before:h-4 before:w-1.5 before:-translate-y-1/2 before:rounded-[3px] before:bg-gold" : "text-muted hover:text-text");

/** preview: local review only (lib/preview.ts decides on the server); adds the link back to the workspace switcher. */
export function WorkShell({ children, preview = false }: { children: ReactNode; preview?: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const { data: me, error, reload } = useData(() => api.me.get(), []);
  const section = sectionOf(path);
  const brands = useData(() => (section === "brand" ? api.brand.list() : Promise.resolve(null)), [section]);
  const [open, setOpen] = useState(false);
  const closeMenu = useCallback(() => setOpen(false), []);
  const unauth = error instanceof ApiError && error.status === 401;
  useEffect(() => { if (unauth) router.replace(`/sign-in?next=${encodeURIComponent(path)}`); }, [unauth, path, router]);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  if (unauth) return <p className="p-8" role="status">Taking you to sign in…</p>;
  if (error && !me) return <div className="mx-auto max-w-xl p-6"><ErrorNote error={error} retry={reload} /></div>;
  if (!me) return <LoadMark className="min-h-dvh" />;

  const brandId = /^\/business\/([^/]+)/.exec(path)?.[1];
  const brandObj = brandId && brandId !== "members" ? brands.data?.items.find((b) => b.id === brandId) : undefined;
  const brandName = brandObj?.name;
  const prodOrgs = me.organizations.filter((o) => o.status === "approved" && o.kind === "production");
  const space = section === "brand" ? `Brand${brandName ? ` · ${brandName}` : ""}` : section === "studio" ? `Production${prodOrgs.length === 1 ? ` · ${prodOrgs[0].name}` : ""}` : section === "admin" ? "Control" : "Workspace";
  const control = (me.role === "admin" ? CONTROL_NAV : adminNavFor(me)).map((n) => ({ href: `/control${n.id ? "/" + n.id : ""}`, label: n.label }));
  if (me.role === "admin") control.splice(1,0,{ href: "/control/intelligence", label: "Intelligence" });
  const nav: NavItem[] = [];
  if (section === "studio") {
    if (isOperator(me) && me.role !== "admin") nav.push(...STUDIO_OPS_NAV.map((n) => ({ href: `/studio${n.id ? "/" + n.id : ""}`, label: n.label })));
    else nav.push({ href: "/studio", label: "Upload" }, { href: "/studio/shows", label: "Shows" }, { href: "/studio/jobs", label: "Jobs" });
    if (ownedOrgs(me).some((o) => o.kind === "production") || me.role === "admin") nav.push({ href: "/studio/members", label: "Members" });
    if (me.role === "admin") nav.push({ href: "/studio/library", label: "Operator tools" });
  } else if (section === "brand") {
    nav.push({ href: "/business", label: "All brands" });
    if (brandId && brandId !== "members") nav.push(...[["products", "Catalogue"], ["", "Screen credits"], ["report", "Engagement"], ["profile", "Brand settings"]].map(([s, label]) => ({ href: `/business/${brandId}${s ? "/" + s : ""}`, label })));
    if (ownedOrgs(me).some((o) => o.kind === "brand") || me.role === "admin") nav.push({ href: "/business/members", label: "Members" });
  } else if (section === "admin") {
    nav.push(...control);
  }
  const dense = nav.length > 8;
  /** An administrator inside a brand or production they are not a member of: say so on every page. */
  const adminView = spacesFor(me).find((x) => (section === "brand" && x.id === "brand") || (section === "studio" && x.id === "production"))?.asAdmin ?? false;
  const canUse = (s: Section) => canOpen(me, s) || (s === "studio" && isOperator(me));
  const switchTo = (["studio", "brand", "admin"] as Area[]).filter(canUse);
  const allowed = section ? canUse(section) : false;
  /** A brand whose application is not approved sees only its own status, nothing else. */
  const pendingBrand = section === "brand" && !allowed ? me.organizations.find((o) => o.kind === "brand") : undefined;
  if (pendingBrand) nav.length = 0;
  const alias = (p: string) => p.replace(/\/analytics$/, "/report").replace(/\/import$/, "/products").replace(/\/placements$/, "");
  const ap = alias(path);
  const active = (h: string) => (h === "/studio" || h === "/business" || h === "/control" || /^\/business\/[^/]+$/.test(h) ? ap === h || (h === "/studio" && /^\/studio\/(upload|library)/.test(path)) : ap === h || ap.startsWith(h + "/") || (h === "/studio/shows" && path.startsWith("/studio/episodes/")));
  const list = allowed && section === "brand" ? brands.data?.items ?? [] : [];
  const commands = [
    ...(allowed && section ? nav.map(n => ({ ...n, group: TITLE[section] })) : []),
    ...switchTo.filter(s => s !== section).map(s => ({ href: "/" + URL_OF[s], label: TITLE[s], group: "Workspaces" })),
    ...(section !== "admin" && me.role === "admin" ? control.slice(1).map(n => ({ ...n, group: TITLE.admin })) : []),
    ...((section !== "studio" || me.role === "admin") && isOperator(me) ? STUDIO_OPS_NAV.slice(1).map(n => ({ href: "/studio/" + n.id, label: n.label, group: TITLE.studio })) : []),
    ...list.map(b => ({ href: "/business/" + b.id, label: b.name, group: "Brands" })),
    ...(brandObj && allowed ? [{ href: "/business/" + brandObj.id + "/products/new", label: "New product", group: brandObj.name }] : []),
  ];

  const rail = (
    <nav aria-label={section ? TITLE[section] : "Workspace"} className={cx("grid gap-6", dense && "xl:gap-4")}>
      <ul className="grid gap-0.5">
        {nav.map(n => {
          const Icon = icons[n.href === `/business/${brandId}` ? "placements" : n.href.split("/").pop() || ""] ?? LayoutGrid;
          return <li key={n.href}>
            {group[n.href] && <p className="rail-group">{group[n.href]}</p>}
            <Link href={n.href} aria-current={active(n.href) ? "page" : undefined} className={cx("rail-item", itemCls(active(n.href), dense))}>
              {section !== "admin" && <Icon aria-hidden size={16} />} {n.label}
            </Link>
          </li>;
        })}
      </ul>
      {section === "brand" && list.length > 1 && (
        <label className="grid gap-1.5 text-[13px] text-muted">Switch brand
          <select value={brandId && list.some((b) => b.id === brandId) ? brandId : ""} onChange={(e) => e.target.value && router.push(`/business/${e.target.value}`)} className="min-h-11 rounded-[14px] border border-hair bg-raised/60 px-3 text-sm text-text xl:min-h-10">
            <option value="">Choose a brand</option>{list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      )}
      <div className="border-t border-hair pt-3">
        <AccountMenu me={me} placement="up" showName />
        {preview && <a href="/preview" className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-[14px] px-3 text-[13px] text-muted transition-colors duration-150 hover:bg-text/[.05] hover:text-text xl:min-h-10">Preview another role ↗</a>}
      </div>
    </nav>
  );
  const lockup = <Link href="/" className="inline-flex items-center gap-2.5 rounded-md text-[15px]"><BrandMark className="h-[1.05em] w-auto" /><Wordmark className="text-[.82em]" /></Link>;
  return (
    <MeProvider me={me}>
      <ToastProvider>
        <a href="#work-main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-gold focus:px-4 focus:py-2 focus:text-gold-ink">Skip to content</a>
        <div className={cx("work-frame min-h-dvh xl:grid xl:grid-cols-[15.5rem_minmax(0,1fr)]", section === "brand" ? "work-premiere" : "work-cut")}>
          {commands.length > 0 && <Commands key={path} commands={commands} onOpen={closeMenu} />}
          <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-hair bg-canvas/95 py-2 pl-4 pr-16 xl:hidden">
            <div className="flex min-w-0 items-center gap-3">{lockup}<span className="truncate text-[13px] text-muted">{space}</span></div>
            <button type="button" className="grid size-11 shrink-0 place-items-center rounded-full transition-colors duration-150 hover:bg-text/[.07]" aria-expanded={open} aria-controls="work-rail" aria-label="Menu" onClick={() => setOpen((o) => !o)}>{open ? <X aria-hidden /> : <Menu aria-hidden />}</button>
          </header>
          {open && <button type="button" aria-label="Close menu" tabIndex={-1} className="fixed inset-0 z-40 bg-canvas/70 xl:hidden" onClick={() => setOpen(false)} />}
          <aside id="work-rail" className={cx(
            "z-50 bg-canvas px-3 pb-5 xl:sticky xl:top-0 xl:block xl:h-dvh xl:overflow-y-auto xl:border-r xl:border-hair xl:px-4",
            open ? "fixed inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[26px] border-t border-hair pt-5 sheet-in md:inset-y-0 md:left-0 md:right-auto md:max-h-none md:w-80 md:rounded-none md:rounded-r-[26px] md:border-r" : "hidden")}>
            <div className="mb-4 hidden px-3 pt-6 xl:block">{lockup}</div>
            <p className="rail-space mb-4 truncate px-3 text-[15px] font-medium" title={space}>{space}</p>
            {rail}
          </aside>
          <main id="work-main" tabIndex={-1} className="min-w-0 px-4 py-8 outline-none sm:px-8 xl:px-12 xl:py-10">
            {!section ? <p>Pick a workspace.</p> : allowed ? <>{adminView && <p role="note" className="mb-6 flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-[14px] border border-gold/40 bg-gold-deep/60 px-4 py-2.5 text-[13px]"><span className="shrink-0 font-semibold uppercase tracking-[.16em] text-gold">Admin view</span><span className="text-text/80">You are not a member here. Changes are recorded as admin actions.{brandObj && !brandObj.partner_verified ? " This brand is not a verified partner, so nothing here is an official partner statement." : ""}</span></p>}{brandObj && !brandObj.partner_verified && me.role === "admin" && !adminView && <p role="note" className="mb-6 rounded-[14px] border border-gold/50 bg-gold-deep px-4 py-3 text-sm"><strong>Not a verified partner.</strong> An administrator is viewing this brand. Nothing here is an official partner statement.</p>}{children}</> : (
              pendingBrand ? <PendingBrand org={pendingBrand} /> : <div className="grid max-w-xl justify-items-start gap-3"><h1 className="title text-2xl">This workspace is not available to you</h1>
                <p className="text-muted">{section === "admin" ? "Only administrators and verifiers can open this." : "Your account is not a member of an approved organisation of this kind yet. An administrator approves new organisations."}</p>
                <Link href={homeFor(me)} className="inline-flex min-h-11 items-center rounded-full bg-gold px-5 font-semibold text-gold-ink">Go to your workspace</Link></div>
            )}
          </main>
        </div>
      </ToastProvider>
    </MeProvider>
  );
}
