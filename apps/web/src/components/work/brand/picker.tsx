"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { useOrgChoices } from "@/lib/work/hooks";
import { Badge, Gate, Modal, NoItems, PageHead, Pic } from "../kit";

export function BrandPicker() {
  const d = useData(() => api.brand.list(), []);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const only = d.data?.items.length === 1 ? d.data.items[0] : null;
  useEffect(() => { if (only) router.replace(`/business/${only.id}`); }, [only, router]);   // one brand: no picker
  if (only) return null;
  return (
    <>
      <PageHead title="Your brands" sub="Pick a brand to see its catalogue, placements and report." actions={<Button onClick={() => setOpen(true)}><Plus aria-hidden className="size-4" />New brand</Button>} />
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No brand yet" action={<Button onClick={() => setOpen(true)}>Create a brand</Button>}>A brand holds your product catalogue. Productions can then identify your products in their episodes.</NoItems> : undefined}>{(r) => (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{r.items.map((b) => (
          <li key={b.id}><Link href={`/business/${b.id}`} className="flex items-center gap-3 rounded-[22px] border border-hair bg-text/[.035] p-4 hover:border-text/40">
            {b.logo_url ? <Pic src={b.logo_url} alt="" className="size-14 shrink-0 rounded-frame" /> : <span className="grid size-14 place-items-center rounded-xl bg-gold-deep text-xl text-gold">{b.name.slice(0,1)}</span>}<span className="min-w-0"><span className="title block text-lg [overflow-wrap:anywhere]">{b.name}</span>{!b.visible && <Badge>Hidden from viewers</Badge>}</span></Link></li>
        ))}</ul>
      )}</Gate>
      <Create open={open} onClose={() => setOpen(false)} onDone={d.reload} />
    </>
  );
}

function Create({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { orgs, loading } = useOrgChoices("brand");
  const { busy, run } = useRun();
  const [f, setF] = useState({ org_id: "", name: "", description: "", website: "", price_tier: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const org = f.org_id || orgs[0]?.id || "";
  return (
    <Modal open={open} onClose={onClose} title="New brand">
      {!loading && orgs.length === 0 ? <p>You are not a member of an approved brand organisation yet.</p> : (
        <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.brand.create({ org_id: org, name: f.name.trim(), description: f.description || undefined, website: f.website.trim() || null, price_tier: (f.price_tier || null) as "budget" | "mid" | "premium" | null }), "Brand created.")) { onDone(); onClose(); setF({ org_id: "", name: "", description: "", website: "", price_tier: "" }); } }}>
          {orgs.length > 1 && <Field label="Organisation"><Select value={org} onChange={set("org_id")}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>}
          <Field label="Brand name"><Input required value={f.name} maxLength={120} onChange={set("name")} /></Field>
          <Field label="Website"><Input type="url" placeholder="https://" value={f.website} onChange={set("website")} /></Field>
          <Field label="Price tier"><Select value={f.price_tier} onChange={set("price_tier")}><option value="">Not set</option><option value="budget">Budget</option><option value="mid">Mid</option><option value="premium">Premium</option></Select></Field>
          <Field label="Description"><Textarea rows={3} value={f.description} onChange={set("description")} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" busy={busy} disabled={!f.name.trim()}>Create brand</Button></div>
        </form>
      )}
    </Modal>
  );
}
