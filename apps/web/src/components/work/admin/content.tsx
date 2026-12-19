"use client";
import { useState } from "react";
import { Button, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { humanize, jobActive } from "@/lib/work/format";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { Badge, Gate, NoItems, PageHead, Pager, Pic, SearchBox } from "../kit";
import { JobCard } from "../studio/overview";
import { statusTone } from "../studio/show";

export function Products() {
  const [q, setQ] = useState(""); const [mod, setMod] = useState("pending"); const [offset, setOffset] = useState(0);
  const dq = useDebounced(q);
  const d = useData(() => api.admin.products({ q: dq, moderation: mod || undefined, limit: PAGE, offset }), [dq, mod, offset]);
  const { busy, run } = useRun();
  const set = async (id: string, m: "approved" | "rejected" | "pending") => { if (await run(() => api.admin.moderate(id, m), `Product ${m}.`)) d.reload(); };
  return (
    <>
      <PageHead title="Product moderation" sub="Products from brands are checked before viewers see them." />
      <div className="mb-4 flex flex-wrap items-end gap-3"><SearchBox value={q} onChange={(v) => { setQ(v); setOffset(0); }} label="Search products" />
        <div className="w-44"><Field label="State"><Select value={mod} onChange={(e) => { setMod(e.target.value); setOffset(0); }}><option value="">Any</option><option value="pending">Waiting</option><option value="approved">Approved</option><option value="rejected">Rejected</option></Select></Field></div></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No products here" /> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Products</caption><thead><tr><th scope="col">Product</th><th scope="col">State</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{r.items.map((p) => (
              <tr key={p.id}><td><span className="flex items-center gap-3"><Pic src={p.image_url} alt="" className="size-12 shrink-0 rounded-frame" /><span className="min-w-0"><span className="block font-medium [overflow-wrap:anywhere]">{p.title}</span><span className="text-muted">{p.brand.name}</span>{p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="block text-xs underline [overflow-wrap:anywhere]">Open shop page</a>}</span></span></td>
                <td><span className="flex flex-wrap gap-1"><Badge tone={p.moderation === "approved" ? "good" : p.moderation === "rejected" ? "bad" : "warn"}>{humanize(p.moderation)}</Badge>{!p.visible && <Badge>Hidden by brand</Badge>}</span></td>
                <td><span className="flex flex-wrap gap-2">{p.moderation !== "approved" && <Button size="sm" disabled={busy} onClick={() => void set(p.id, "approved")}>Approve</Button>}{p.moderation !== "rejected" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void set(p.id, "rejected")}>Reject</Button>}</span></td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
    </>
  );
}

export function Episodes() {
  const [status, setStatus] = useState(""); const [offset, setOffset] = useState(0);
  const d = useData(() => api.admin.episodes({ status: status || undefined, limit: PAGE, offset }), [status, offset]);
  const { busy, run } = useRun();
  return (
    <>
      <PageHead title="Episodes" sub="Everything productions have made. Feature a show to put it on the home page." />
      <div className="mb-4 w-48"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option>{["draft", "processing", "review", "published", "unpublished"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No episodes" /> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Episodes</caption><thead><tr><th scope="col">Episode</th><th scope="col">Production</th><th scope="col">Status</th><th scope="col">Featured show</th></tr></thead>
            <tbody>{r.items.map((e) => (
              <tr key={e.id}><td><a className="font-medium underline-offset-2 hover:underline" href={`/studio/episodes/${e.id}`}>{e.show.title}</a><span className="block text-muted">S{e.season} E{e.number} {e.title}</span></td><td>{e.production}</td><td><Badge tone={statusTone(e.status)}>{humanize(e.status)}</Badge></td>
                <td><label className="flex min-h-10 items-center gap-2"><input type="checkbox" className="size-4" checked={e.show.featured} disabled={busy} onChange={async (ev) => { if (await run(() => api.admin.feature(e.show.id, ev.target.checked), ev.target.checked ? "Show featured." : "Show no longer featured.")) d.reload(); }} />Featured</label></td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
    </>
  );
}

export function Jobs() {
  const [status, setStatus] = useState(""); const [offset, setOffset] = useState(0);
  const d = useData(() => api.admin.jobs({ status: status || undefined, limit: PAGE, offset }), [status, offset], { poll: (r) => (r.items.some(jobActive) ? 3000 : null) });
  return (
    <>
      <PageHead title="Jobs" sub="Analysis and catalogue work across the platform." />
      <div className="mb-4 w-48"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option>{["queued", "running", "done", "failed", "cancelled"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No jobs" /> : undefined}>{(r) => (
        <><ul className="border-t border-hair">{r.items.map((j) => <li key={j.id} className="border-b border-hair py-1"><JobCard job={j} canAct onChanged={d.reload} /></li>)}</ul><Pager total={r.total} offset={offset} onChange={setOffset} /></>
      )}</Gate>
    </>
  );
}
