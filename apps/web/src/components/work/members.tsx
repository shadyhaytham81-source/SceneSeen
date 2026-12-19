"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import type { OrgKind, OrgRef } from "@sceneseen/api-client";
import { Button, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { life } from "@/lib/ops/life";
import { useMe, useRun } from "@/lib/work/context";
import { useOrgChoices } from "@/lib/work/hooks";
import { isOwner } from "@/lib/work/permissions";
import { ConfirmDialog, CopyButton, Gate, NoItems, PageHead, Panel, type ConfirmSpec } from "./kit";

const ROLES: OrgRef["role"][] = ["owner", "member", "stylist"];
const ROLE_HELP: Record<OrgRef["role"], string> = { owner: "Manages members, publishes and edits.", member: "Edits, uploads and publishes.", stylist: "Reviews and identifies objects, cannot publish." };

/** For owners of a production or brand organisation. */
export function MembersPage({ kind }: { kind: OrgKind }) {
  const me = useMe();
  const { orgs, loading } = useOrgChoices(kind);
  const owned = orgs.filter((o) => isOwner(me, o.id));
  const [sel, setSel] = useState("");
  const orgId = sel || owned[0]?.id || "";
  return (
    <>
      <PageHead title="Members" sub={`People who work in your ${kind} organisation.`} />
      {loading ? <p>Loading…</p> : owned.length === 0 ? <NoItems title="Only owners manage members">Ask an owner of your organisation to add or remove people.</NoItems> : (
        <div className="grid gap-4">
          {owned.length > 1 && <div className="max-w-sm"><Field label="Organisation"><Select value={orgId} onChange={(e) => setSel(e.target.value)}>{owned.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field></div>}
          <MemberTable orgId={orgId} kind={kind} />
        </div>
      )}
    </>
  );
}

type Flags = { can_catalogue?: boolean; can_analytics?: boolean };
export function MemberTable({ orgId, kind }: { orgId: string; kind?: OrgKind }) {
  const me = useMe();
  const d = useData(() => api.admin.members(orgId), [orgId]);
  const { busy, run } = useRun();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRef["role"]>("member");
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [link, setLink] = useState<{ email: string; url: string; valid_days: number } | null>(null);
  return (
    <Panel title={d.data?.name ?? "Members"}>
      <Gate {...d} retry={d.reload}>{(o) => (
        <div className="grid gap-4">
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><thead><tr><th scope="col">Person</th><th scope="col">Role</th>{kind === "brand" && <th scope="col">Can use</th>}<th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{o.members.map((m) => (
              <tr key={m.user_id}><td><span className="block font-medium">{m.name || m.email}</span><span className="text-muted [overflow-wrap:anywhere]">{m.email}</span></td>
                <td><Select aria-label={`Role of ${m.email}`} value={m.role} disabled={busy} onChange={(e) => void run(() => api.admin.setMember(orgId, m.email, e.target.value as OrgRef["role"]), "Role changed.").then((r) => r && d.reload())}>{ROLES.map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</Select></td>
                {kind === "brand" && <td>{m.role === "owner" ? <span className="text-sm text-muted">Everything</span> : <span className="grid gap-1">
                  <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="size-4" disabled={busy} checked={(m as Flags).can_catalogue ?? true} onChange={(e) => void run(() => life.setMember(orgId, { email: m.email, role: m.role, can_catalogue: e.target.checked, can_analytics: (m as Flags).can_analytics ?? true }), "Permission saved.").then((r) => r && d.reload())} />Catalogue</label>
                  <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="size-4" disabled={busy} checked={(m as Flags).can_analytics ?? true} onChange={(e) => void run(() => life.setMember(orgId, { email: m.email, role: m.role, can_catalogue: (m as Flags).can_catalogue ?? true, can_analytics: e.target.checked }), "Permission saved.").then((r) => r && d.reload())} />Analytics</label></span>}</td>}
                <td><Button size="sm" variant="secondary" aria-label={`Remove ${m.email}`} onClick={() => setConfirm({ title: `Remove ${m.name || m.email}?`, body: m.user_id === me.id ? "You will lose access to this organisation." : "They lose access at once.", confirm: "Remove", danger: true, onConfirm: async () => { if (await run(() => api.admin.removeMember(orgId, m.user_id), "Member removed.")) d.reload(); } })}><Trash2 aria-hidden className="size-4" />Remove</Button></td></tr>
            ))}</tbody></table></div>
          <form className="grid gap-3 border-t border-hair pt-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => api.admin.setMember(orgId, email.trim(), role), "Saved."); if (r) { setEmail(""); setLink(r.invitation); d.reload(); } }}>
            <Field label="Invite by email" hint="You get a one-time link to send them. They join when they open it with an account for this address."><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Role" hint={ROLE_HELP[role]}><Select value={role} onChange={(e) => setRole(e.target.value as OrgRef["role"])}>{ROLES.map((r) => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</Select></Field>
            <Button type="submit" busy={busy}>Create invitation</Button>
          </form>
          {link && <div role="status" className="grid gap-2 rounded-card border border-gold bg-gold/15 p-3 text-sm"><p>Send this link to <strong>{link.email}</strong> yourself. It works once, for {link.valid_days} days, and is shown only now.</p><p className="tc [overflow-wrap:anywhere]">{link.url}</p><div><CopyButton text={link.url} label="Copy link" /></div></div>}
        </div>
      )}</Gate>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </Panel>
  );
}
