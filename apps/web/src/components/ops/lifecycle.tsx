"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { Button, Field, Select, Textarea } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import { life, type Claim, type Decision } from "@/lib/ops/life";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { fmtDate, humanize } from "@/lib/work/format";
import { PAGE } from "@/lib/work/hooks";
import { Badge, Gate, Modal, NoItems, PageHead, Pager } from "../work/kit";

const STATUS_TONE: Record<string, "good" | "warn" | "bad" | "idle"> = { approved: "good", pending: "warn", info_requested: "warn", rejected: "bad", suspended: "bad" };
const ACTIONS: Record<string, { a: Decision; label: string; note: boolean; danger?: boolean }[]> = {
  pending: [{ a: "approve", label: "Approve", note: false }, { a: "request_info", label: "Ask for information", note: true }, { a: "reject", label: "Reject", note: true, danger: true }],
  info_requested: [{ a: "approve", label: "Approve", note: false }, { a: "reject", label: "Reject", note: true, danger: true }],
  rejected: [{ a: "approve", label: "Approve after all", note: false }],
  approved: [{ a: "suspend", label: "Suspend", note: true, danger: true }],
  suspended: [{ a: "reinstate", label: "Reinstate", note: false }],
};
const EXPLAIN: Record<Decision, string> = { approve: "The brand gets its workspace and a brand page is created from its application. It is not marked as a SceneSeen partner.", reject: "The applicant sees your note and has no access.", request_info: "The applicant sees your note and can complete the application. It then returns to pending.", suspend: "Access stops at once. The applicant sees your note.", reinstate: "Access is restored." };

export function Applications() {
  const [status, setStatus] = useState("pending"); const [offset, setOffset] = useState(0);
  const [act, setAct] = useState<{ id: string; name: string; kind: string; a: (typeof ACTIONS)[string][number] } | null>(null);
  const d = useData(() => api.admin.organizations({ kind: "brand", status: status || undefined, limit: PAGE, offset }), [status, offset]);
  return (
    <>
      <PageHead title="Brand applications" sub="A brand has no catalogue or analytics access until you approve it. Approval does not make it a partner: that is a separate step in Brand Data Hub." />
      <div className="mb-4 w-56"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option>{["pending", "info_requested", "approved", "rejected", "suspended"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="Nothing here">{status === "pending" ? "No application is waiting for a decision." : "No application has this status."}</NoItems> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Applications"><table className="w-table"><caption className="sr-only">Brand applications</caption>
            <thead><tr><th scope="col">Brand</th><th scope="col">Status</th><th scope="col">Contact</th><th scope="col">Team</th><th scope="col">Applied</th><th scope="col"><span className="sr-only">Decide</span></th></tr></thead>
            <tbody>{r.items.map((o) => (
              <tr key={o.id}><th scope="row" className="font-normal [overflow-wrap:anywhere]"><span className="font-medium">{o.name}</span><AppDetails app={(o as { application?: Record<string, unknown> }).application} /></th>
                <td><Badge tone={STATUS_TONE[o.status] ?? "idle"}>{humanize(o.status)}</Badge></td><td className="[overflow-wrap:anywhere]">{o.contact_email ?? "–"}</td>
                <td className="text-xs">{o.members.length ? o.members.map((m) => m.email).join(", ") : "–"}</td><td className="tabular-nums">{fmtDate(o.created_at)}</td>
                <td><span className="flex flex-wrap gap-2">{(ACTIONS[o.status] ?? []).map((x) => <Button key={x.a} size="sm" variant={x.danger ? "ghost" : x.a === "approve" ? "primary" : "secondary"} className={x.danger ? "border border-stop text-stop hover:bg-stop/10" : ""} onClick={() => setAct({ id: o.id, name: o.name, kind: o.kind, a: x })}>{x.label}<span className="sr-only"> {o.name}</span></Button>)}</span></td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
      <DecisionDialog act={act} onClose={() => setAct(null)} onDone={d.reload} />
    </>
  );
}

function DecisionDialog({ act, onClose, onDone }: { act: { id: string; name: string; kind: string; a: (typeof ACTIONS)[string][number] } | null; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useRun();
  const [note, setNote] = useState(""); const [adopt, setAdopt] = useState("");
  const brands = useData(() => (act?.a.a === "approve" ? opsApi.brands({ limit: 100 }) : Promise.resolve(null)), [act?.a.a]);
  const imported = (brands.data?.items ?? []).filter((b) => b.imported);
  const need = !!act?.a.note && note.trim().length < 3;
  return (
    <Modal open={!!act} onClose={() => { setNote(""); setAdopt(""); onClose(); }} title={act ? `${act.a.label}: ${act.name}` : ""}>
      {act && (
        <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (need) return; const r = await run(() => life.decide(act.id, { action: act.a.a, note: note.trim(), adopt_brand_id: adopt || undefined }), "Decision recorded."); if (r) { setNote(""); setAdopt(""); onClose(); onDone(); } }}>
          <p className="text-sm text-muted">{EXPLAIN[act.a.a]}</p>
          {act.a.a === "approve" && act.kind === "brand" && imported.length > 0 && <Field label="Is this the owner of an imported brand?" hint="Only choose one after you checked their ownership evidence. Otherwise a new brand is created."><Select value={adopt} onChange={(e) => setAdopt(e.target.value)}><option value="">No, create a new brand</option>{imported.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.products} products)</option>)}</Select></Field>}
          <Field label={act.a.note ? "Note for the applicant (required)" : "Note (optional, kept in the audit log)"}><Textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} required={act.a.note} /></Field>
          <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" variant={act.a.danger ? "danger" : "primary"} busy={busy} disabled={need}>{act.a.label}</Button></div>
        </form>
      )}
    </Modal>
  );
}

