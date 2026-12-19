"use client";
import { useState } from "react";
import type { BrandWork } from "@sceneseen/api-client";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { imageError } from "@/lib/work/io";
import { FormRow, Gate, PageHead, Pic } from "../kit";

export function Profile({ id }: { id: string }) {
  const d = useData(() => api.brand.get(id), [id]);
  return <><PageHead title="Brand profile" /><Gate {...d} retry={d.reload}>{(b) => <Form key={b.id + (b.logo_url ?? "")} b={b} onDone={d.reload} />}</Gate></>;
}
function Form({ b, onDone }: { b: BrandWork; onDone: () => void }) {
  const { busy, run } = useRun();
  const [f, setF] = useState({ name: b.name, description: b.description, website: b.website ?? "", price_tier: b.price_tier ?? "", visible: b.visible });
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <FormRow title="Logo" note="Shown on your brand page and next to your products."><div className="flex items-center gap-4"><Pic src={b.logo_url} alt={`${b.name} logo`} className="size-20 rounded-frame" />
        <Field label="Replace logo" hint="PNG, JPEG or WebP, up to 10 MB." error={err}><Input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (!x) return; const bad = imageError(x); setErr(bad); if (!bad && (await run(() => api.brand.logo(b.id, x), "Logo updated."))) onDone(); }} /></Field></div></FormRow>
      <FormRow title="Details" note="What viewers see on the brand page.">
        <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.brand.update(b.id, { name: f.name.trim(), description: f.description, website: f.website.trim() || null, price_tier: (f.price_tier || null) as "budget" | "mid" | "premium" | null, visible: f.visible }), "Profile saved.")) onDone(); }}>
          <Field label="Name"><Input required value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Website"><Input type="url" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
          <Field label="Price tier"><Select value={f.price_tier} onChange={(e) => setF({ ...f, price_tier: e.target.value })}><option value="">Not set</option><option value="budget">Budget</option><option value="mid">Mid</option><option value="premium">Premium</option></Select></Field>
          <Field label="Description"><Textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <label className="flex min-h-11 items-start gap-3"><input type="checkbox" className="mt-1.5 size-4" checked={f.visible} onChange={(e) => setF({ ...f, visible: e.target.checked })} /><span><span className="block font-medium">Visible to viewers</span><span className="text-sm text-muted">When off, the brand page and its products are hidden from the public site.</span></span></label>
          <Button type="submit" busy={busy} className="justify-self-start">Save profile</Button>
        </form>
      </FormRow>
    </div>
  );
}
