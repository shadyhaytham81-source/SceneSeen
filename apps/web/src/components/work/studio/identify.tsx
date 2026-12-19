"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { EVIDENCE, type Brand, type EvidenceKind, type InstanceDetail, type Placement, type ProductFull, type StudioEpisode } from "@sceneseen/api-client";
import { Button, ExactStamp, Field, Input, Select, Textarea, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useMe, useRun } from "@/lib/work/context";
import { humanize, fmtDateTime, placementTone } from "@/lib/work/format";
import { useDebounced } from "@/lib/work/hooks";
import { canDecide } from "@/lib/work/permissions";
import { Badge, ConfirmDialog, Pic, type ConfirmSpec } from "../kit";

export interface IdentifyHandle { focus: () => void; prefill: (q: string) => void }
type Mode = "product" | "brand" | "text";
const KINDS = Object.keys(EVIDENCE) as EvidenceKind[];

function PlacementRow({ p, label }: { p: Placement; label: string }) {
  return (
    <div className="grid gap-1 rounded-card border border-hair p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{label}</span><Badge tone={placementTone(p.status)}>{humanize(p.status)}</Badge></div>
      <p>{p.product ? <>{p.brand ? `${p.brand}: ` : ""}{p.product.title}{p.variant ? ` (${p.variant.name})` : ""}</> : p.brand ? <>Brand only: {p.brand}</> : "Unidentified"}</p>
      <p className="text-muted">{EVIDENCE[p.evidence_kind]}. {p.evidence}</p>
      {p.notes && <p className="text-muted">Notes: {p.notes}</p>}
      <p className="text-xs text-muted">Submitted {fmtDateTime(p.created_at)}{p.reviewed_at ? `, decided ${fmtDateTime(p.reviewed_at)}` : ""}</p>
    </div>
  );
}

