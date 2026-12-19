"use client";
import { useState } from "react";
import type { OrgRef } from "@sceneseen/api-client";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { life, type Application, type Integration } from "@/lib/ops/life";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { Badge, Gate } from "../kit";

const HEAD: Record<string, { title: string; body: string; tone: "warn" | "bad" | "idle" }> = {
  pending: { title: "Your brand is waiting for approval", body: "A SceneSeen administrator is checking your application. Until it is approved you cannot manage a catalogue or see analytics. You will be able to sign in here as soon as it is.", tone: "warn" },
  info_requested: { title: "We need a little more information", body: "An administrator asked for details. Read the note, complete the application below and send it again.", tone: "warn" },
  rejected: { title: "Your application was not approved", body: "You can read the reason below. If something was missing, contact us and we will look again.", tone: "bad" },
  suspended: { title: "Your brand workspace is suspended", body: "Access is paused. Read the note below and contact us to restore it.", tone: "bad" },
};
const INTEGRATIONS: [Integration, string][] = [["csv_upload", "CSV upload"], ["xlsx_upload", "Excel upload"], ["shopify", "Shopify"], ["woocommerce", "WooCommerce"], ["feed", "Product feed"], ["api", "API"], ["none", "Not sure yet"]];

/** The only thing a brand without approval sees: where its application stands, what was asked, and a way to complete it. */
export function PendingBrand({ org }: { org: OrgRef }) {
  const d = useData(() => life.application(org.id), [org.id]);
  const st = String(org.status);
  const h = HEAD[st] ?? HEAD.pending;
  return (
    <div className="grid max-w-2xl gap-6">
      <header className="grid gap-2"><p className="flex items-center gap-2 text-sm text-muted">{org.name} <Badge tone={h.tone}>{st.replace("_", " ")}</Badge></p><h1 className="title text-2xl sm:text-3xl">{h.title}</h1><p className="text-muted">{h.body}</p></header>
      <Gate {...d} retry={d.reload}>{(a) => (
        <>
          {a.admin_note && <section aria-label="Note from SceneSeen" className="rounded-[18px] border border-gold/50 bg-gold-deep p-4"><p className="mb-1 text-[13px] font-medium text-gold">Note from SceneSeen</p><p className="whitespace-pre-wrap text-sm">{a.admin_note}</p></section>}
          {(st === "pending" || st === "info_requested") && <Preview />}
          {(st === "pending" || st === "info_requested") ? <ApplicationForm a={a} onSaved={d.reload} /> : <Summary a={a} />}
        </>
      )}</Gate>
    </div>
  );
}

function Summary({ a }: { a: Application }) {
  const x = a.application;
  return <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">{([["Website", x.website], ["Description", x.description], ["Categories", x.categories?.join(", ")], ["Contact", [x.contact_name, x.contact_phone].filter(Boolean).join(" · ")]] as [string, string | undefined][]).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="[overflow-wrap:anywhere]">{v || "–"}</dd></div>)}</dl>;
}

function ApplicationForm({ a, onSaved }: { a: Application; onSaved: () => void }) {
  const { busy, run } = useRun();
  const x = a.application;
  const [f, setF] = useState({ website: x.website ?? "", description: x.description ?? "", categories: (x.categories ?? []).join(", "), contact_name: x.contact_name ?? "", contact_phone: x.contact_phone ?? "", ownership_evidence: x.ownership_evidence ?? "", requested_integration: (x.requested_integration ?? "none") as Integration });
  return (
    <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => life.saveApplication(a.id, { website: f.website.trim() || undefined, description: f.description, categories: f.categories.split(",").map((c) => c.trim()).filter(Boolean), contact_name: f.contact_name, contact_phone: f.contact_phone, ownership_evidence: f.ownership_evidence, requested_integration: f.requested_integration }), "Application saved."); if (r) onSaved(); }}>
      <h2 className="text-[15px] font-medium">Your application</h2>
      <Field label="Website"><Input type="url" placeholder="https://" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
      <Field label="About your brand"><Textarea rows={3} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      <Field label="Product categories" hint="Separate with commas, for example shirts, shoes, bags."><Input value={f.categories} onChange={(e) => setF({ ...f, categories: e.target.value })} /></Field>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="Contact person"><Input value={f.contact_name} maxLength={120} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field><Field label="Phone"><Input type="tel" value={f.contact_phone} maxLength={40} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} /></Field></div>
      <Field label="How can we confirm you own this brand?" hint="For example a company register number, or an email from your brand domain."><Textarea rows={3} maxLength={4000} value={f.ownership_evidence} onChange={(e) => setF({ ...f, ownership_evidence: e.target.value })} /></Field>
      <Field label="How will you bring your products in?"><Select value={f.requested_integration} onChange={(e) => setF({ ...f, requested_integration: e.target.value as Integration })}>{INTEGRATIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      <div><Button type="submit" busy={busy}>{a.status === "info_requested" ? "Send the information" : "Save changes"}</Button></div>
    </form>
  );
}

/** What the space will look like once approved. A drawing of the layout, never numbers: this brand has no confirmed data yet. */
function Preview() {
  const rows = [62, 38, 24];
  return (
    <section aria-labelledby="preview-h" className="mb-6 grid gap-4 rounded-[22px] border border-hair p-5">
      <div className="grid gap-1"><p className="kicker text-gold">Preview</p><h2 id="preview-h" className="text-[15px] font-medium">What you will see once you are approved</h2>
        <p className="text-sm text-muted">Screen credits show every scene where a person confirmed one of your products, how long it was on screen, and the visits to your shop from those scenes.</p></div>
      <div aria-hidden className="grid gap-3 rounded-[16px] bg-raised/40 p-4 select-none">
        <div className="relative aspect-[16/7] overflow-hidden rounded-[12px] bg-[linear-gradient(120deg,#26211a,#121212_60%)]">
          <div className="absolute left-[38%] top-[22%] h-[62%] w-[24%] rounded-[8px] border-2 border-gold/80"><span className="absolute -top-6 left-0 rounded-[6px] bg-gold px-1.5 py-0.5 text-[11px] font-medium text-gold-ink">Your product</span></div>
        </div>
        <div className="relative h-2 rounded-full bg-hair"><span className="absolute left-[12%] h-2 w-[9%] rounded-full bg-gold" /><span className="absolute left-[47%] h-2 w-[14%] rounded-full bg-gold" /><span className="absolute left-[80%] h-2 w-[5%] rounded-full bg-gold" /></div>
        <ul className="grid gap-2">{rows.map((w, i) => <li key={i} className="flex items-center gap-3"><span className="h-8 w-12 rounded-[6px] bg-hair" /><span className="h-2.5 rounded-full bg-hair" style={{ width: `${w}%` }} /><span className="ms-auto h-2.5 w-10 rounded-full bg-gold/40" /></li>)}</ul>
      </div>
      <ul className="grid gap-3 text-sm sm:grid-cols-3">
        <li><p className="font-medium">Screen credits</p><p className="text-muted">Scenes, time on screen and the frame itself.</p></li>
        <li><p className="font-medium">Performance</p><p className="text-muted">Views, saves and shop visits. Counts only, no personal data.</p></li>
        <li><p className="font-medium">Catalogue</p><p className="text-muted">Import products by file or feed so they can be matched.</p></li>
      </ul>
    </section>
  );
}
