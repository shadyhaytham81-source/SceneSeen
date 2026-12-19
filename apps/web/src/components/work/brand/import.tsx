"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import type { CatalogueImport } from "@sceneseen/api-client";
import { Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun, useToast } from "@/lib/work/context";
import { fmtDateTime, humanize, jobActive } from "@/lib/work/format";
import { download } from "@/lib/work/io";
import { BulkImages, ImportFlow } from "../../ops/importflow";
import { Badge, FormRow, Gate, NoItems, PageHead, Steps, TabPanel, Tabs } from "../kit";
import { JobCard } from "../studio/overview";

type Fmt = "shopify" | "woocommerce" | "template";
const FORMATS: { id: Fmt; label: string; help: string; accept: string }[] = [
  { id: "shopify", label: "Shopify", help: "In Shopify admin open Products, choose Export, and pick CSV for all products. Also give your store address so images and links resolve.", accept: ".csv" },
  { id: "woocommerce", label: "WooCommerce", help: "In WordPress open Products, choose Export, and keep all columns. Upload the CSV it creates.", accept: ".csv" },
  { id: "template", label: "SceneSeen template", help: "Download the template, fill one row per product, and upload it. Best if you do not use Shopify or WooCommerce.", accept: ".csv" },
];

/** The products page for bringing products in: spreadsheet (CSV or Excel) with column matching, photos by SKU, and store exports. */
export function ImportWizard({ id }: { id: string }) {
  const [tab, setTab] = useState<"sheet" | "photos" | "store">("sheet");
  const hist = useData(() => api.brand.imports(id), [id, tab]);
  const base = `/brand/${id}`;
  return (
    <>
      <PageHead title="Import products" sub="Bring your catalogue in from a spreadsheet, add photos, or use a Shopify or WooCommerce export." />
      <Tabs label="Import method" value={tab} onChange={setTab} tabs={[{ id: "sheet", label: "Spreadsheet" }, { id: "photos", label: "Product photos" }, { id: "store", label: "Shopify or WooCommerce export" }]} />
      <TabPanel id={tab}>
        {tab === "sheet" && <><ImportFlow base={base} onDone={hist.reload} />
          <div className="mt-10"><h2 className="mb-3 text-[13px] font-medium text-muted">Import history</h2><Gate {...hist} retry={hist.reload} rows={2} empty={hist.data && hist.data.items.length === 0 ? <NoItems title="No imports yet">Your imports are listed here with what was created and what was skipped.</NoItems> : undefined}>{(h) => (
            <div className="w-scroll" tabIndex={0} role="region" aria-label="Import history"><table className="w-table"><caption className="sr-only">Earlier imports</caption><thead><tr><th scope="col">When</th><th scope="col">File</th><th scope="col">Format</th><th scope="col" className="num">Created</th><th scope="col" className="num">Updated</th><th scope="col" className="num">Skipped</th></tr></thead>
              <tbody>{h.items.map((i) => <tr key={i.id}><td>{fmtDateTime(i.created_at)}</td><td className="[overflow-wrap:anywhere]">{i.filename}</td><td>{humanize(i.format)}</td><td className="num">{i.created}</td><td className="num">{i.updated}</td><td className="num">{i.errors.length}</td></tr>)}</tbody></table></div>
          )}</Gate></div></>}
        {tab === "photos" && <BulkImages base={base} />}
        {tab === "store" && <StoreExport id={id} />}
      </TabPanel>
    </>
  );
}

