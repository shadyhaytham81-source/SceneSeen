"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Field, Input, Select, Textarea, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { opsApi } from "@/lib/ops/api";
import type { Issue, OpsProduct, Reclassify } from "@/lib/ops/types";
import { useData } from "@/lib/use-data";
import { useRun, useToast } from "@/lib/work/context";
import { fmtInt, humanize, relTime } from "@/lib/work/format";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { Badge, ConfirmDialog, Gate, Modal, NoItems, PageHead, Pager, Panel, Pic, SearchBox, Thumb, type ConfirmSpec } from "../work/kit";

const ISSUES: { id: Issue; label: string; q: "no_image" | "unknown_type" | "no_price" | "broken_link" | "duplicate" }[] = [
  { id: "no_image", label: "No image", q: "no_image" }, { id: "unknown_type", label: "Unknown type", q: "unknown_type" }, { id: "no_price", label: "No price", q: "no_price" }, { id: "broken_link", label: "Broken link", q: "broken_link" }, { id: "duplicate", label: "Duplicates", q: "duplicate" },
];
const PUB: Record<string, [string, "good" | "warn" | "bad" | "idle"]> = { published: ["Published", "good"], pending_review: ["Waiting for review", "warn"], unpublished: ["Unpublished", "idle"], removed: ["Removed (emergency)", "bad"], rejected: ["Rejected", "bad"], archived: ["Archived", "idle"] };
const EMB = { ready: "Ready", waiting: "Waiting", failed: "Failed", none: "No image" } as const;
const price = (p: OpsProduct) => (p.price === null ? "–" : `${new Intl.NumberFormat("en").format(p.price)} ${p.currency}`);