export function Claims() {
  const [status, setStatus] = useState("pending"); const [offset, setOffset] = useState(0);
  const [act, setAct] = useState<{ c: Claim; approve: boolean } | null>(null);
  const [note, setNote] = useState("");
  const { busy, run } = useRun();
  const d = useData(() => life.claims({ status: status || undefined, limit: PAGE, offset }), [status, offset]);
  return (
    <>
      <PageHead title="Brand claims" sub="An approved brand asks to own an imported brand’s catalogue. Check their evidence before you approve. A claim never makes a brand a partner." />
      <div className="mb-4 w-56"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option>{["pending", "approved", "rejected"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No claims">{status === "pending" ? "Nothing is waiting for a decision." : "No claim has this status."}</NoItems> : undefined}>{(r) => (
        <>
          <ul className="border-t border-hair">{r.items.map((c) => (
            <li key={c.id} className="grid gap-2 border-b border-hair py-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><p><span className="font-medium">{c.org}</span> <span className="text-muted">claims</span> <span className="font-medium">{c.brand}</span></p><Badge tone={STATUS_TONE[c.status] ?? "idle"}>{humanize(c.status)}</Badge></div>
              <p className="whitespace-pre-wrap rounded-card bg-text/5 px-3 py-2 [overflow-wrap:anywhere]"><span className="mb-1 block text-xs text-muted">Evidence given</span>{c.evidence}</p>
              {c.note && <p className="text-muted">Decision note: {c.note}</p>}
              {c.status === "pending" && <div className="flex gap-2"><Button size="sm" onClick={() => setAct({ c, approve: true })}>Approve<span className="sr-only"> claim by {c.org}</span></Button><Button size="sm" variant="ghost" className="border border-stop text-stop hover:bg-stop/10" onClick={() => setAct({ c, approve: false })}>Reject<span className="sr-only"> claim by {c.org}</span></Button></div>}
            </li>))}</ul>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
      <Modal open={!!act} onClose={() => { setAct(null); setNote(""); }} title={act ? `${act.approve ? "Approve" : "Reject"} the claim on ${act.c.brand}` : ""}>
        {act && <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => life.decideClaim(act.c.id, { approve: act.approve, note: note.trim() }), "Claim decided."); if (r) { setAct(null); setNote(""); d.reload(); } }}>
          <p className="text-sm text-muted">{act.approve ? `${act.c.org} becomes the owner of ${act.c.brand} and its catalogue.` : `${act.c.org} stays without access to ${act.c.brand}.`}</p>
          <Field label="What you checked (required, kept in the audit log)"><Textarea rows={3} required minLength={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setAct(null)}>Cancel</Button><Button type="submit" busy={busy} variant={act.approve ? "primary" : "danger"} disabled={note.trim().length < 3}>{act.approve ? "Approve claim" : "Reject claim"}</Button></div></form>}
      </Modal>
    </>
  );
}

/** What the applicant told us, so a decision can be made on it (website, categories, contact, ownership evidence, integration wanted). */
function AppDetails({ app }: { app?: Record<string, unknown> }) {
  const rows = Object.entries(app ?? {}).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0));
  if (!rows.length) return <span className="mt-1 block text-xs text-muted">No application details</span>;
  const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <details className="mt-1 text-xs"><summary className="min-h-8 cursor-pointer text-muted">Application details</summary>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">{rows.map(([k, v]) => <><dt key={`k${k}`} className="text-muted">{k.replace(/_/g, " ")}</dt><dd key={`v${k}`} className="[overflow-wrap:anywhere]">{show(v)}</dd></>)}</dl>
    </details>
  );
}
