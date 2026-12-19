"use client";
import { Download } from "lucide-react";
import { useRef, useState } from "react";
import { Button, Field, Select } from "@/components/ui";
import { life, type BulkImages, type ImportConfirmed, type ImportPreview } from "@/lib/ops/life";
import { useRun, useToast } from "@/lib/work/context";
import { fmtInt, humanize } from "@/lib/work/format";
import { Badge, FormRow, Steps } from "../work/kit";

const FIELD_LABEL: Record<string, string> = { external_id: "Your product ID", sku: "SKU", title: "Name", title_ar: "Arabic name", description: "Description", category: "Category", subcategory: "Subcategory", price: "Price", compare_at_price: "Old price", currency: "Currency", url: "Shop link", image_urls: "Image links", colour: "Colour", size: "Size", available: "In stock", attributes: "Other details" };

/** CSV or Excel in, columns matched, a preview that writes nothing, then confirm. One pipeline for Business (`/brand/{id}`) and Control (`/ops/brands/{id}`). */
export function ImportFlow({ base, onDone }: { base: string; onDone?: () => void }) {
  const toast = useToast();
  const { busy, run } = useRun();
  const [file, setFile] = useState<File | null>(null);
  const [pv, setPv] = useState<ImportPreview | null>(null);
  const [map, setMap] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ImportConfirmed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const step = done ? 3 : pv ? 2 : 1;
  const reset = () => { setFile(null); setPv(null); setDone(null); setMap({}); setErr(null); };
  const preview = async (f: File, m?: Record<string, string>) => {
    setErr(null);
    const r = await run(() => life.preview(base, f, m));
    if (r) { setPv(r); setMap(r.mapping); }
  };
  return (
    <div>
      <Steps steps={[{ label: "Choose your file", state: step > 1 ? "done" : "current" }, { label: "Match columns and check", state: step > 2 ? "done" : step === 2 ? "current" : "todo" }, { label: "Result", state: step === 3 ? "done" : "todo" }]} />
      <FormRow title="1. Choose your file" note="CSV or Excel (.xlsx), first sheet. Nothing is saved until you confirm on the next step.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Templates">
          <Button variant="secondary" size="sm" onClick={() => void life.template("template.xlsx").catch((e) => toast.error(e))}><Download aria-hidden className="size-4" />Excel template</Button>
          <Button variant="secondary" size="sm" onClick={() => void life.template("template.csv").catch((e) => toast.error(e))}><Download aria-hidden className="size-4" />CSV template</Button>
          <Button variant="secondary" size="sm" onClick={() => void life.template("example.csv").catch((e) => toast.error(e))}><Download aria-hidden className="size-4" />Example with products</Button>
        </div>
        <Field label="Your file" hint="Name and shop link are required for every product. Columns can have any names: you match them next."><input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy || !!done} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setPv(null); setDone(null); if (f) void preview(f); }} className="min-h-11 w-full rounded-card border border-hair bg-raised/60 px-3 py-2 text-base" /></Field>
        {busy && !pv && <p role="status" className="text-sm text-muted">Reading your file…</p>}
        {err && <p role="alert" className="text-sm text-stop">{err}</p>}
      </FormRow>
      {pv && (
        <FormRow title="2. Match columns and check" note="Each SceneSeen field takes one column of your file. Rows with a problem are listed with their row number and skipped; every valid row is imported.">
          <div className="grid gap-5">
            <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-2 text-sm font-medium">Which column holds what?</legend>
              {Object.entries(pv.fields).map(([fld, hint]) => {
                const req = pv.required.includes(fld);
                return <Field key={fld} hint={hint} label={`${FIELD_LABEL[fld] ?? humanize(fld)}${req ? " (required)" : ""}`}><Select value={map[fld] ?? ""} disabled={busy || !!done} onChange={(e) => { const m = { ...map }; if (e.target.value) m[fld] = e.target.value; else delete m[fld]; setMap(m); }}><option value="">Not in my file</option>{pv.columns.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>;
              })}
              <div className="sm:col-span-2"><Button variant="secondary" size="sm" busy={busy} disabled={!file || !!done} onClick={() => file && void preview(file, map)}>Check again with these columns</Button></div>
            </fieldset>
            {pv.missing_required.length > 0 && <p role="alert" className="rounded-card border border-stop/60 bg-stop/10 px-3 py-2 text-sm">Still needed: {pv.missing_required.map((m) => FIELD_LABEL[m] ?? m).join(", ")}. Choose the column that holds it.</p>}
            <p className="flex flex-wrap items-center gap-3 text-sm" aria-live="polite"><Badge tone="good">{fmtInt(pv.valid_rows)} ready</Badge>{pv.invalid_rows > 0 && <Badge tone="bad">{fmtInt(pv.invalid_rows)} with a problem</Badge>}<span className="text-muted">{fmtInt(pv.total_rows)} rows in the file. Nothing has been saved yet.</span></p>
            {pv.errors.length > 0 && <div className="w-scroll max-h-64" tabIndex={0} role="region" aria-label="Rows with a problem"><table className="w-table"><caption className="sr-only">Rows that will be skipped</caption><thead><tr><th scope="col" className="num">Row</th><th scope="col">Problem</th></tr></thead><tbody>{pv.errors.map((x, i) => <tr key={i}><td className="num">{x.row}</td><td>{x.reason}</td></tr>)}</tbody></table></div>}
            {pv.warnings.length > 0 && <details><summary className="min-h-9 cursor-pointer text-sm text-muted">{pv.warnings.length} warnings (these rows are still imported)</summary><ul className="mt-2 grid gap-1 text-sm">{pv.warnings.slice(0, 50).map((w, i) => <li key={i}>{w.row !== undefined ? `Row ${w.row}: ` : ""}{w.reason ?? w.message ?? JSON.stringify(w)}</li>)}</ul></details>}
            {pv.sample.length > 0 && <div className="w-scroll" tabIndex={0} role="region" aria-label="Sample"><table className="w-table"><caption className="sr-only">First rows as SceneSeen will read them</caption><thead><tr><th scope="col" className="num">Row</th><th scope="col">Name</th><th scope="col">SKU</th><th scope="col" className="num">Price</th><th scope="col">Detected type</th></tr></thead><tbody>{pv.sample.map((s) => <tr key={s.row}><td className="num">{s.row}</td><td className="[overflow-wrap:anywhere]">{s.title}</td><td>{s.sku ?? "–"}</td><td className="num">{s.price ?? "–"}</td><td>{s.detected_type ? humanize(s.detected_type) : <span className="text-muted">Not recognised</span>}</td></tr>)}</tbody></table></div>}
            {!done && <div className="flex flex-wrap gap-2"><Button busy={busy} disabled={!pv.can_confirm} onClick={async () => { const r = await run(() => life.confirm(base, pv.preview_id, map), "Import finished."); if (r) { setDone(r); onDone?.(); } }}>Import {fmtInt(pv.valid_rows)} products</Button><Button variant="ghost" onClick={reset}>Start over</Button></div>}
          </div>
        </FormRow>
      )}
      {done && (
        <FormRow title="3. Result" note="Images are fetched, checked and prepared for visual search in the background. Products publish by your brand’s publication policy once they have a real image.">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={done.errors.length ? "warn" : "good"}>Finished</Badge>{done.created} created, {done.updated} updated, {done.errors.length} skipped.</p>
          {done.errors.length > 0 && <ul className="grid gap-1 text-sm">{done.errors.slice(0, 50).map((x, i) => <li key={i}>Row {x.row}: {x.reason}</li>)}</ul>}
          <div><Button variant="secondary" onClick={reset}>Import another file</Button></div>
        </FormRow>
      )}
    </div>
  );
}

