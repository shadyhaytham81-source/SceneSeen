"use client";
import { useState } from "react";
import { Button, Field, Input, Select } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import type { SourceSettings } from "@/lib/ops/types";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { humanize } from "@/lib/work/format";
import { PAGE } from "@/lib/work/hooks";
import { Gate, NoItems, PageHead, Pager, Panel } from "../work/kit";
import { RunItem, runActive } from "./runs";

const SCRAPABLE = (k: string) => k === "shopify" || k === "woocommerce" || k === "feed" || k.startsWith("scraper:");

export function Scraping() {
  const [status, setStatus] = useState(""); const [offset, setOffset] = useState(0);
  const adapters = useData(() => opsApi.adapters(), []);
  const brands = useData(() => opsApi.brands({ limit: 100 }), []);
  const sources = useData(() => opsApi.sources({ limit: 200 }), []);
  const runs = useData(() => opsApi.runs({ status: status || undefined, limit: PAGE, offset }), [status, offset], { poll: (r) => (r.items.some(runActive) ? 2000 : 10000) });
  const brandName = new Map((brands.data?.items ?? []).map((b) => [b.id, b.name]));
  const srcKind = new Map((sources.data?.items ?? []).map((s) => [s.id, s.kind]));
  const label = (a: string) => adapters.data?.items.find((x) => x.kind === a)?.label ?? humanize(a);
  return (
    <>
      <PageHead title="Scraping Jobs" sub="Fetch a brand’s catalogue from its public shop and watch the run." />
      <div className="grid gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="grid content-start gap-10">
          <StartJob adapters={adapters} brands={brands.data?.items ?? []} onStarted={() => { runs.reload(); sources.reload(); }} />
          {adapters.data && <Panel bare title="Rules every job follows"><ul className="grid gap-1.5 text-sm text-muted"><li>Waits at least {adapters.data.min_delay_seconds} s between requests to one host.</li><li>Reads robots.txt first. A Disallow is always honoured.</li><li>Sends this User-Agent: <span className="tc text-text [overflow-wrap:anywhere]">{adapters.data.user_agent}</span></li></ul></Panel>}
        </div>
        <Panel bare title="Runs" actions={<div className="w-40"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option>{["queued", "running", "done", "failed", "cancelled"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field></div>}>
          <Gate {...runs} retry={runs.reload} empty={runs.data && runs.data.items.length === 0 ? <NoItems title="No runs">{status ? "No run has this status." : "Start a scraping job, or sync a source in the Brand Data Hub."}</NoItems> : undefined}>{(r) => (
            <><ul className="border-t border-hair">{r.items.map((x) => { const k = x.source_id ? srcKind.get(x.source_id) : undefined; return <RunItem key={x.id} run={x} label={`${brandName.get(x.brand_id) ?? "Brand"}${k ? ` · ${label(k)}` : ""}`} onChanged={runs.reload} />; })}</ul><Pager total={r.total} offset={offset} onChange={setOffset} /></>
          )}</Gate>
        </Panel>
      </div>
    </>
  );
}

function StartJob({ adapters, brands, onStarted }: { adapters: { data: { items: { kind: string; label: string; example?: string; note?: string }[]; defaults: SourceSettings; min_delay_seconds: number } | null; error: Error | null; reload: () => void }; brands: { id: string; name: string }[]; onStarted: () => void }) {
  const { busy, run } = useRun();
  const [brand, setBrand] = useState(""); const [kind, setKind] = useState(""); const [url, setUrl] = useState(""); const [delay, setDelay] = useState(""); const [max, setMax] = useState(""); const [ok, setOk] = useState(false);
  const list = (adapters.data?.items ?? []).filter((a) => SCRAPABLE(a.kind));
  const k = kind || list[0]?.kind || "";
  const a = list.find((x) => x.kind === k);
  const needUrl = k === "shopify" || k === "woocommerce" || k === "feed";
  const go = async () => {
    const settings: SourceSettings = { ...(delay ? { delay_seconds: Number(delay) } : {}), ...(max ? { max_products: Number(max) } : {}) };
    const r = await run(async () => {
      const have = (await opsApi.sources({ brand_id: brand, kind: k, limit: 50 })).items.find((s) => (s.url ?? "") === url.trim());
      const src = have ? await opsApi.updateSource(have.id, { settings }) : await opsApi.createSource(brand, { kind: k, url: url.trim() || null, settings });
      return opsApi.sync(src.id);
    }, "Scraping job queued.");
    if (r) { setOk(false); onStarted(); }
  };
  return (
    <Panel bare title="Start a scraping job">
      {adapters.error && !adapters.data ? <p role="alert" className="text-sm text-stop">{adapters.error.message}</p> : (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <Field label="Brand"><Select required value={brand} onChange={(e) => setBrand(e.target.value)}><option value="">Choose a brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
          <Field label="Scraper" hint={a?.note}><Select value={k} onChange={(e) => setKind(e.target.value)}>{list.map((x) => <option key={x.kind} value={x.kind}>{x.label}</option>)}</Select></Field>
          <Field label={needUrl ? "Address" : "Address (optional, the scraper has a default)"} hint={a?.example ? `For example ${a.example}` : undefined}><Input type="url" required={needUrl} placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3"><Field label="Seconds between requests"><Input type="number" min={adapters.data?.min_delay_seconds ?? 1} step="0.5" value={delay} onChange={(e) => setDelay(e.target.value)} /></Field><Field label="Most products"><Input type="number" min={1} max={20000} value={max} onChange={(e) => setMax(e.target.value)} /></Field></div>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 shrink-0" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>I checked that this brand’s terms of use allow collecting its public catalogue.</span></label>
          <div><Button type="submit" busy={busy} disabled={!brand || !k || !ok}>Start job</Button></div>
        </form>
      )}
    </Panel>
  );
}
