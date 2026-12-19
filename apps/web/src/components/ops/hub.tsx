"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, Field, Input, Select, Textarea, btn } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import type { Adapter, OpsSource, SourceSettings } from "@/lib/ops/types";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { fmtInt, humanize, relTime } from "@/lib/work/format";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { BackLink, Badge, ConfirmDialog, Gate, NoItems, PageHead, Pager, Panel, Pic, SearchBox, Stat, type ConfirmSpec } from "../work/kit";
import { BulkImages, ImportFlow } from "./importflow";
import { life } from "@/lib/ops/life";
import { api } from "@/lib/api";
import type { OpsBrand } from "@/lib/ops/types";
import { RunItem, runActive } from "./runs";

/** Who owns the brand, whether it is a verified partner, and how its products are published. Three separate decisions. */
function Governance({ b, onChanged }: { b: OpsBrand; onChanged: () => void }) {
  const { busy, run } = useRun();
  const [pnote, setPnote] = useState(""); const [onote, setOnote] = useState(""); const [org, setOrg] = useState("");
  const orgs = useData(() => api.admin.organizations({ kind: "brand", status: "approved", limit: 100 }), []);
  return (
    <Panel bare title="Ownership, partner status and publication">
      <div className="grid gap-8">
        <section aria-labelledby="own-h" className="grid gap-2"><h3 id="own-h" className="text-sm font-medium">Owner</h3>
          <p className="text-sm text-muted">{b.imported ? "Imported by SceneSeen. No brand account owns it, so nobody outside SceneSeen can edit it." : "Owned by an approved brand account."}</p>
          {b.imported && <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => life.assignOwner(b.id, { org_id: org, note: onote.trim() }), "Owner assigned.")) { setOnote(""); setOrg(""); onChanged(); } }}>
            <Field label="Verified owner"><Select required value={org} onChange={(e) => setOrg(e.target.value)}><option value="">Choose an approved brand account</option>{(orgs.data?.items ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
            <Field label="What proof did you check? (required)"><Input required minLength={3} maxLength={2000} value={onote} onChange={(e) => setOnote(e.target.value)} /></Field>
            <div><Button type="submit" variant="secondary" busy={busy} disabled={!org || onote.trim().length < 3}>Assign owner</Button></div></form>}
        </section>
        <section aria-labelledby="par-h" className="grid gap-2 border-t border-hair pt-6"><h3 id="par-h" className="text-sm font-medium">Partner status</h3>
          <p className="text-sm text-muted">{b.partner_verified ? "A verified SceneSeen partner. The public site may say so." : "Not a partner. The public site never calls this brand a partner. Approval, ownership and claims do not change this."}</p>
          <form className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end" onSubmit={async (e) => { e.preventDefault(); if (await run(() => life.setPartner(b.id, { verified: !b.partner_verified, note: pnote.trim() }), b.partner_verified ? "Partner status removed." : "Marked as a partner.")) { setPnote(""); onChanged(); } }}>
            <Field label="Why? Contract, email, date (required)"><Input required minLength={3} maxLength={2000} value={pnote} onChange={(e) => setPnote(e.target.value)} /></Field>
            <Button type="submit" variant="secondary" busy={busy} disabled={pnote.trim().length < 3}>{b.partner_verified ? "Remove partner status" : "Mark as verified partner"}</Button></form>
        </section>
        <section aria-labelledby="pol-h" className="grid gap-2 border-t border-hair pt-6"><h3 id="pol-h" className="text-sm font-medium">Publication policy</h3>
          <Field label="New products of this brand" hint="Applies from the next import or edit. A product still needs a valid link and a real stored image."><Select value={b.publication_policy} disabled={busy} onChange={(e) => void run(() => opsApi.updateBrand(b.id, { publication_policy: e.target.value as "manual" | "auto" }), "Policy saved.").then((x) => x && onChanged())}><option value="manual">Manual: an administrator reviews each product</option><option value="auto">Automatic: publish once the checks pass</option></Select></Field>
        </section>
      </div>
    </Panel>
  );
}

