"use client";
import { useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { life, type Platform as P } from "@/lib/ops/life";
import { useData } from "@/lib/use-data";
import { fmtInt, humanize, presetRange } from "@/lib/work/format";
import { Gate, NoItems, PageHead, Panel } from "../work/kit";

const NA = <span className="text-muted">Not available</span>;
const n = (v: number | null | undefined) => (v === null || v === undefined ? NA : fmtInt(v));
const pct = (v: number | null | undefined) => (v === null || v === undefined ? NA : `${(v * 100).toFixed(1)}%`);
const M = ({ k, v, d }: { k: string; v: React.ReactNode; d?: string }) => <div className="min-w-0"><dt className="text-[13px] text-muted">{k}</dt><dd className="figure mt-2 text-3xl">{v}</dd>{d && <p className="mt-2 text-xs text-muted">{d}</p>}</div>;

export function PlatformAnalytics() {
  const init = presetRange(30);
  const [r, setR] = useState(init);
  const d = useData(() => life.platform({ start: r.start, end: r.end }), [r.start, r.end]);
  return (
    <>
      <PageHead title="Platform analytics" sub="Brands, catalogue health and what viewers did. A number that cannot be known says so; it is never shown as 0." />
      <form className="mb-8 flex flex-wrap items-end gap-3" aria-label="Period" onSubmit={(e) => e.preventDefault()}>
        <div className="w-40"><Field label="From"><Input type="date" value={r.start} max={r.end} onChange={(e) => setR({ ...r, start: e.target.value })} /></Field></div>
        <div className="w-40"><Field label="To"><Input type="date" value={r.end} min={r.start} onChange={(e) => setR({ ...r, end: e.target.value })} /></Field></div>
        {[7, 30, 90].map((x) => <Button key={x} size="sm" variant="secondary" onClick={() => setR(presetRange(x))}>Last {x} days</Button>)}
      </form>
      <Gate {...d} retry={d.reload}>{(p) => <Body p={p} />}</Gate>
    </>
  );
}

function Body({ p }: { p: P }) {
  const v = p.viewers, u = p.unmet_demand;
  return (
    <div className="grid gap-12">
      <section aria-labelledby="pv-h"><h2 id="pv-h" className="mb-4 text-[13px] font-medium text-muted">Viewers</h2>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-8 lg:grid-cols-4">
          <M k="Scans" v={n(v.scans)} /><M k="Scenes recognised" v={n(v.scenes_recognised)} /><M k="Recognition rate" v={pct(v.recognition_rate)} d="Scenes recognised divided by scans. Not available when there were no scans." />
          <M k="Recommendation coverage" v={pct(v.recommendation_coverage)} d="Detected objects that got at least one relevant product." /><M k="Impressions" v={n(v.impressions)} d={p.definitions.impressions} /><M k="Product views" v={n(v.product_views)} d={p.definitions.product_views} />
          <M k="Saves" v={n(v.saves)} /><M k="Shop clicks" v={n(v.store_clicks)} d={p.definitions.store_clicks} />
        </dl></section>
      <Panel bare title="Unmet demand" className="border-t border-hair pt-8">
        <p className="mb-4 max-w-prose text-sm text-muted">{u.meaning}</p>
        <dl className="mb-6 grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-3"><M k="Objects with no relevant match" v={n(u.objects_without_relevant_match)} /><M k="Objects looked up" v={n(u.objects_total)} /></dl>
        {u.by_category.length === 0 ? <p className="text-sm text-muted">No unmatched objects in this period.</p> : <div className="w-scroll" tabIndex={0} role="region" aria-label="Unmet demand by category"><table className="w-table"><caption className="sr-only">Unmet demand by category</caption><thead><tr><th scope="col">Category</th><th scope="col" className="num">Objects with nothing relevant</th></tr></thead><tbody>{u.by_category.map((c) => <tr key={c.category}><th scope="row" className="font-normal">{humanize(c.category)}</th><td className="num">{fmtInt(c.objects)}</td></tr>)}</tbody></table></div>}
      </Panel>
      <div className="grid gap-x-12 gap-y-10 border-t border-hair pt-8 xl:grid-cols-2">
        <Panel bare title="Brands"><dl className="grid grid-cols-2 gap-6"><M k="Brands" v={n(p.brands.total)} /><M k="Verified partners" v={n(p.brands.partner_verified)} d="Set by an administrator with a note. Imported brands are not partners." /></dl>
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">{Object.entries(p.brands.applications_by_status).map(([k, c]) => <li key={k} className="rounded-full border border-hair px-3 py-1">{humanize(k)} <b className="tabular-nums">{c}</b></li>)}</ul></Panel>
        <Panel bare title="Products"><dl className="grid grid-cols-2 gap-6"><M k="Products" v={n(p.products.total)} /><M k="Embedding coverage" v={pct(p.products.embedding_coverage)} d="Products with an image that has a visual-search vector, of those with an image." /></dl>
          <ul className="mt-4 flex flex-wrap gap-2 text-sm">{Object.entries(p.products.by_publication).map(([k, c]) => <li key={k} className="rounded-full border border-hair px-3 py-1">{humanize(k)} <b className="tabular-nums">{c}</b></li>)}</ul>
          <p className="mt-4 text-sm text-muted">Failed imports <b className="text-text">{fmtInt(p.imports.failed_imports)}</b> · failed scraping or sync runs <b className="text-text">{fmtInt(p.imports.failed_runs)}</b></p></Panel>
      </div>
      <div className="grid gap-x-12 gap-y-10 border-t border-hair pt-8 xl:grid-cols-2">
        <Panel bare title="Top brands by shop clicks">{p.top_brands.length === 0 ? <NoItems title="No activity">No shop clicks or impressions in this period.</NoItems> : <div className="w-scroll" tabIndex={0} role="region" aria-label="Top brands"><table className="w-table"><caption className="sr-only">Top brands</caption><thead><tr><th scope="col">Brand</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Clicks</th></tr></thead><tbody>{p.top_brands.map((b) => <tr key={b.brand_id}><th scope="row" className="font-normal">{b.name}</th><td className="num">{fmtInt(b.impressions)}</td><td className="num">{fmtInt(b.clicks)}</td></tr>)}</tbody></table></div>}</Panel>
        <Panel bare title="Top categories">{p.top_categories.length === 0 ? <p className="text-sm text-muted">No activity in this period.</p> : <div className="w-scroll" tabIndex={0} role="region" aria-label="Top categories"><table className="w-table"><caption className="sr-only">Top categories</caption><thead><tr><th scope="col">Category</th><th scope="col" className="num">Recommended</th><th scope="col" className="num">Clicks</th></tr></thead><tbody>{p.top_categories.map((c) => <tr key={c.category}><th scope="row" className="font-normal">{humanize(c.category)}</th><td className="num">{fmtInt(c.recommendations)}</td><td className="num">{fmtInt(c.clicks)}</td></tr>)}</tbody></table></div>}</Panel>
      </div>
      <p className="border-t border-hair pt-6 text-xs text-muted">Not measured: {Object.keys(p.unavailable).map((k) => humanize(k)).join(", ")}. SceneSeen records clicks, never purchases.</p>
    </div>
  );
}
