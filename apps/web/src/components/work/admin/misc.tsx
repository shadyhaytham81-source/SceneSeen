"use client";
import { useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { actionLabel, fmtDateTime, humanize, relTime } from "@/lib/work/format";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { Badge, ConfirmDialog, CopyButton, Gate, Modal, NoItems, PageHead, Pager, Panel, SearchBox, type ConfirmSpec } from "../kit";

export function Audit() {
  const [q, setQ] = useState(""); const [offset, setOffset] = useState(0);
  const dq = useDebounced(q);
  const d = useData(() => api.admin.audit({ action: dq.trim() || undefined, limit: 60, offset }), [dq, offset]);
  return (
    <>
      <PageHead title="Audit log" sub="Who did what, newest first. Entries cannot be edited." />
      <div className="mb-4"><SearchBox value={q} onChange={(v) => { setQ(v); setOffset(0); }} label="Filter by action, for example placement.approve" placeholder="Filter, for example placement.approve" /></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No entries match" /> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Audit log</caption><thead><tr><th scope="col">Action</th><th scope="col">Who</th><th scope="col">About</th><th scope="col" className="num">When</th><th scope="col">Detail</th></tr></thead>
            <tbody>{r.items.map((a) => (
              <tr key={a.id}><td className="font-medium" title={a.action}>{actionLabel(a.action)}</td><td className="[overflow-wrap:anywhere] text-muted">{a.actor ?? "System"}</td><td>{humanize(a.entity)}{a.entity_id && <span className="tc block text-muted">{a.entity_id.slice(0, 8)}</span>}</td><td className="num whitespace-nowrap text-muted"><time dateTime={a.at} title={fmtDateTime(a.at)}>{relTime(a.at)}</time></td>
                <td className="max-w-xs">{Object.keys(a.detail).length ? <details><summary className="min-h-8 cursor-pointer text-muted">Show</summary><pre className="tc mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{JSON.stringify(a.detail, null, 1)}</pre></details> : "–"}</td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} limit={60} onChange={setOffset} />
        </>
      )}</Gate>
    </>
  );
}

export function Messages() {
  const [handled, setHandled] = useState(false); const [offset, setOffset] = useState(0);
  const d = useData(() => api.admin.messages({ handled, limit: PAGE, offset }), [handled, offset]);
  const { busy, run } = useRun();
  return (
    <>
      <PageHead title="Messages" sub="From the contact form on the public site." />
      <div className="mb-4 w-48"><Field label="Show"><Select value={handled ? "done" : "open"} onChange={(e) => { setHandled(e.target.value === "done"); setOffset(0); }}><option value="open">Open</option><option value="done">Handled</option></Select></Field></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title={handled ? "No handled messages" : "No open messages"} /> : undefined}>{(r) => (
        <><ul className="grid gap-3">{r.items.map((m) => (
          <li key={m.id} className="rounded-[22px] border border-hair bg-text/[.035] p-4 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><p><strong>{m.name}</strong> <a className="underline" href={`mailto:${m.email}`}>{m.email}</a> <Badge>{humanize(m.topic)}</Badge></p><span className="text-muted">{fmtDateTime(m.created_at)}</span></div>
            <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{m.message}</p>
            {!m.handled && <Button size="sm" variant="secondary" className="mt-3" disabled={busy} onClick={async () => { if ((await run(() => api.admin.handleMessage(m.id), "Marked as handled.")) !== undefined) d.reload(); }}>Mark as handled</Button>}</li>))}</ul><Pager total={r.total} offset={offset} onChange={setOffset} /></>
      )}</Gate>
    </>
  );
}

export function Clients() {
  const d = useData(() => api.admin.clients(), []);
  const orgs = useData(() => api.admin.organizations({ status: "approved", limit: 100 }), []);
  const { busy, run } = useRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""); const [org, setOrg] = useState("");
  const [key, setKey] = useState<{ name: string; key: string; note: string } | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const orgName = (id: string) => orgs.data?.items.find((o) => o.id === id)?.name ?? "Unknown organisation";
  const orgId = org || orgs.data?.items[0]?.id || "";
  return (
    <>
      <PageHead title="API clients" sub="Keys for partners who read SceneSeen data from their own systems." actions={<Button onClick={() => setOpen(true)}>New client</Button>} />
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No API clients" /> : undefined}>{(r) => (
        <ul className="grid gap-2">{r.items.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-hair bg-text/[.035] p-3 text-sm"><span><span className="font-medium">{c.name}</span> <Badge tone={c.active ? "good" : "bad"}>{c.active ? "Active" : "Revoked"}</Badge><span className="block text-muted">{orgName(c.org_id)} · created {fmtDateTime(c.created_at)}</span></span>
            {c.active && <Button size="sm" variant="secondary" onClick={() => setConfirm({ title: `Revoke ${c.name}?`, body: "Its key stops working at once. This cannot be undone.", confirm: "Revoke key", danger: true, onConfirm: async () => { if ((await run(() => api.admin.revokeClient(c.id), "Client revoked.")) !== undefined) d.reload(); } })}>Revoke</Button>}</li>))}</ul>
      )}</Gate>
      <Modal open={open} onClose={() => setOpen(false)} title="New API client">
        <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => api.admin.createClient({ org_id: orgId, name: name.trim() }), "Client created."); if (r) { setKey(r); setOpen(false); setName(""); d.reload(); } }}>
          <Field label="Name"><Input required value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Organisation"><Select value={orgId} onChange={(e) => setOrg(e.target.value)}>{(orgs.data?.items ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" busy={busy} disabled={!name.trim() || !orgId}>Create</Button></div>
        </form>
      </Modal>
      <Modal open={!!key} onClose={() => setKey(null)} title="Copy the key now">
        {key && <div className="grid gap-3"><p className="text-sm">This is the only time the key for <strong>{key.name}</strong> is shown. Store it somewhere safe.</p>
          <Panel><p className="tc break-all text-sm">{key.key}</p></Panel><p className="text-sm text-muted">{key.note}</p>
          <div className="flex justify-end gap-2"><CopyButton text={key.key} label="Copy key" /><Button onClick={() => setKey(null)}>I have saved it</Button></div></div>}
      </Modal>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}