export function BrandHub() {
  const [q, setQ] = useState(""); const [offset, setOffset] = useState(0); const [adding, setAdding] = useState(false);
  const dq = useDebounced(q);
  const d = useData(() => opsApi.brands({ q: dq || undefined, limit: PAGE, offset }), [dq, offset]);
  return (
    <>
      <PageHead title="Brand Data Hub" sub="Brands, where their product data comes from, and every import run." actions={<Button variant={adding ? "secondary" : "primary"} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Close" : "Add brand"}</Button>} />
      {adding && <AddBrand onDone={() => { setAdding(false); d.reload(); }} />}
      <div className="mb-4"><SearchBox value={q} onChange={(v) => { setQ(v); setOffset(0); }} label="Search brands" /></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title={dq ? "No brand matches" : "No brands yet"} action={!dq ? <Button onClick={() => setAdding(true)}>Add brand</Button> : undefined}>{dq ? "Try another name." : "Add a brand, then connect a data source."}</NoItems> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Brands"><table className="w-table"><caption className="sr-only">Brands</caption>
            <thead><tr><th scope="col">Brand</th><th scope="col" className="num">Products</th><th scope="col" className="num">Sources</th><th scope="col">Last sync</th><th scope="col">Visibility</th></tr></thead>
            <tbody>{r.items.map((b) => (
              <tr key={b.id}><td><Link href={`/control/brands/${b.id}`} className="flex items-center gap-3 font-medium"><Pic src={b.logo_url} alt="" className="size-10 shrink-0 rounded-frame" /><span className="hover:underline [overflow-wrap:anywhere]">{b.name}</span></Link></td>
                <td className="num">{fmtInt(b.products)}</td><td className="num">{b.sources}</td><td className="tabular-nums">{b.last_sync_at ? relTime(b.last_sync_at) : <span className="text-muted">Never</span>}</td><td><span className="flex flex-wrap gap-1">{b.visible ? <Badge tone="good">Visible</Badge> : <Badge>Hidden</Badge>}{!b.partner_verified && <Badge tone="warn">{b.imported ? "Imported, not a partner" : "Not a partner yet"}</Badge>}</span></td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
    </>
  );
}

function AddBrand({ onDone }: { onDone: () => void }) {
  const { busy, run } = useRun();
  const [f, setF] = useState({ name: "", website: "", description: "", tier: "" });
  return (
    <Panel className="mb-8" title="New brand">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => opsApi.createBrand({ name: f.name.trim(), website: f.website.trim() || null, description: f.description, price_tier: (f.tier || null) as "budget" | "mid" | "premium" | null }), "Brand added.")) onDone(); }}>
        <Field label="Name"><Input required maxLength={160} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Website (optional)"><Input type="url" placeholder="https://" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
        <Field label="Price tier (optional)"><Select value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}><option value="">Not set</option><option value="budget">Budget</option><option value="mid">Mid</option><option value="premium">Premium</option></Select></Field>
        <div className="sm:col-span-2"><Field label="Description (optional)"><Textarea rows={2} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <div><Button type="submit" busy={busy}>Add brand</Button></div>
      </form>
    </Panel>
  );
}