/** Identification: the current state, the decision buttons the person may use, and the form to submit a new one. */
export const Identify = forwardRef<IdentifyHandle, { ep: StudioEpisode; inst: InstanceDetail; onChanged: () => void }>(function Identify({ ep, inst, onChanged }, ref) {
  const me = useMe();
  const { busy, run } = useRun();
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [mode, setMode] = useState<Mode>("product");
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 350);
  const [product, setProduct] = useState<ProductFull | null>(null);
  const [variantId, setVariantId] = useState("");
  const [brand, setBrand] = useState<Pick<Brand, "id" | "name"> | null>(null);
  const [brandText, setBrandText] = useState("");
  const [kind, setKind] = useState<EvidenceKind>("production");
  const [evidence, setEvidence] = useState("");
  const [notes, setNotes] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => { formRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); formRef.current?.querySelector<HTMLInputElement>("input[type=search]")?.focus(); }, prefill: (t) => { setMode("product"); setQ(t); setProduct(null); setTimeout(() => formRef.current?.querySelector<HTMLInputElement>("input[type=search]")?.focus(), 0); } }));
  useEffect(() => { setProduct(null); setVariantId(""); setBrand(null); setQ(""); setEvidence(""); setNotes(""); setBrandText(""); }, [inst.id]);

  const prods = useData(() => (mode === "product" && dq.trim().length >= 2 ? api.studio.searchProducts({ q: dq.trim(), limit: 8 }) : Promise.resolve(null)), [dq, mode]);
  const brands = useData(() => (mode === "brand" && dq.trim().length >= 2 ? api.discover.brands({ q: dq.trim(), limit: 8 }) : Promise.resolve(null)), [dq, mode]);
  const live = inst.placement, pend = inst.pending;
  const mayAdd = ep.can_verify && !pend && inst.review !== "removed" && inst.review !== "not_commercial";
  const decide = (p: Placement, action: "approve" | "reject" | "revoke" | "withdraw" | "dispute") => {
    const labels = { approve: "Approve identification", reject: "Reject identification", revoke: "Revoke identification", withdraw: "Withdraw submission", dispute: "Dispute identification" } as const;
    const noteNeeded = action === "revoke" || action === "dispute";
    setConfirm({ title: `${labels[action]}?`, confirm: humanize(action), danger: action !== "approve", noteLabel: noteNeeded ? (action === "revoke" ? "Why is it being revoked?" : "What is wrong?") : "Note (optional)", noteRequired: noteNeeded,
      body: action === "revoke" || action === "dispute" ? "The Exact label leaves the public site at once." : action === "approve" ? "Viewers will see this as Exact once the episode is published." : undefined,
      onConfirm: async (note) => { if (await run(() => api.studio.decidePlacement(p.id, action, note), `${humanize(action)} done.`)) onChanged(); } });
  };
  const buttons = (p: Placement) => (["approve", "reject", "revoke", "withdraw", "dispute"] as const).filter((a) => canDecide(ep, me, p, a)).map((a) => (
    <Button key={a} size="sm" variant={a === "approve" ? "primary" : "secondary"} disabled={busy} onClick={() => decide(p, a)}>{a === "approve" && <Check aria-hidden className="size-4" />}{(a === "reject" || a === "withdraw") && <X aria-hidden className="size-4" />}{humanize(a)}</Button>
  ));
  const own = pend && pend.submitted_by === me.id;
  const valid = evidence.trim().length >= 3 && (mode === "product" ? !!product : mode === "brand" ? !!brand : brandText.trim().length > 0);
  return (
    <div className="grid gap-3">
      {live && <div className="grid gap-2"><div className="flex items-center gap-2"><ExactStamp by={live.evidence_kind} small /><span className="text-sm text-muted">Live identification</span></div><PlacementRow p={live} label="Approved" />{buttons(live).length > 0 && <div className="flex flex-wrap gap-2">{buttons(live)}</div>}</div>}
      {pend && <div className="grid gap-2"><PlacementRow p={pend} label={pend.status === "disputed" ? "Disputed" : "Waiting for approval"} />
        {own && me.role !== "admin" && ep.can_approve && <p className="text-sm text-muted">You submitted this, so somebody else has to approve it.</p>}
        <div className="flex flex-wrap gap-2">{buttons(pend)}</div></div>}
      {!live && !pend && <p className="text-sm text-muted">Not identified yet. Viewers see this object as unknown.</p>}
      {mayAdd ? (
        <form ref={formRef} className="grid gap-3 rounded-card bg-text/5 p-3" onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() => api.studio.submitPlacement(ep.id, inst.id, { product_id: mode === "product" ? product?.id : undefined, variant_id: mode === "product" && variantId ? variantId : undefined, brand_id: mode === "brand" ? brand?.id : undefined, brand_text: mode === "text" ? brandText.trim() : undefined, evidence_kind: kind, evidence: evidence.trim(), notes: notes.trim() || undefined }),
            ep.can_approve && me.role !== "admin" ? "Submitted. Another verifier approves it." : "Submitted for approval.");
          if (r) { setProduct(null); setEvidence(""); setNotes(""); setQ(""); onChanged(); }
        }}>
          <fieldset className="grid gap-2"><legend className="text-sm font-medium">{live ? "Replace the identification" : "Identify this object"}</legend>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="How to identify">
              {([["product", "Catalogue product"], ["brand", "Brand only"], ["text", "Brand name (not in catalogue)"]] as [Mode, string][]).map(([m, l]) => (
                <label key={m} className={cx("flex min-h-10 cursor-pointer items-center rounded-full border px-3 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2", mode === m ? "border-text bg-gold text-gold-ink" : "border-hair")}><input type="radio" name={`mode-${inst.id}`} className="sr-only" checked={mode === m} onChange={() => setMode(m)} />{l}</label>
              ))}
            </div>
          </fieldset>
          {mode !== "text" ? (
            <div className="grid gap-2">
              <Field label={mode === "product" ? "Search the catalogue" : "Search brands"} hint="Type at least 2 letters."><Input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></Field>
              {mode === "product" && prods.data && <ul className="grid max-h-56 gap-1 overflow-y-auto" aria-label="Catalogue results">{prods.data.items.length === 0 ? <li className="text-sm text-muted">No product found. Try the brand name, or identify by brand only.</li> : prods.data.items.map((p) => (
                <li key={p.id}><button type="button" aria-pressed={product?.id === p.id} onClick={() => { setProduct(p); setVariantId(""); }} className={cx("flex w-full items-center gap-2 rounded-card border p-2 text-left text-sm", product?.id === p.id ? "border-text bg-surface" : "border-hair hover:bg-surface")}><Pic src={p.image_url} alt="" className="size-10 shrink-0 rounded-frame" /><span className="min-w-0"><span className="block truncate font-medium">{p.title}</span><span className="text-muted">{p.brand.name}</span></span></button></li>))}</ul>}
              {mode === "brand" && brands.data && <ul className="grid max-h-48 gap-1 overflow-y-auto" aria-label="Brand results">{brands.data.items.length === 0 ? <li className="text-sm text-muted">No brand found. Use “Brand name” instead.</li> : brands.data.items.map((b) => (
                <li key={b.id}><button type="button" aria-pressed={brand?.id === b.id} onClick={() => setBrand({ id: b.id, name: b.name })} className={cx("flex min-h-10 w-full items-center rounded-card border px-3 text-left text-sm", brand?.id === b.id ? "border-text bg-surface" : "border-hair hover:bg-surface")}>{b.name}</button></li>))}</ul>}
              {mode === "product" && product && <div className="grid gap-2 rounded-card border border-text/30 bg-surface p-2 text-sm"><p><span className="text-muted">Chosen:</span> <strong>{product.title}</strong> by {product.brand.name}</p>
                {product.variants.length > 0 && <Field label="Variant (optional)"><Select value={variantId} onChange={(e) => setVariantId(e.target.value)}><option value="">Not sure / any</option>{product.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</Select></Field>}</div>}
              {mode === "brand" && brand && <p className="text-sm"><span className="text-muted">Chosen brand:</span> <strong>{brand.name}</strong></p>}
            </div>
          ) : <Field label="Brand name"><Input value={brandText} maxLength={160} onChange={(e) => setBrandText(e.target.value)} /></Field>}
          <Field label="Where does the evidence come from?"><Select value={kind} onChange={(e) => setKind(e.target.value as EvidenceKind)}>{KINDS.map((k) => <option key={k} value={k}>{EVIDENCE[k]}</option>)}</Select></Field>
          <Field label="Evidence (required)" hint="For example the name of the document, or who confirmed it and when."><Textarea rows={2} required minLength={3} maxLength={4000} value={evidence} onChange={(e) => setEvidence(e.target.value)} /></Field>
          <Field label="Notes (optional)"><Textarea rows={2} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <Button type="submit" variant={inst.review === "confirmed" ? "primary" : "secondary"} busy={busy} disabled={!valid} className="justify-self-start">Submit for approval</Button>
        </form>
      ) : !ep.can_verify ? <p className="text-sm text-muted">You can view identifications but not change them.</p> : pend ? <p className="text-sm text-muted">Withdraw the waiting identification to submit a different one.</p> : null}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
});
