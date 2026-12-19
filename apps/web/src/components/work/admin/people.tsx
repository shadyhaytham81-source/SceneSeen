"use client";
import { useState } from "react";
import type { Me, OrgRef } from "@sceneseen/api-client";
import { Button, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useMe, useRun } from "@/lib/work/context";
import { fmtDate, fmtDateTime, humanize, relTime } from "@/lib/work/format";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { Badge, ConfirmDialog, Gate, NoItems, PageHead, Pager, SearchBox, type ConfirmSpec } from "../kit";
import { MemberTable } from "../members";

export function Users() {
  const me = useMe();
  const [q, setQ] = useState(""); const [role, setRole] = useState(""); const [offset, setOffset] = useState(0);
  const dq = useDebounced(q);
  const d = useData(() => api.admin.users({ q: dq, role: role || undefined, limit: PAGE, offset }), [dq, role, offset]);
  const { busy, run } = useRun();
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  return (
    <>
      <PageHead title="Users" />
      <div className="mb-4 flex flex-wrap items-end gap-3"><SearchBox value={q} onChange={(v) => { setQ(v); setOffset(0); }} label="Search by name or email" />
        <div className="w-44"><Field label="Role"><Select value={role} onChange={(e) => { setRole(e.target.value); setOffset(0); }}><option value="">Any</option><option value="viewer">Viewer</option><option value="verifier">Verifier</option><option value="admin">Admin</option></Select></Field></div></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No user found" /> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Users</caption>
            <thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Organisations</th><th scope="col">Last sign-in</th><th scope="col">Account</th></tr></thead>
            <tbody>{r.items.map((u) => (
              <tr key={u.id}><td><span className="block font-medium">{u.name || "No name"}</span><span className="text-muted [overflow-wrap:anywhere]">{u.email}</span></td>
                <td><Select aria-label={`Role of ${u.email}`} value={u.role} disabled={busy || u.id === me.id} title={u.id === me.id ? "You cannot change your own role" : undefined} onChange={(e) => { const role = e.target.value as Me["role"]; setConfirm({ title: `Make ${u.email} a ${role}?`, body: role === "admin" ? "Administrators can see and change everything." : undefined, confirm: "Change role", danger: role === "admin", onConfirm: async () => { if (await run(() => api.admin.updateUser(u.id, { role }), "Role changed.")) d.reload(); } }); }}><option value="viewer">Viewer</option><option value="verifier">Verifier</option><option value="admin">Admin</option></Select></td>
                <td>{u.organizations.length ? u.organizations.map((o) => `${o.name} (${o.role})`).join(", ") : <span className="text-muted">None</span>}</td>
                <td className="text-muted">{u.last_login_at ? <time dateTime={u.last_login_at} title={fmtDateTime(u.last_login_at)}>{relTime(u.last_login_at)}</time> : "–"}</td>
                <td><Button size="sm" variant="secondary" disabled={busy || u.id === me.id} onClick={() => u.active ? setConfirm({ title: `Deactivate ${u.email}?`, body: "They are signed out and cannot sign in until you activate them again.", confirm: "Deactivate", danger: true, onConfirm: async () => { if (await run(() => api.admin.updateUser(u.id, { active: false }), "Account deactivated.")) d.reload(); } }) : void run(() => api.admin.updateUser(u.id, { active: true }), "Account activated.").then((x) => x && d.reload())}>{u.active ? "Deactivate" : "Activate"}</Button></td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

export function Organisations() {
  const [status, setStatus] = useState(""); const [kind, setKind] = useState(""); const [offset, setOffset] = useState(0);
  const d = useData(() => api.admin.organizations({ status: status || undefined, kind: kind || undefined, limit: PAGE, offset }), [status, kind, offset]);
  const { busy, run } = useRun();
  const [open, setOpen] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const set = (id: string, name: string, s: OrgRef["status"]) => setConfirm({ title: `${s === "approved" ? "Approve" : "Suspend"} ${name}?`, body: s === "suspended" ? "Members lose access to the studio or brand dashboard until it is approved again." : "Members can start working at once.", confirm: s === "approved" ? "Approve" : "Suspend", danger: s === "suspended", onConfirm: async () => { if (await run(() => api.admin.setOrganization(id, s), s === "approved" ? "Organisation approved." : "Organisation suspended.")) d.reload(); } });
  return (
    <>
      <PageHead title="Organisations" sub="Productions and brands. New ones wait here for approval." />
      <div className="mb-4 flex flex-wrap gap-3"><div className="w-44"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="suspended">Suspended</option></Select></Field></div>
        <div className="w-44"><Field label="Kind"><Select value={kind} onChange={(e) => { setKind(e.target.value); setOffset(0); }}><option value="">Any</option><option value="production">Production</option><option value="brand">Brand</option></Select></Field></div></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No organisation found" /> : undefined}>{(r) => (
        <>
          <ul className="border-t border-hair">{r.items.map((o) => (
            <li key={o.id} className="border-b border-hair py-4">
              <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><p className="font-medium [overflow-wrap:anywhere]">{o.name}</p><p className="flex flex-wrap items-center gap-2 text-sm text-muted"><Badge>{humanize(o.kind)}</Badge><Badge tone={o.status === "approved" ? "good" : o.status === "pending" ? "warn" : "bad"}>{humanize(o.status)}</Badge>{o.contact_email} · {o.members.length} {o.members.length === 1 ? "member" : "members"}</p></div>
                <div className="flex flex-wrap gap-2">{o.status !== "approved" && <Button size="sm" disabled={busy} onClick={() => set(o.id, o.name, "approved")}>Approve</Button>}{o.status !== "suspended" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => set(o.id, o.name, "suspended")}>Suspend</Button>}<Button size="sm" variant="secondary" aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? null : o.id)}>Members</Button></div></div>
              {open === o.id && <div className="mt-3"><MemberTable orgId={o.id} /></div>}
            </li>))}</ul>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}