export function BrandPage({ brandId }: { brandId: string }) {
  const d = useData(() => opsApi.brand(brandId), [brandId], { poll: (b) => (b.sources_list.some((s) => s.last_run && runActive(s.last_run)) ? 3000 : null) });
  const runs = useData(() => opsApi.runs({ brand_id: brandId, limit: 10 }), [brandId], { poll: (r) => (r.items.some(runActive) ? 2000 : null) });
  const adapters = useData(() => opsApi.adapters(), []);
  const { busy, run } = useRun();
  const [f, setF] = useState<{ name: string; description: string; website: string; tier: string; visible: boolean } | null>(null);
  const refresh = () => { d.reload(); runs.reload(); };
  const running = !!runs.data?.items.some(runActive);
  const was = useRef(false);
  // when a run finishes, the brand's product and image counts changed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (was.current && !running) d.reload(); was.current = running; }, [running]);
  return (
    <Gate {...d} retry={d.reload}>{(b) => {
      const v = f ?? { name: b.name, description: b.description, website: b.website ?? "", tier: b.price_tier ?? "", visible: b.visible };
      const kindLabel = (k: string) => adapters.data?.items.find((a) => a.kind === k)?.label ?? humanize(k);
      return (
        <>
          <PageHead back={<BackLink href="/control/brands">Brand Data Hub</BackLink>} title={b.name} sub={<>{b.visible ? "Visible to viewers" : "Hidden from viewers"}{!b.partner_verified && (b.imported ? " · Imported, not a partner" : " · Not a partner yet")}{b.website && <> · <a className="underline underline-offset-4" href={b.website} target="_blank" rel="noopener noreferrer">{b.website}</a></>}</>} actions={<><Link href={`/control/catalogue?brand=${b.id}`} className={btn("secondary")}>Open products</Link><Link href={`/business/${b.id}`} className={btn("secondary")}>Open Business view</Link></>} />
          <div className="mb-10 grid grid-cols-2 gap-6 sm:grid-cols-4"><Stat label="Products" value={fmtInt(b.products)} /><Stat label="Images" value={fmtInt(b.images.total)} /><Stat label="Ready for visual search" value={fmtInt(b.images.embedded)} /><Stat label="Image errors" value={fmtInt(b.images.failed)} /></div>
          <div className="grid gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
            <Panel bare title="Details">
              <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => opsApi.updateBrand(b.id, { name: v.name.trim(), description: v.description, website: v.website.trim() || null, price_tier: (v.tier || null) as "budget" | "mid" | "premium" | null, visible: v.visible }), "Saved.")) { setF(null); d.reload(); } }}>
                <Field label="Name"><Input required value={v.name} maxLength={160} onChange={(e) => setF({ ...v, name: e.target.value })} /></Field>
                <Field label="Website"><Input type="url" value={v.website} onChange={(e) => setF({ ...v, website: e.target.value })} /></Field>
                <Field label="Price tier"><Select value={v.tier} onChange={(e) => setF({ ...v, tier: e.target.value })}><option value="">Not set</option><option value="budget">Budget</option><option value="mid">Mid</option><option value="premium">Premium</option></Select></Field>
                <Field label="Description"><Textarea rows={3} value={v.description} maxLength={4000} onChange={(e) => setF({ ...v, description: e.target.value })} /></Field>
                <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5" checked={v.visible} onChange={(e) => setF({ ...v, visible: e.target.checked })} />Visible to viewers</label>
                <div><Button type="submit" busy={busy} disabled={!f}>Save details</Button></div>
              </form>
            </Panel>
            <div className="grid content-start gap-12">
              <Governance b={b} onChanged={d.reload} />
              <Panel bare title={`Data sources (${b.sources_list.length})`}>
                {b.sources_list.length === 0 ? <p className="mb-4 text-sm text-muted">No source yet. Add one to bring this brand’s products in.</p> : <ul>{b.sources_list.map((s) => <SourceItem key={s.id} s={s} label={kindLabel(s.kind)} onChanged={refresh} />)}</ul>}
                <AddSource brandId={b.id} adapters={adapters.data?.items ?? []} defaults={adapters.data?.defaults} minDelay={adapters.data?.min_delay_seconds} onDone={refresh} />
              </Panel>
              <Panel bare title="Import a spreadsheet or photos for this brand"><details><summary className="min-h-11 cursor-pointer text-sm text-muted">Open the import tools</summary><div className="mt-4 grid gap-8"><ImportFlow base={`/ops/brands/${b.id}`} onDone={refresh} /><BulkImages base={`/ops/brands/${b.id}`} onDone={refresh} /></div></details></Panel>
              <Panel bare title="Recent runs">
                <Gate {...runs} retry={runs.reload} empty={runs.data && runs.data.items.length === 0 ? <p className="text-sm text-muted">No run yet. Sync a source to start one.</p> : undefined}>{(r) => <ul className="border-t border-hair">{r.items.map((x) => <RunItem key={x.id} run={x} label={kindLabel(b.sources_list.find((s) => s.id === x.source_id)?.kind ?? "")} onChanged={refresh} />)}</ul>}</Gate>
              </Panel>
            </div>
          </div>
        </>
      );
    }}</Gate>
  );
}

const needsUrl = (k: string) => ["shopify", "woocommerce", "feed"].includes(k);
const fileKind = (k: string) => k === "csv" || k === "json";

function SourceItem({ s, label, onChanged }: { s: OpsSource; label: string; onChanged: () => void }) {
  const { busy, run } = useRun();
  const file = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const active = !!s.last_run && runActive(s.last_run);
  return (
    <li className="grid gap-2 border-b border-hair py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="min-w-0"><span className="font-medium">{label}</span>{s.url && <span className="block truncate text-xs text-muted" title={s.url}>{s.url}</span>}</p>
        <span className="flex items-center gap-2">{!s.enabled && <Badge>Disabled</Badge>}{s.last_status && <Badge tone={s.last_status === "done" ? "good" : s.last_status === "failed" ? "bad" : "info"}>{humanize(s.last_status)}</Badge>}</span></div>
      <p className="text-xs text-muted">{s.settings.interval_hours ? `Syncs every ${s.settings.interval_hours} h · ` : ""}{s.last_sync_at ? `Last sync ${relTime(s.last_sync_at)}` : "Never synced"}{s.last_run ? ` · ${fmtInt(s.last_run.created)} new, ${fmtInt(s.last_run.updated)} updated, ${fmtInt(s.last_run.failed)} failed` : ""}</p>
      <div className="flex flex-wrap gap-2">
        {s.kind !== "manual" && !fileKind(s.kind) && <Button size="sm" busy={busy} disabled={active || !s.enabled} onClick={() => void run(() => opsApi.sync(s.id), "Sync queued.").then((x) => x && onChanged())}>{active ? "Running…" : "Sync now"}</Button>}
        {fileKind(s.kind) && <>
          <input ref={file} type="file" className="sr-only" tabIndex={-1} accept={s.kind === "csv" ? ".csv,text/csv" : ".json,.jsonl,application/json"} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f && await run(() => opsApi.uploadSource(s.id, f), "Import queued.")) onChanged(); }} />
          <Button size="sm" busy={busy} disabled={active} onClick={() => file.current?.click()}>{s.kind === "csv" ? "Upload CSV" : "Upload JSON"}</Button></>}
        <Button size="sm" variant="secondary" busy={busy} onClick={() => void run(() => opsApi.updateSource(s.id, { enabled: !s.enabled }), s.enabled ? "Source disabled." : "Source enabled.").then((x) => x && onChanged())}>{s.enabled ? "Disable" : "Enable"}</Button>
        <Button size="sm" variant="ghost" className="border border-stop text-stop hover:bg-stop/10" disabled={active} onClick={() => setConfirm({ title: "Delete this source?", body: "Products already imported stay; they only lose the link to this source.", confirm: "Delete source", danger: true, onConfirm: async () => { if (await run(() => opsApi.deleteSource(s.id), "Source deleted.") !== undefined) onChanged(); } })}>Delete</Button>
      </div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </li>
  );
}

