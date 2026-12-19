"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { BrandProduct, ProductInput } from "@sceneseen/api-client";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { imageError } from "@/lib/work/io";
import { BackLink, Badge, ConfirmDialog, FormRow, Gate, PageHead, Thumb, type ConfirmSpec } from "../kit";

export function ProductPage({ id, pid }: { id: string; pid: string }) {
  const isNew = pid === "new";
  const d = useData(() => (isNew ? Promise.resolve(null) : api.brand.product(id, pid)), [id, pid]);
  return (
    <>
      <PageHead back={<BackLink href={`/business/${id}/products`}>Products</BackLink>} title={isNew ? "New product" : d.data?.title ?? "Product"} />
      {isNew ? <ProductForm id={id} onSaved={() => undefined} /> : <Gate {...d} retry={d.reload}>{(p) => <ProductForm key={p.updated_at} id={id} p={p} onSaved={d.reload} />}</Gate>}
    </>
  );
}

interface VRow { name: string; sku: string; color: string; size: string; price: string }
const num = (v: string) => (v.trim() === "" ? null : Number(v));

function ProductForm({ id, p, onSaved }: { id: string; p?: BrandProduct; onSaved: () => void }) {
  const router = useRouter();
  const { busy, run } = useRun();
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [f, setF] = useState({ title: p?.title ?? "", category: p?.category ?? "", description: p?.description ?? "", price: p?.price?.toString() ?? "", compare: p?.compare_at_price?.toString() ?? "", currency: p?.currency ?? "EGP", sku: p?.sku ?? "", colors: (p?.colors ?? []).join(", "), available: p?.available ?? true, visible: p?.visible ?? true });
  const [vs, setVs] = useState<VRow[]>((p?.variants ?? []).map((v) => ({ name: v.name, sku: v.sku ?? "", color: v.color ?? "", size: v.size ?? "", price: v.price?.toString() ?? "" })));
  const [url, setUrl] = useState(p?.url ?? "");
  const set = (k: "title" | "category" | "description" | "price" | "compare" | "currency" | "sku" | "colors") => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [imgErr, setImgErr] = useState<string | null>(null);
  const priceBad = [f.price, f.compare, ...vs.map((v) => v.price)].some((v) => v.trim() !== "" && !(Number(v) >= 0));
  const input = (): ProductInput => ({ title: f.title.trim(), category: f.category.trim() || undefined, description: f.description, url: url.trim(), price: num(f.price), compare_at_price: num(f.compare), currency: f.currency.trim().toUpperCase() || "EGP", sku: f.sku.trim() || null, colors: f.colors.split(",").map((c) => c.trim()).filter(Boolean), available: f.available, visible: f.visible, variants: vs.filter((v) => v.name.trim()).map((v) => ({ name: v.name.trim(), sku: v.sku.trim() || null, color: v.color.trim() || null, size: v.size.trim() || null, price: num(v.price) })) });
  return (
    <div>
      <form onSubmit={async (e) => {
        e.preventDefault();
        const r = await run(() => (p ? api.brand.updateProduct(id, p.id, input()) : api.brand.createProduct(id, input())), p ? "Product saved." : "Product created.");
        if (r) { if (p) onSaved(); else router.replace(`/business/${id}/products/${r.id}`); }
      }}>
        <FormRow id="details" title="Details" note="What viewers see, and where they go to buy it.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Title"><Input required maxLength={300} value={f.title} onChange={set("title")} /></Field></div>
            <div className="sm:col-span-2"><Field label="Page on your shop" hint="Where viewers go to buy it."><Input type="url" required placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></Field></div>
            <Field label="Category"><Input value={f.category} onChange={set("category")} /></Field>
            <Field label="SKU"><Input value={f.sku} onChange={set("sku")} /></Field>
            <Field label="Price"><Input type="number" min={0} step="0.01" inputMode="decimal" value={f.price} onChange={set("price")} /></Field>
            <Field label="Compare-at price" hint="The old price, if on sale."><Input type="number" min={0} step="0.01" inputMode="decimal" value={f.compare} onChange={set("compare")} /></Field>
            <Field label="Currency"><Input value={f.currency} maxLength={3} onChange={set("currency")} /></Field>
            <Field label="Colours" hint="Separate with commas."><Input value={f.colors} onChange={set("colors")} /></Field>
            <div className="sm:col-span-2"><Field label="Description"><Textarea rows={4} value={f.description} onChange={set("description")} /></Field></div>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-4" checked={f.available} onChange={(e) => setF({ ...f, available: e.target.checked })} />In stock</label>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-4" checked={f.visible} onChange={(e) => setF({ ...f, visible: e.target.checked })} />Visible to viewers</label>
          </div>
          {p && p.moderation !== "approved" && <p className="mt-3 rounded-[14px] border border-gold/60 bg-gold-deep px-4 py-3 text-sm">{p.moderation === "pending" ? "This product is waiting for review by SceneSeen before viewers can see it." : "This product was rejected by SceneSeen review and is not shown to viewers."}</p>}
        </FormRow>
        <FormRow title="Variants" note="Only for sizes or colours that are sold separately.">
          {vs.length === 0 ? <p className="text-sm text-muted">No variants. Add one for each size or colour that is sold separately.</p> : (
            <ul className="grid gap-5">{vs.map((v, i) => (
              <li key={i} className="grid grid-cols-2 gap-3 border-t border-hair pt-4 sm:grid-cols-5">
                {(["name", "sku", "color", "size", "price"] as const).map((k) => <Field key={k} label={k === "sku" ? "SKU" : k[0].toUpperCase() + k.slice(1)}><Input type={k === "price" ? "number" : "text"} min={k === "price" ? 0 : undefined} step={k === "price" ? "0.01" : undefined} value={v[k]} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></Field>)}
                <div className="col-span-2 sm:col-span-5"><Button size="sm" variant="ghost" onClick={() => setVs(vs.filter((_, j) => j !== i))}><Trash2 aria-hidden className="size-4" />Remove variant {i + 1}</Button></div>
              </li>))}</ul>
          )}
          <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => setVs([...vs, { name: "", sku: "", color: "", size: "", price: "" }])}><Plus aria-hidden className="size-4" />Add variant</Button>
        </FormRow>
        {priceBad && <p role="alert" className="text-sm text-stop">Prices must be numbers of zero or more.</p>}
        <div className="flex flex-wrap gap-3 border-t border-hair py-8"><Button type="submit" busy={busy} disabled={!f.title.trim() || !url.trim() || priceBad}>{p ? "Save product" : "Create product"}</Button>
          {p && <Button variant="secondary" onClick={() => setConfirm({ title: "Delete this product?", body: "It is removed from your catalogue and from any identification that uses it.", confirm: "Delete product", danger: true, onConfirm: async () => { if (await run(() => api.brand.deleteProduct(id, p.id), "Product deleted.") !== undefined) router.replace(`/business/${id}/products`); } })}>Delete</Button>}</div>
      </form>
      {p ? (
        <FormRow id="photos" title="Images" note="At least one clear photo is needed for visual matching.">
          <ul className="grid gap-2">{p.image_status.map((im) => (
            <li key={im.id} className="flex items-start gap-3 border-t border-hair pt-3">
              <Thumb src={im.url ?? im.source_url} className="size-16 shrink-0 rounded-[12px]" />
              <div className="min-w-0 grow text-sm"><Badge tone={im.status === "ready" ? "good" : im.status === "failed" ? "bad" : "info"}>{im.status === "ready" ? "Ready" : im.status === "waiting" ? "Waiting to be fetched" : "Failed"}</Badge>
                {im.error && <p className="mt-1 text-muted [overflow-wrap:anywhere]">Reason: {im.error}</p>}{im.status === "failed" && !im.error && <p className="mt-1 text-muted">The image could not be loaded. Upload it again.</p>}</div>
              <Button size="sm" variant="ghost" aria-label="Remove image" onClick={() => setConfirm({ title: "Remove this image?", confirm: "Remove", danger: true, onConfirm: async () => { if (await run(() => api.brand.removeImage(id, p.id, im.id), "Image removed.")) onSaved(); } })}><Trash2 aria-hidden className="size-4" /></Button>
            </li>))}
            {p.image_status.length === 0 && <li className="text-sm text-muted">No images yet. Without one, this product cannot be matched visually.</li>}</ul>
          <div className="mt-3"><Field label="Add an image" hint="PNG, JPEG or WebP, up to 10 MB." error={imgErr}><Input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (!x) return; const bad = imageError(x); setImgErr(bad); if (!bad && (await run(() => api.brand.addImage(id, p.id, x), "Image added."))) onSaved(); }} /></Field></div>
        </FormRow>
      ) : <FormRow title="Images"><p className="text-sm text-muted">Save the product first, then add images.</p></FormRow>}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
