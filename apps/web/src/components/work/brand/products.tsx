"use client";
import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import type { BrandProduct } from "@sceneseen/api-client";
import { btn, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { productState } from "@/lib/work/next-step";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { ProductOverview } from "./product-overview";
import { Badge, Gate, NoItems, PageHead, Pager, SearchBox, Thumb } from "../kit";

const FILTERS = [["all", "All"], ["no_image", "Needs a photo"], ["unknown_type", "Category unknown"], ["hidden", "Hidden"]] as const;
type State = (typeof FILTERS)[number][0];
export function imageSummary(p: BrandProduct) {
  const c = { ready: 0, waiting: 0, failed: 0 };
  p.image_status.forEach((i) => { c[i.status]++; });
  return c;
}
export function Products({ id }: { id: string }) {
  const [selected, select] = useState<BrandProduct | null>(null);
  const [marked, mark] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [state, setState] = useState<State>("all");
  const [offset, setOffset] = useState(0);
  const dq = useDebounced(q);
  const d = useData(() => api.brand.products(id, { q: dq, state, limit: PAGE, offset }), [id, dq, state, offset]);
  /** How many products each filter holds; a filter with nothing in it is not offered. */
  const counts = useData(async () => Object.fromEntries(await Promise.all(FILTERS.slice(1).map(async ([f]) => [f, (await api.brand.products(id, { q: dq, state: f, limit: 1 })).total]))) as Record<State, number>, [id, dq]);
  const chosen = (d.data?.items ?? []).filter(p => marked.includes(p.id));
  function download() {
    const grid = [["Product ID","Title","Price","Currency","Publication","Indexed images","Checks"],
      ...chosen.map(p => [p.id,p.title,p.price ?? "",p.currency,p.publication_status,imageSummary(p).ready,p.validation_issues.join(", ")])];
    const lines = grid.map(row => row.map(v => {
      const value=String(v).replaceAll('"','""');
      return '"' + (/^\s*[+=@-]/.test(value) ? "'" : "") + value + '"';
    }).join(","));
    const url=URL.createObjectURL(new Blob(["\ufeff"+lines.join("\r\n")],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");
    a.href=url; a.download="catalogue-review.csv"; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return (
    <>
      <PageHead title="Catalogue" sub="Manage products and see how each one appears on SceneSeen." actions={<div className="flex flex-wrap gap-2"><Link href={`/business/${id}/import`} className={btn("secondary")}>Import products</Link><Link href={`/business/${id}/products/new`} className={btn("primary")}><Plus aria-hidden className="size-4" />New product</Link></div>} />
      <div className="mb-4 flex flex-wrap items-end gap-3"><SearchBox value={q} onChange={(v) => { setQ(v); mark([]); setOffset(0); }} label="Search products" />
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">{FILTERS.filter(([f]) => f === "all" || f === state || counts.data?.[f]).map(([f, label]) => (
          <button key={f} type="button" aria-pressed={state === f} onClick={() => { setState(f); mark([]); setOffset(0); }} className={cx("min-h-11 rounded-full border px-4 text-sm transition-colors duration-150", state === f ? "border-gold text-text" : "border-hair text-muted hover:text-text")}>{label}{f !== "all" && <span className="ml-2 tabular-nums">{counts.data?.[f]}</span>}</button>))}</div></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title={dq || state !== "all" ? "No product matches" : "No products yet"} action={!dq && state === "all" ? <Link href={`/business/${id}/import`} className={btn("primary")}>Import a catalogue</Link> : undefined}>{dq || state !== "all" ? "Try a different search or filter." : "Import a file from Shopify or WooCommerce, or add products one at a time."}</NoItems> : undefined}>{(r) => (
        <>
          <div className="mb-3 flex min-h-6 flex-wrap items-center gap-4 text-sm text-muted">
            <span>{r.total} {r.total === 1 ? "product" : "products"}</span>
            {!!chosen.length && <button className="text-gold" onClick={download}>Export selected ({chosen.length}) ↓</button>}
          </div>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Products</caption>
            <thead><tr><th scope="col" className="w-10"><input type="checkbox" aria-label="Select this page" checked={chosen.length===r.items.length} onChange={e=>mark(e.target.checked?r.items.map(p=>p.id):[])}/></th><th scope="col">Product</th><th scope="col" className="max-sm:hidden">Status</th><th scope="col" className="max-sm:hidden">Price</th><th scope="col"><span className="sr-only">Next step</span></th></tr></thead>
            <tbody>{r.items.map((p) => { const st = productState(p); const status = <><Badge tone={st.tone}>{st.label}</Badge>{st.note && <span className="block text-xs text-muted">{st.note}</span>}</>; return (
              <tr key={p.id} className={marked.includes(p.id)?"bg-gold-deep":""}>
                <td><input aria-label={"Select "+p.title} type="checkbox" checked={marked.includes(p.id)} onChange={e=>mark(e.target.checked?[...marked,p.id]:marked.filter(x=>x!==p.id))}/></td>
                <td><button type="button" aria-haspopup="dialog" onClick={() => select(p)} className="flex min-h-11 items-center gap-3 text-start underline-offset-2 hover:underline"><Thumb src={p.image_url} className="size-12 shrink-0 rounded-[10px]" /><span className="min-w-0 font-medium [overflow-wrap:anywhere]">{p.title}</span></button>
                  <div className="mt-1 grid justify-items-start gap-1 sm:hidden">{status}</div></td>
                <td className="max-sm:hidden"><div className="grid max-w-64 justify-items-start gap-1">{status}</div></td>
                <td className="tabular-nums max-sm:hidden">{p.price === null ? "–" : `${p.price} ${p.currency}`}</td>
                <td className="text-end">{st.fix && <Link href={`/business/${id}/products/${p.id}#${st.fix.at}`} aria-label={`${st.fix.label}: ${p.title}`} className={btn("secondary", "sm") + " whitespace-nowrap"}>{st.fix.label}</Link>}</td>
              </tr>); })}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={v=>{mark([]);setOffset(v)}} />
        </>
      )}</Gate>
      <ProductOverview brand={id} selected={selected} onClose={() => select(null)} />
    </>
  );
}