function AddSource({ brandId, adapters, defaults, minDelay, onDone }: { brandId: string; adapters: Adapter[]; defaults?: SourceSettings; minDelay?: number; onDone: () => void }) {
  const { busy, run } = useRun();
  const [kind, setKind] = useState("shopify");
  const [url, setUrl] = useState("");
  const [s, setS] = useState({ delay: "", products: "", images: "", download: true, format: "template", currency: "", every: "" });
  const a = adapters.find((x) => x.kind === kind);
  const fileOnly = a?.input === "file";
  return (
    <form className="mt-6 grid gap-3 rounded-[18px] border border-hair p-4 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      const settings: SourceSettings = { ...(s.delay ? { delay_seconds: Number(s.delay) } : {}), ...(s.products ? { max_products: Number(s.products) } : {}), ...(s.images ? { max_images: Number(s.images) } : {}), download_images: s.download, ...(kind === "csv" ? { format: s.format as SourceSettings["format"] } : {}), ...(s.currency ? { currency: s.currency.toUpperCase() } : {}), ...(s.every ? { interval_hours: Number(s.every) } : {}) };
      if (await run(() => opsApi.createSource(brandId, { kind, url: url.trim() || null, settings }), "Source added.")) { setUrl(""); onDone(); }
    }}>
      <p className="font-medium sm:col-span-2">Add a source</p>
      <Field label="Kind" hint={fileOnly ? "Add the source, then upload the file from its row." : a?.note}><Select value={kind} onChange={(e) => setKind(e.target.value)}>{adapters.map((x) => <option key={x.kind} value={x.kind}>{x.label}</option>)}</Select></Field>
      {!fileOnly && kind !== "manual" && <Field label={needsUrl(kind) ? "Address" : "Address (optional)"} hint={a?.example ? `For example ${a.example}` : undefined}><Input type="url" required={needsUrl(kind)} placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>}
      {kind === "csv" && <Field label="CSV layout"><Select value={s.format} onChange={(e) => setS({ ...s, format: e.target.value })}><option value="template">SceneSeen template</option><option value="shopify">Shopify export</option><option value="woocommerce">WooCommerce export</option></Select></Field>}
      {kind !== "manual" && <>
        <Field label="Seconds between requests" hint={minDelay ? `At least ${minDelay}. Default ${defaults?.delay_seconds ?? "–"}.` : undefined}><Input type="number" min={minDelay ?? 1} step="0.5" value={s.delay} onChange={(e) => setS({ ...s, delay: e.target.value })} /></Field>
        <Field label="Most products (optional)"><Input type="number" min={1} max={20000} value={s.products} onChange={(e) => setS({ ...s, products: e.target.value })} /></Field>
        <Field label="Images per product (optional)"><Input type="number" min={1} max={10} value={s.images} onChange={(e) => setS({ ...s, images: e.target.value })} /></Field>
        {!fileOnly && <Field label="Sync again every (hours, optional)" hint="Only for a shop you are allowed to read. Leave empty for manual sync."><Input type="number" min={1} max={720} value={s.every} onChange={(e) => setS({ ...s, every: e.target.value })} /></Field>}
        <Field label="Currency (optional)"><Input maxLength={3} placeholder="EGP" value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })} /></Field>
        <label className="flex min-h-11 items-center gap-3 text-sm sm:col-span-2"><input type="checkbox" className="size-5" checked={s.download} onChange={(e) => setS({ ...s, download: e.target.checked })} />Download product images</label>
      </>}
      <div className="sm:col-span-2"><Button type="submit" variant="secondary" busy={busy}>Add source</Button></div>
    </form>
  );
}