function StoreExport({ id }: { id: string }) {
  const toast = useToast();
  const { busy, run } = useRun();
  const [fmt, setFmt] = useState<Fmt>("shopify");
  const [file, setFile] = useState<File | null>(null);
  const [store, setStore] = useState("");
  const [result, setResult] = useState<CatalogueImport | null>(null);
  const hist = useData(() => api.brand.imports(id), [id, result?.id]);
  const job = useData(() => (result?.job ? api.studio.job(result.job.id) : Promise.resolve(null)), [result?.job?.id], { poll: (j) => (jobActive(j) ? 2000 : null) });
  const cur = FORMATS.find((x) => x.id === fmt)!;
  return (
    <>
      <Steps steps={[{ label: "Choose and upload", state: result ? "done" : "current" }, { label: "Result", state: !result ? "todo" : "done" }, { label: "Preparing for visual search", state: !result ? "todo" : job.data && !jobActive(job.data) ? "done" : "current" }]} />
      <div>
        <FormRow title="1. Choose and upload" note="Pick the shop your file comes from. Rows with a problem are skipped and listed, nothing is guessed.">
          <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (!file) return; const r = await run(() => api.brand.importFile(id, file, fmt, store.trim() || undefined), "Import finished."); if (r) { setResult(r); setFile(null); } }}>
            <fieldset><legend className="mb-1 text-sm font-medium">Where does your file come from?</legend>
              <div className="grid gap-2">{FORMATS.map((x) => (
                <label key={x.id} className="flex cursor-pointer items-start gap-3 rounded-[18px] border border-hair p-4 transition-colors duration-150 has-[:checked]:border-gold has-[:checked]:bg-gold-deep has-[:focus-visible]:outline has-[:focus-visible]:outline-2"><input type="radio" name="fmt" className="mt-1" checked={fmt === x.id} onChange={() => setFmt(x.id)} /><span><span className="block font-medium">{x.label}</span><span className="text-sm text-muted">{x.help}</span></span></label>))}</div></fieldset>
            {fmt === "template" && <Button variant="secondary" className="justify-self-start" onClick={async () => { try { await download("/business/template.csv", "sceneseen-catalogue-template.csv"); } catch (e) { toast.error(e); } }}><Download aria-hidden className="size-4" />Download the template</Button>}
            {fmt === "shopify" && <Field label="Store address" hint="For example https://yourstore.com. Leave empty to use your brand website."><Input type="url" placeholder="https://" value={store} onChange={(e) => setStore(e.target.value)} /></Field>}
            <Field label="CSV file" hint="Up to the size limit set by the server; you are told if it is too large."><Input type="file" required accept={cur.accept} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
            <Button type="submit" busy={busy} disabled={!file} className="justify-self-start">Import products</Button>
          </form>
        </FormRow>
        <FormRow title="2. Result" note="What was created, updated or skipped.">
          {!result ? <p className="text-sm text-muted">The result of your import shows here.</p> : (
            <div className="grid gap-3"><p className="flex flex-wrap items-center gap-2"><Badge tone={result.errors.length ? "warn" : "good"}>{humanize(result.status)}</Badge><span>{result.created} created, {result.updated} updated, {result.errors.length} {result.errors.length === 1 ? "row" : "rows"} skipped</span></p>
              {result.errors.length > 0 && <div className="w-scroll max-h-64 overflow-y-auto rounded-card border border-hair" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Rows that were skipped</caption><thead><tr><th scope="col" className="num">Row</th><th scope="col">Why it was skipped</th></tr></thead><tbody>{result.errors.map((x, i) => <tr key={i}><td className="num">{x.row}</td><td>{x.reason}</td></tr>)}</tbody></table></div>}
              </div>
          )}
        </FormRow>
        <FormRow title="3. Preparing for visual search" note="Product photos are prepared so productions can find your products by look.">{!result ? <p className="text-sm text-muted">Starts by itself after the import.</p> : job.data ? <JobCard job={job.data} canAct={false} onChanged={job.reload} compact /> : <p className="text-sm text-muted">Starting…</p>}</FormRow>
      </div>
      <div className="mt-8"><h2 className="mb-3 text-[13px] font-medium text-muted">Earlier imports</h2><Gate {...hist} retry={hist.reload} rows={2} empty={hist.data && hist.data.items.length === 0 ? <NoItems title="No imports yet" /> : undefined}>{(h) => (
        <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><thead><tr><th scope="col">When</th><th scope="col">File</th><th scope="col">Format</th><th scope="col" className="num">Created</th><th scope="col" className="num">Updated</th><th scope="col" className="num">Skipped</th></tr></thead>
          <tbody>{h.items.map((i) => <tr key={i.id}><td>{fmtDateTime(i.created_at)}</td><td className="[overflow-wrap:anywhere]">{i.filename}</td><td>{humanize(i.format)}</td><td className="num">{i.created}</td><td className="num">{i.updated}</td><td className="num">{i.errors.length}</td></tr>)}</tbody></table></div>
      )}</Gate></div>
    </>
  );
}