export function Catalogue() {
  const sp = useSearchParams();
  const [f, setF] = useState({ q: "", brand: sp.get("brand") ?? "", umbrella: "", type: "", issue: "", embedding: "", publication: "", validation: "", archived: "exclude", visible: "", sort: "updated", order: "desc" });
  const [offset, setOffset] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const toast = useToast();
  const { busy, run } = useRun();
  const dq = useDebounced(f.q);
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setOffset(0); setSel(new Set()); };
  const query = useMemo(() => ({ q: dq || undefined, brand_id: f.brand || undefined, umbrella: f.umbrella || undefined, type: f.type || undefined, issue: f.issue || undefined, embedding: f.embedding || undefined, publication: f.publication || undefined, validation: f.validation || undefined, archived: f.archived, visible: f.visible === "" ? undefined : f.visible === "yes", sort: f.sort, order: f.order }), [dq, f]);
  const d = useData(() => opsApi.products({ ...query, limit: PAGE, offset }), [query, offset]);
  const quality = useData(() => opsApi.quality(f.brand || undefined), [f.brand]);
  const brands = useData(() => opsApi.brands({ limit: 100 }), []);
  const facets = useData(() => api.discover.facets(), []);
  const types = (facets.data?.umbrellas ?? []).filter((u) => !f.umbrella || u.id === f.umbrella).flatMap((u) => u.types);
  const rows = d.data?.items ?? [];
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const [bulkType, setBulkType] = useState("");
  const refresh = () => { d.reload(); quality.reload(); };
  const bulk = async (action: "hide" | "unhide" | "archive" | "unarchive" | "reembed" | "set_type" | "publish" | "unpublish") => {
    const r = await run(() => opsApi.bulk({ ids: [...sel], action, product_type: action === "set_type" ? bulkType : undefined }));
    if (r) { toast.ok(`${r.changed} of ${r.requested} changed${r.embed_jobs.length ? `; ${r.embed_jobs.length} embedding ${r.embed_jobs.length === 1 ? "job" : "jobs"} queued` : ""}${r.not_found ? `; ${r.not_found} not found` : ""}.`); setSel(new Set()); refresh(); }
  };
  const ask = (title: string, confirmText: string, body: string, action: Parameters<typeof bulk>[0]) => setConfirm({ title, body, confirm: confirmText, danger: action === "archive", onConfirm: async () => { await bulk(action); } });
  return (
    <>
      <PageHead title="Product Catalogue" sub="Every brand’s products in one place." actions={<>
        <Button variant="secondary" size="sm" onClick={() => void run(() => opsApi.exportProducts(query, "csv"))}><Download aria-hidden className="size-4" />CSV</Button>
        <Button variant="secondary" size="sm" onClick={() => void run(() => opsApi.exportProducts(query, "json"))}><Download aria-hidden className="size-4" />JSON</Button></>} />
      <section aria-label="Data quality" className="mb-6">
        <Gate {...quality} retry={quality.reload}>{(q) => (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show products with a problem">
            <span className="mr-2 self-center text-sm text-muted"><span className="tabular-nums text-text">{fmtInt(q.total)}</span> products · {fmtInt(q.archived)} archived · {fmtInt(q.hidden)} hidden · {fmtInt(q.not_embedded)} not in visual search</span>
            {ISSUES.map((i) => <button key={i.id} type="button" aria-pressed={f.issue === i.q} onClick={() => set("issue", f.issue === i.q ? "" : i.q)} className={cx("min-h-9 rounded-full border px-3 text-sm tabular-nums transition-colors duration-150", f.issue === i.q ? "border-gold bg-gold-deep text-gold" : "border-hair text-muted hover:text-text")}>{i.label} {fmtInt(q[i.id])}</button>)}
          </div>
        )}</Gate>
      </section>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <div className="sm:col-span-2"><SearchBox value={f.q} onChange={(v) => set("q", v)} label="Search title or SKU" /></div>
        <Field label="Brand"><Select value={f.brand} onChange={(e) => set("brand", e.target.value)}><option value="">All brands</option>{(brands.data?.items ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        <Field label="Group"><Select value={f.umbrella} onChange={(e) => { set("umbrella", e.target.value); setF((x) => ({ ...x, type: "" })); }}><option value="">All</option>{(facets.data?.umbrellas ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
        <Field label="Type"><Select value={f.type} onChange={(e) => set("type", e.target.value)}><option value="">All</option><option value="unknown">Unknown</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
        <Field label="Visual search"><Select value={f.embedding} onChange={(e) => set("embedding", e.target.value)}><option value="">Any</option>{Object.entries(EMB).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Publication"><Select value={f.publication} onChange={(e) => set("publication", e.target.value)}><option value="">Any</option>{Object.entries(PUB).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</Select></Field>
        <Field label="Checks"><Select value={f.validation} onChange={(e) => set("validation", e.target.value)}><option value="">Any</option><option value="valid">Complete</option><option value="attention">Needs attention</option><option value="invalid">Cannot publish</option></Select></Field>
        <Field label="Archived"><Select value={f.archived} onChange={(e) => set("archived", e.target.value)}><option value="exclude">Hide archived</option><option value="include">Include archived</option><option value="only">Only archived</option></Select></Field>
        <Field label="Shown to viewers"><Select value={f.visible} onChange={(e) => set("visible", e.target.value)}><option value="">Any</option><option value="yes">Visible</option><option value="no">Hidden</option></Select></Field>
        <Field label="Sort"><Select value={f.sort} onChange={(e) => set("sort", e.target.value)}><option value="updated">Last updated</option><option value="created">Added</option><option value="title">Title</option><option value="price">Price</option><option value="brand">Brand</option></Select></Field>
        <Field label="Order"><Select value={f.order} onChange={(e) => set("order", e.target.value)}><option value="desc">Descending</option><option value="asc">Ascending</option></Select></Field>
      </div>

      {sel.size > 0 && (
        <div role="region" aria-label="Bulk actions" className="sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-2 rounded-[18px] border border-gold/50 bg-surface px-4 py-3">
          <p className="mr-2 text-sm"><b className="tabular-nums">{sel.size}</b> selected</p>
          <Button size="sm" variant="secondary" busy={busy} onClick={() => void bulk("publish")}>Publish</Button><Button size="sm" variant="secondary" busy={busy} onClick={() => void bulk("unpublish")}>Unpublish</Button>
          <Button size="sm" variant="secondary" busy={busy} onClick={() => void bulk("hide")}>Hide</Button><Button size="sm" variant="secondary" busy={busy} onClick={() => void bulk("unhide")}>Show</Button>
          <Button size="sm" variant="secondary" busy={busy} onClick={() => ask("Archive these products?", "Archive", `${sel.size} products stop appearing to viewers and are no longer matched. You can restore them.`, "archive")}>Archive</Button>
          <Button size="sm" variant="secondary" busy={busy} onClick={() => void bulk("unarchive")}>Restore</Button>
          <Button size="sm" variant="secondary" busy={busy} onClick={() => void bulk("reembed")}>Re-embed images</Button>
          <span className="flex items-center gap-2"><label className="sr-only" htmlFor="bulk-type">Product type</label><select id="bulk-type" value={bulkType} onChange={(e) => setBulkType(e.target.value)} className="min-h-9 rounded-full border border-hair bg-raised/60 px-3 text-sm"><option value="">Set type…</option>{(facets.data?.umbrellas ?? []).flatMap((u) => u.types).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            <Button size="sm" variant="secondary" busy={busy} disabled={!bulkType} onClick={() => ask("Change the type of these products?", "Change type", `${sel.size} products get the type “${bulkType}”, their images are queued for re-embedding and approved identifications that used them are re-checked.`, "set_type")}>Apply</Button></span>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Clear</Button>
        </div>
      )}

      <Gate {...d} retry={d.reload} empty={d.data && rows.length === 0 ? <NoItems title="No products match">{Object.entries(query).some(([k, v]) => v && !["sort", "order", "archived"].includes(k)) ? "Clear a filter to see more." : "Add a brand source in the Brand Data Hub to bring products in."}</NoItems> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Products"><table className="w-table"><caption className="sr-only">Products across all brands</caption>
            <thead><tr><th scope="col" className="w-10"><input type="checkbox" className="size-4" aria-label="Select all on this page" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((x) => x.id)))} /></th><th scope="col">Product</th><th scope="col">Type</th><th scope="col" className="num">Price</th><th scope="col">Problems</th><th scope="col">Visual search</th><th scope="col">Publication</th><th scope="col">State</th></tr></thead>
            <tbody>{r.items.map((p) => (
              <tr key={p.id} className={cx(p.archived && "opacity-60")}><td><input type="checkbox" className="size-4" aria-label={`Select ${p.title}`} checked={sel.has(p.id)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} /></td>
                <td><button type="button" onClick={() => setOpen(p.id)} className="flex min-h-11 items-center gap-3 text-left font-medium"><Thumb src={p.images.find((i) => i.url)?.url} className="size-12 shrink-0 rounded-frame" /><span className="min-w-0"><span className="block [overflow-wrap:anywhere] hover:underline">{p.title}</span><span className="text-xs font-normal text-muted">{p.brand.name}{p.sku ? ` · ${p.sku}` : ""}</span></span></button></td>
                <td>{p.product_type ? humanize(p.product_type) : <span className="text-muted">Unknown</span>}</td><td className="num">{price(p)}</td>
                <td><span className="flex flex-wrap gap-1">{p.issues.length ? p.issues.map((i) => <Badge key={i} tone="warn">{ISSUES.find((x) => x.id === i)?.label ?? humanize(i)}</Badge>) : <span className="text-muted">None</span>}</span></td>
                <td><Badge tone={p.embedding_status === "ready" ? "good" : p.embedding_status === "failed" ? "bad" : "idle"}>{EMB[p.embedding_status]}</Badge></td>
                <td><Badge tone={PUB[p.publication_status]?.[1] ?? "idle"}>{PUB[p.publication_status]?.[0] ?? humanize(p.publication_status)}</Badge></td>
                <td><span className="flex flex-wrap gap-1">{p.archived && <Badge>Archived</Badge>}{!p.visible && <Badge>Hidden</Badge>}{!p.available && <Badge>Out of stock</Badge>}{!p.archived && p.visible && p.available && <span className="text-muted">Live</span>}</span></td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
      <Reclassify brandId={f.brand || undefined} onApplied={refresh} />
      <ProductEditor id={open} onClose={() => setOpen(null)} onChanged={refresh} types={(facets.data?.umbrellas ?? []).flatMap((u) => u.types)} />
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

function Reclassify({ brandId, onApplied }: { brandId?: string; onApplied: () => void }) {
  const { busy, run } = useRun();
  const [r, setR] = useState<Reclassify | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  useEffect(() => setR(null), [brandId]);
  return (
    <Panel className="mt-12" title="Re-classify product types" actions={<span className="text-xs text-muted">{brandId ? "This brand only" : "All brands"}</span>}>
      <p className="mb-4 max-w-prose text-sm text-muted">Runs today’s classifier over existing products. Preview first: nothing changes until you apply. Changed types are re-embedded and approved identifications that used them are re-checked.</p>
      <div className="flex flex-wrap gap-2"><Button variant="secondary" busy={busy} onClick={async () => { const x = await run(() => opsApi.reclassify({ brand_id: brandId, apply: false })); if (x) setR(x); }}>Preview changes</Button>
        {r && r.dry_run && r.changed > 0 && <Button busy={busy} onClick={() => setConfirm({ title: "Apply the new types?", body: `${fmtInt(r.type_changes)} types and ${fmtInt(r.colour_only_changes)} colour-only changes will be written. ${fmtInt(r.placements_reopened)} approved identifications will be re-checked.`, confirm: "Apply changes", onConfirm: async () => { const x = await run(() => opsApi.reclassify({ brand_id: brandId, apply: true }), "Re-classification applied."); if (x) { setR(x); onApplied(); } } })}>Apply to {fmtInt(r.changed)} products</Button>}</div>
      {r && (
        <div className="mt-6 grid gap-4" aria-live="polite">
          <p className="text-sm"><b>{r.applied ? "Applied." : "Preview."}</b> {fmtInt(r.scanned)} scanned, {fmtInt(r.changed)} would change ({fmtInt(r.type_changes)} types, {fmtInt(r.colour_only_changes)} colours only), {fmtInt(r.kept_unrecognised)} kept because the rules no longer recognise them.{r.embed_jobs.length ? ` ${r.embed_jobs.length} embedding jobs queued.` : ""}</p>
          {r.transitions.length > 0 && <div className="w-scroll" tabIndex={0} role="region" aria-label="Type changes"><table className="w-table"><caption className="sr-only">Type changes</caption><thead><tr><th scope="col">From</th><th scope="col">To</th><th scope="col" className="num">Products</th></tr></thead><tbody>{r.transitions.map((t, i) => <tr key={i}><td>{t.from ? humanize(t.from) : "Unknown"}</td><td>{t.to ? humanize(t.to) : "Unknown"}</td><td className="num">{fmtInt(t.count)}</td></tr>)}</tbody></table></div>}
          {r.sample.length > 0 && <details><summary className="min-h-9 cursor-pointer text-sm text-muted">Examples ({r.sample.length})</summary><ul className="mt-2 grid gap-1 text-sm">{r.sample.map((s) => <li key={s.product_id} className="[overflow-wrap:anywhere]">{s.title}<span className="text-muted"> · {s.from_type ?? "unknown"} → {s.to_type ?? "unknown"}</span></li>)}</ul></details>}
        </div>
      )}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </Panel>
  );
}

function ProductEditor({ id, onClose, onChanged, types }: { id: string | null; onClose: () => void; onChanged: () => void; types: { id: string; name: string }[] }) {
  const d = useData(() => (id ? opsApi.product(id) : Promise.resolve(null)), [id]);
  const { busy, run } = useRun();
  const [f, setF] = useState<{ title: string; category: string; description: string; url: string; price: string; currency: string; sku: string; colors: string; type: string; available: boolean; visible: boolean } | null>(null);
  useEffect(() => setF(null), [id]);
  const p = d.data;
  const v = f ?? (p ? { title: p.title, category: p.category, description: p.description, url: p.url, price: p.price === null ? "" : String(p.price), currency: p.currency, sku: p.sku ?? "", colors: p.colors.join(", "), type: p.product_type ?? "", available: p.available, visible: p.visible } : null);
  return (
    <Modal open={!!id} onClose={onClose} title={p?.title ?? "Product"} wide>
      {d.error && !p ? <p role="alert" className="text-sm text-stop">{d.error.message}</p> : !p || !v ? <p role="status" className="text-sm text-muted">Loading…</p> : (
        <div className="grid gap-6 md:grid-cols-[12rem_minmax(0,1fr)]">
          <div className="grid content-start gap-2"><p className="text-sm text-muted">{p.brand.name}</p>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-1">{p.images.length ? p.images.map((i) => <div key={i.id}><Pic src={i.url} alt="" className="aspect-square w-full rounded-frame" /><p className="mt-1 text-xs text-muted">{i.error ? `Error: ${i.error}` : humanize(i.status)}</p></div>) : <p className="text-sm text-muted">No images.</p>}</div></div>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const x = await run(() => opsApi.updateProduct(p.id, { title: v.title.trim(), category: v.category, description: v.description, url: v.url.trim(), price: v.price === "" ? null : Number(v.price), currency: v.currency.toUpperCase(), sku: v.sku.trim() || null, colors: v.colors.split(",").map((c) => c.trim()).filter(Boolean), available: v.available, visible: v.visible, ...(v.type && v.type !== p.product_type ? { product_type: v.type } : {}) }), "Saved."); if (x) { setF(null); onChanged(); d.reload(); } }}>
            <div className="sm:col-span-2"><Field label="Title"><Input required value={v.title} maxLength={300} onChange={(e) => setF({ ...v, title: e.target.value })} /></Field></div>
            <Field label="Category"><Input value={v.category} maxLength={120} onChange={(e) => setF({ ...v, category: e.target.value })} /></Field>
            <Field label="Type" hint={p.product_type ? undefined : "Not recognised. Choose one to override."}><Select value={v.type} onChange={(e) => setF({ ...v, type: e.target.value })}><option value="">{p.product_type ? humanize(p.product_type) : "Unknown"}</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
            <Field label="Price"><Input type="number" min={0} step="any" value={v.price} onChange={(e) => setF({ ...v, price: e.target.value })} /></Field>
            <Field label="Currency"><Input maxLength={3} value={v.currency} onChange={(e) => setF({ ...v, currency: e.target.value })} /></Field>
            <Field label="SKU"><Input value={v.sku} maxLength={120} onChange={(e) => setF({ ...v, sku: e.target.value })} /></Field>
            <Field label="Colours" hint="Separate with commas."><Input value={v.colors} onChange={(e) => setF({ ...v, colors: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Shop link"><Input type="url" required value={v.url} onChange={(e) => setF({ ...v, url: e.target.value })} /></Field></div>
            <div className="sm:col-span-2"><Field label="Description"><Textarea rows={3} value={v.description} maxLength={4000} onChange={(e) => setF({ ...v, description: e.target.value })} /></Field></div>
            <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5" checked={v.available} onChange={(e) => setF({ ...v, available: e.target.checked })} />In stock</label>
            <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5" checked={v.visible} onChange={(e) => setF({ ...v, visible: e.target.checked })} />Shown to viewers</label>
            <p className="text-xs text-muted sm:col-span-2">{p.issues.length ? `Problems: ${p.issues.map(humanize).join(", ")}. ` : ""}Updated {relTime(p.updated_at)}{p.sync_issue ? ` · sync issue: ${p.sync_issue}` : ""}. <Link className="underline underline-offset-4" href={`/control/brands/${p.brand.id}`}>Open brand</Link></p>
            <div className="flex flex-wrap gap-2 sm:col-span-2"><Button type="submit" busy={busy} disabled={!f}>Save</Button>
              {p.archived ? <Button variant="secondary" busy={busy} onClick={async () => { if (await run(() => opsApi.unarchive(p.id), "Restored.")) { onChanged(); d.reload(); } }}>Restore</Button> : <Button variant="secondary" busy={busy} onClick={async () => { if (await run(() => opsApi.archive(p.id), "Archived.")) { onChanged(); d.reload(); } }}>Archive</Button>}</div>
            <PublicationControls p={p} onDone={() => { onChanged(); d.reload(); }} />
          </form>
        </div>
      )}
    </Modal>
  );
}

const WHEN: Record<string, ("publish" | "unpublish" | "remove" | "restore" | "reject")[]> = { pending_review: ["publish", "reject"], published: ["unpublish", "remove"], unpublished: ["publish", "remove"], rejected: ["publish"], removed: ["restore"], archived: [] };
const ACT: Record<string, [string, string]> = { publish: ["Publish", "Viewers can find and shop this product once it is published."], unpublish: ["Unpublish", "It disappears from search, similar results and recommendations at once."], remove: ["Emergency removal", "Takes it off every viewer surface immediately. Only Restore, then Publish, brings it back."], restore: ["Restore", "Moves it back to unpublished. Publish it afterwards."], reject: ["Reject", "The brand sees the product as rejected."] };

/** Publication is its own decision, apart from the brand's approval. A product with a missing link, name or stored image cannot be published. */
function PublicationControls({ p, onDone }: { p: OpsProduct; onDone: () => void }) {
  const { busy, run } = useRun();
  const [note, setNote] = useState("");
  const acts = WHEN[p.publication_status] ?? [];
  return (
    <fieldset className="grid gap-3 rounded-[16px] border border-hair p-4 sm:col-span-2">
      <legend className="px-1 text-sm font-medium">Publication · {PUB[p.publication_status]?.[0] ?? humanize(p.publication_status)}</legend>
      {p.validation_issues.length > 0 && <p className="text-sm text-muted">Checks: {p.validation_issues.map(humanize).join(", ")}. {p.validation_status === "invalid" ? "A product with these problems cannot be published." : ""}</p>}
      {acts.length === 0 ? <p className="text-sm text-muted">Archived products are restored above.</p> : <>
        <Field label="Note (kept in the audit log)"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">{acts.map((a) => <Button key={a} type="button" variant={a === "remove" ? "danger" : "secondary"} busy={busy} title={ACT[a][1]} disabled={a === "publish" && p.validation_status === "invalid"} onClick={async () => { if (await run(() => opsApi.publication(p.id, { action: a, note }), `${ACT[a][0]} done.`)) { setNote(""); onDone(); } }}>{ACT[a][0]}</Button>)}</div></>}
    </fieldset>
  );
}