/** Photos named by SKU (SKU.jpg, SKU-2.jpg) or a zip of them: matched to products, anything left over is listed. */
export function BulkImages({ base, onDone }: { base: string; onDone?: () => void }) {
  const { busy, run } = useRun();
  const pick = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [r, setR] = useState<BulkImages | null>(null);
  return (
    <div className="grid gap-4">
      <p className="max-w-prose text-sm text-muted">Name each photo with the product’s SKU or your product ID, for example <span className="tc text-text">AB-100.jpg</span>, <span className="tc text-text">AB-100-2.jpg</span> or <span className="tc text-text">AB-100_front.png</span>. You can send a .zip of them.</p>
      <input ref={pick} type="file" multiple accept="image/png,image/jpeg,image/webp,.zip,application/zip" className="sr-only" tabIndex={-1} onChange={(e) => { setFiles([...(e.target.files ?? [])]); setR(null); e.target.value = ""; }} data-testid="bulk-input" />
      <div className="flex flex-wrap items-center gap-3"><Button variant="secondary" disabled={busy} onClick={() => pick.current?.click()}>Choose photos or a zip</Button>{files.length > 0 && <span className="text-sm text-muted">{files.length} {files.length === 1 ? "file" : "files"} chosen</span>}
        <Button busy={busy} disabled={!files.length} onClick={async () => { const x = await run(() => life.bulkImages(base, files), "Photos processed."); if (x) { setR(x); setFiles([]); onDone?.(); } }}>Upload photos</Button></div>
      {r && (
        <div className="grid gap-3 text-sm" aria-live="polite"><p><Badge tone={r.unmatched.length ? "warn" : "good"}>Done</Badge> {r.received} received, {r.added} added to products.</p>
          {r.unmatched.length > 0 && <div className="w-scroll max-h-56" tabIndex={0} role="region" aria-label="Photos that matched nothing"><table className="w-table"><caption className="sr-only">Photos that did not match a product</caption><thead><tr><th scope="col">File</th><th scope="col">Why</th></tr></thead><tbody>{r.unmatched.map((u, i) => <tr key={i}><td className="[overflow-wrap:anywhere]">{u.file}</td><td>{u.reason}</td></tr>)}</tbody></table></div>}</div>
      )}
    </div>
  );
}
