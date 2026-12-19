"use client";
import { Download } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { timecode } from "@sceneseen/api-client";
import { Button, Field, Input, Select } from "@/components/ui";
import { life, type Discovery, type Exposure, type Rate } from "@/lib/ops/life";
import { useData } from "@/lib/use-data";
import { useToast } from "@/lib/work/context";
import { fmtInt, isoDay, presetRange } from "@/lib/work/format";
import { Gate, NoItems, PageHead, Panel, TabPanel, Tabs } from "../kit";

type Tab = "exposure" | "discovery";
const NA = <span className="text-muted">Not available</span>;
const num = (v: number | null | undefined) => (v === null || v === undefined ? NA : fmtInt(v));
const pct = (v: number | null | undefined) => (v === null || v === undefined ? NA : `${(v * 100).toFixed(v < 0.1 ? 2 : 1)}%`);
const secs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);

/** A number, its name, and the one-sentence definition under it. A value that cannot be known is "Not available", never 0. */
function Metric({ label, value, def }: { label: string; value: ReactNode; def?: string }) {
  return <div className="min-w-0"><dt className="text-[13px] text-muted">{label}</dt><dd className="figure mt-2 text-3xl">{value}</dd>{def && <p className="mt-2 text-xs text-muted">{def.replace(/`/g, "")}</p>}</div>;
}
const LABEL: Record<string, string> = { recommendations_generated: "Recommendations", attributed_scans: "Scans that included you", impressions: "Impressions", product_views: "Product views", saves: "Saves", store_clicks: "Shop clicks", click_through_rate: "Click-through rate" };

export function Analytics({ id }: { id: string }) {
  const [tab, setTab] = useState<Tab>("discovery");
  return (
    <>
      <PageHead title="Analytics" sub="Two separate views. Verified exposure is what appears on screen. Discovery performance is what viewers did with SceneSeen’s recommendations." />
      <Tabs label="Analytics" value={tab} onChange={setTab} tabs={[{ id: "discovery", label: "Discovery performance" }, { id: "exposure", label: "Verified screen exposure" }]} />
      <TabPanel id={tab}>{tab === "discovery" ? <DiscoveryView id={id} /> : <ExposureView id={id} />}</TabPanel>
    </>
  );
}

function DiscoveryView({ id }: { id: string }) {
  const toast = useToast();
  const init = presetRange(30);
  const [f, setF] = useState({ start: init.start, end: init.end, rec_type: "", product_id: "", episode_id: "", category: "" });
  const [opts, setOpts] = useState<{ products: Map<string, string>; episodes: Map<string, string>; categories: Set<string> }>({ products: new Map(), episodes: new Map(), categories: new Set() });
  const query = useMemo(() => ({ start: f.start, end: f.end, rec_type: f.rec_type || undefined, product_id: f.product_id || undefined, episode_id: f.episode_id || undefined, category: f.category || undefined }), [f]);
  const d = useData(async () => {
    const r = await life.discovery(id, query);
    setOpts((o) => ({ products: new Map([...o.products, ...r.top_products.map((p) => [p.product_id, p.title] as const)]), episodes: new Map([...o.episodes, ...r.by_source_content.map((p) => [p.episode_id, p.label] as const)]), categories: new Set([...o.categories, ...r.by_category.map((c) => c.category)]) }));
    return r;
  }, [id, query]);
  const csvQuery = "?" + new URLSearchParams(Object.entries(query).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="grid gap-10">
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Filters" onSubmit={(e) => e.preventDefault()}>
        <Field label="From"><Input type="date" value={f.start} max={f.end} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field label="To"><Input type="date" value={f.end} min={f.start} max={isoDay(new Date())} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        <Field label="Result type"><Select value={f.rec_type} onChange={(e) => setF({ ...f, rec_type: e.target.value })}><option value="">Exact and Similar</option><option value="exact">Exact only</option><option value="similar">Similar only</option></Select></Field>
        <Field label="Product"><Select value={f.product_id} onChange={(e) => setF({ ...f, product_id: e.target.value })}><option value="">All products</option>{[...opts.products].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">All categories</option>{[...opts.categories].map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
        <Field label="Source content"><Select value={f.episode_id} onChange={(e) => setF({ ...f, episode_id: e.target.value })}><option value="">All shows and episodes</option>{[...opts.episodes].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
          {[7, 30, 90].map((n) => <Button key={n} variant="secondary" size="sm" onClick={() => { const r = presetRange(n); setF({ ...f, start: r.start, end: r.end }); }}>Last {n} days</Button>)}
          <Button variant="secondary" size="sm" onClick={() => void life.discoveryCsv(id, csvQuery).catch((e) => toast.error(e))}><Download aria-hidden className="size-4" />Download CSV</Button>
        </div>
      </form>
      <Gate {...d} retry={d.reload}>{(r) => <DiscoveryBody r={r} />}</Gate>
    </div>
  );
}

function DiscoveryBody({ r }: { r: Discovery }) {
  const t = r.totals;
  const none = t.recommendations_generated === 0 && t.impressions === 0 && t.product_views === 0 && t.store_clicks === 0;
  return (
    <div className="grid gap-12">
      {none && <NoItems title="No activity in this period">Nothing was recorded for these filters. Widen the period, or clear a filter. Numbers appear once viewers scan scenes that include your products.</NoItems>}
      <section aria-labelledby="dm-h"><h2 id="dm-h" className="mb-4 text-[13px] font-medium text-muted">Totals</h2>
        <dl className="grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
          {(["recommendations_generated", "attributed_scans", "impressions", "product_views", "saves", "store_clicks", "click_through_rate"] as const).map((k) => <Metric key={k} label={LABEL[k]} value={k === "click_through_rate" ? pct(t[k]) : num(t[k])} def={r.definitions[k]} />)}
          <Metric label="Saves, net of unsaves" value={num(t.saves_net)} def="Saves minus unsaves in the same period." />
        </dl>
      </section>
      <Panel bare title="Exact and Similar, counted apart" className="border-t border-hair pt-8">
        <p className="mb-3 max-w-prose text-xs text-muted">{r.definitions.exact_vs_similar}</p>
        <div className="w-scroll" tabIndex={0} role="region" aria-label="Exact and Similar"><table className="w-table"><caption className="sr-only">Exact and Similar</caption><thead><tr><th scope="col">Type</th><th scope="col" className="num">Recommendations</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Clicks</th><th scope="col" className="num">Click-through rate</th></tr></thead>
          <tbody>{(["exact", "similar"] as const).map((k) => { const v: Rate = r.exact_vs_similar[k]; return <tr key={k}><th scope="row" className="font-normal">{k === "exact" ? "Exact" : "Similar"}</th><td className="num">{fmtInt(v.recommendations)}</td><td className="num">{fmtInt(v.impressions)}</td><td className="num">{fmtInt(v.clicks)}</td><td className="num">{pct(v.click_through_rate)}</td></tr>; })}</tbody></table></div>
      </Panel>
      <Panel bare title="Top products" className="border-t border-hair pt-8">
        {r.top_products.length === 0 ? <p className="text-sm text-muted">No product activity yet.</p> : <div className="w-scroll" tabIndex={0} role="region" aria-label="Top products"><table className="w-table"><caption className="sr-only">Top products</caption><thead><tr><th scope="col">Product</th><th scope="col" className="num">Recommended</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Views</th><th scope="col" className="num">Saves</th><th scope="col" className="num">Clicks</th><th scope="col" className="num">Click-through</th></tr></thead>
          <tbody>{r.top_products.map((p) => <tr key={p.product_id}><th scope="row" className="font-normal [overflow-wrap:anywhere]">{p.title}</th><td className="num">{fmtInt(p.recommendations)}</td><td className="num">{fmtInt(p.impressions)}</td><td className="num">{fmtInt(p.views)}</td><td className="num">{fmtInt(p.saves)}</td><td className="num">{fmtInt(p.clicks)}</td><td className="num">{pct(p.click_through_rate)}</td></tr>)}</tbody></table></div>}
      </Panel>
      <div className="grid gap-x-12 gap-y-10 border-t border-hair pt-8 xl:grid-cols-2">
        <Panel bare title="Category demand">{r.by_category.length === 0 ? <p className="text-sm text-muted">No data.</p> : <div className="w-scroll" tabIndex={0} role="region" aria-label="By category"><table className="w-table"><caption className="sr-only">Category demand</caption><thead><tr><th scope="col">Category</th><th scope="col" className="num">Recommended</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Clicks</th></tr></thead><tbody>{r.by_category.map((c) => <tr key={c.category}><th scope="row" className="font-normal">{c.category}</th><td className="num">{fmtInt(c.recommendations)}</td><td className="num">{fmtInt(c.impressions)}</td><td className="num">{fmtInt(c.clicks)}</td></tr>)}</tbody></table></div>}</Panel>
        <Panel bare title="Source content">{r.by_source_content.length === 0 ? <p className="text-sm text-muted">No data.</p> : <div className="w-scroll" tabIndex={0} role="region" aria-label="By source content"><table className="w-table"><caption className="sr-only">Source content</caption><thead><tr><th scope="col">Show and episode</th><th scope="col" className="num">Recommended</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Clicks</th></tr></thead><tbody>{r.by_source_content.map((c) => <tr key={c.episode_id}><th scope="row" className="font-normal">{c.label}</th><td className="num">{fmtInt(c.recommendations)}</td><td className="num">{fmtInt(c.impressions)}</td><td className="num">{fmtInt(c.clicks)}</td></tr>)}</tbody></table></div>}</Panel>
      </div>
      <Panel bare title="Trend by day" className="border-t border-hair pt-8">
        {r.trend.length === 0 ? <p className="text-sm text-muted">No days with activity.</p> : <div className="w-scroll max-h-72" tabIndex={0} role="region" aria-label="Trend"><table className="w-table"><caption className="sr-only">Activity per day</caption><thead><tr><th scope="col">Day</th><th scope="col" className="num">Recommended</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Views</th><th scope="col" className="num">Clicks</th></tr></thead><tbody>{r.trend.map((x) => <tr key={x.day}><th scope="row" className="font-normal tabular-nums">{x.day}</th><td className="num">{fmtInt(x.recommendations)}</td><td className="num">{fmtInt(x.impressions)}</td><td className="num">{fmtInt(x.views)}</td><td className="num">{fmtInt(x.clicks)}</td></tr>)}</tbody></table></div>}
      </Panel>
      <Unavailable keys={Object.keys(r.unavailable)} />
    </div>
  );
}

const WHY: Record<string, string> = { purchases: "Purchases happen on your site. SceneSeen records a click, never a sale.", conversion_rate: "Needs purchases, which SceneSeen cannot see.", revenue: "Needs purchases.", audience_reach: "SceneSeen does not count unique viewers.", viewer_identities: "Viewers are never identified to brands." };
function Unavailable({ keys }: { keys: string[] }) {
  if (!keys.length) return null;
  return (
    <section aria-labelledby="un-h" className="border-t border-hair pt-8"><h2 id="un-h" className="mb-3 text-[13px] font-medium text-muted">Not measured</h2>
      <ul className="grid gap-1.5 text-sm">{keys.map((k) => <li key={k}><span className="font-medium">{k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())}</span>: {NA}. <span className="text-muted">{WHY[k] ?? ""}</span></li>)}</ul></section>
  );
}

function ExposureView({ id }: { id: string }) {
  const [f, setF] = useState({ product_id: "", episode_id: "" });
  const [opts, setOpts] = useState<{ products: Map<string, string>; episodes: Map<string, string> }>({ products: new Map(), episodes: new Map() });
  const d = useData(async () => {
    const r = await life.exposure(id, { product_id: f.product_id || undefined, episode_id: f.episode_id || undefined });
    setOpts((o) => ({ products: new Map([...o.products, ...r.appearances.filter((a) => a.product_id).map((a) => [a.product_id!, a.product ?? ""] as const)]), episodes: new Map([...o.episodes, ...r.appearances.map((a) => [a.episode_id, `${a.show} S${a.season} E${a.episode}`] as const)]) }));
    return r;
  }, [id, f.product_id, f.episode_id]);
  return (
    <div className="grid gap-10">
      <form className="grid gap-3 sm:grid-cols-2" aria-label="Filters" onSubmit={(e) => e.preventDefault()}>
        <Field label="Product"><Select value={f.product_id} onChange={(e) => setF({ ...f, product_id: e.target.value })}><option value="">All products</option>{[...opts.products].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Episode"><Select value={f.episode_id} onChange={(e) => setF({ ...f, episode_id: e.target.value })}><option value="">All episodes</option>{[...opts.episodes].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      </form>
      <Gate {...d} retry={d.reload}>{(r) => <ExposureBody r={r} />}</Gate>
    </div>
  );
}

function ExposureBody({ r }: { r: Exposure }) {
  const label = new Map(r.appearances.map((a) => [a.episode_id, `${a.show} S${a.season} E${a.episode}`]));
  return (
    <div className="grid gap-12">
      <p className="max-w-prose text-sm text-muted">{r.note}</p>
      {r.totals.appearances === 0 && <NoItems title="No verified appearances yet">A product appears here after a production identifies it in a published episode and a verifier approves the evidence.</NoItems>}
      <dl className="grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Verified appearances" value={fmtInt(r.totals.appearances)} def={r.definitions.appearances} />
        <Metric label="Observed screen time" value={secs(r.totals.observed_screen_time_seconds)} def={r.definitions.observed_screen_time} />
        <Metric label="Episodes" value={fmtInt(r.totals.episodes)} def="Published episodes with at least one verified appearance." />
        <Metric label="Shows" value={fmtInt(r.totals.shows)} />
      </dl>
      {r.appearances.length > 0 && (
        <Panel bare title="Where your products appear" className="border-t border-hair pt-8"><div className="w-scroll" tabIndex={0} role="region" aria-label="Appearances"><table className="w-table"><caption className="sr-only">Verified appearances</caption><thead><tr><th scope="col">Product</th><th scope="col">Show and episode</th><th scope="col" className="num">Appearances</th><th scope="col" className="num">Observed time</th></tr></thead>
          <tbody>{r.appearances.map((a, i) => <tr key={i}><th scope="row" className="font-normal [overflow-wrap:anywhere]">{a.product ?? "Brand only"}</th><td>{a.show} S{a.season} E{a.episode}</td><td className="num">{fmtInt(a.appearances)}</td><td className="num">{secs(a.seconds)}</td></tr>)}</tbody></table></div></Panel>
      )}
      {r.scene_distribution.length > 0 && (
        <Panel bare title="Scene distribution" className="border-t border-hair pt-8"><div className="w-scroll max-h-72" tabIndex={0} role="region" aria-label="Scenes"><table className="w-table"><caption className="sr-only">Observed time per scene</caption><thead><tr><th scope="col">Episode</th><th scope="col" className="num">Scene</th><th scope="col" className="num">Observed time</th></tr></thead>
          <tbody>{r.scene_distribution.map((s, i) => <tr key={i}><th scope="row" className="font-normal">{label.get(s.episode_id) ?? "Episode"}</th><td className="num">{s.scene}</td><td className="num tc">{timecode(s.seconds)}</td></tr>)}</tbody></table></div></Panel>
      )}
      <Unavailable keys={Object.keys(r.unavailable)} />
    </div>
  );
}
