"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download, Play } from "lucide-react";
import type { BrandReport, Counts } from "@sceneseen/api-client";
import { Button, Field, Input, Select, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useToast } from "@/lib/work/context";
import { ctrLabel, fillDays, fmtCtr, fmtInt, fmtSeconds, humanize, plural, presetRange, rangeValid, type Preset } from "@/lib/work/format";
import { deltaOf, deltaPoints, previousRange, splitOf, type Delta } from "@/lib/work/insight";
import { download } from "@/lib/work/io";
import { LineChart } from "../chart";
import { Gate, NoItems, Panel, Stat } from "../kit";

const UNAVAILABLE: Record<string, string> = { audience_reach: "SceneSeen has no broadcast or streaming audience data.", sales: "SceneSeen does not receive order data from shops, so a click is never counted as a sale.", viewer_demographics: "Viewers are not profiled, so age, gender or location are not available." };
type Metric = "impressions" | "views" | "clicks";
const METRICS: { id: Metric; label: string }[] = [{ id: "impressions", label: "Impressions" }, { id: "views", label: "Product views" }, { id: "clicks", label: "Store clicks" }];
const scansOf = (c: Counts) => c.scan + c.qr_scan;
const hasActivity = (c: Counts) => c.impression + c.product_view + c.store_click + c.save + c.scan + c.qr_scan > 0;
const pill = (on: boolean) => cx("min-h-11 rounded-full border px-4 text-sm transition-colors duration-150", on ? "border-gold bg-gold-deep font-medium text-gold" : "border-hair text-muted hover:border-muted hover:text-text");
interface Opt { id: string; name: string }

export function Report({ id }: { id: string }) {
  const [preset, setPreset] = useState<Preset>("30");
  const [custom, setCustom] = useState(presetRange(30));
  const [episode, setEpisode] = useState("");
  const [product, setProduct] = useState("");
  const range = useMemo(() => (preset === "custom" ? custom : presetRange(Number(preset))), [preset, custom]);
  const ok = rangeValid(range.start, range.end);
  const filt = { episode_id: episode || undefined, product_id: product || undefined };
  const brand = useData(() => api.brand.get(id), [id]);
  const d = useData(() => (ok ? api.brand.report(id, { ...range, ...filt }) : Promise.resolve(null)), [id, range.start, range.end, ok, episode, product]);
  const prevRange = useMemo(() => (ok ? previousRange(range.start, range.end) : null), [ok, range.start, range.end]);
  const prev = useData(() => (prevRange ? api.brand.report(id, { ...prevRange, ...filt }).catch(() => null) : Promise.resolve(null)), [id, prevRange?.start, prevRange?.end, episode, product]);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Filter choices accumulate from every report seen, so narrowing a filter never removes the way back.
  const [eps, setEps] = useState<Opt[]>([]);
  const [prods, setProds] = useState<Opt[]>([]);
  useEffect(() => {
    const r = d.data;
    if (!r) return;
    const merge = (cur: Opt[], add: Opt[]) => { const m = new Map(cur.map((o) => [o.id, o])); add.forEach((o) => m.set(o.id, o)); return m.size === cur.length ? cur : [...m.values()]; };
    setEps((c) => merge(c, r.episodes.map((e) => ({ id: e.episode_id, name: `${e.show}, S${e.season} E${e.episode}` }))));
    setProds((c) => merge(c, r.products.map((p) => ({ id: p.product_id, name: p.title }))));
  }, [d.data]);
  const name = brand.data?.name;
  return (
    <>
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[1.5rem] font-semibold tracking-tight sm:text-3xl">Engagement{name && <span className="font-normal text-muted"> · {name}</span>}</h1>
        <div className="flex flex-wrap items-center gap-2"><Link href={`/business/${id}/analytics`} className="inline-flex min-h-11 items-center rounded-full border border-hair px-4 text-sm text-muted transition-colors hover:text-text">Detailed analytics</Link><Button variant="secondary" size="sm" busy={busy} disabled={!ok} onClick={async () => { setBusy(true); try { await download(api.brand.reportCsvPath(id, { ...range, ...filt }), `sceneseen-report-${range.start}-${range.end}.csv`); } catch (e) { toast.error(e); } finally { setBusy(false); } }}><Download aria-hidden className="size-4" />Download CSV</Button></div>
      </header>
      <div className="mb-10 flex flex-wrap items-end gap-x-3 gap-y-3">
        <fieldset className="flex flex-wrap items-center gap-2"><legend className="sr-only">Date range</legend>
          {([["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["custom", "Custom"]] as [Preset, string][]).map(([p, l]) => <button key={p} type="button" aria-pressed={preset === p} onClick={() => setPreset(p)} className={pill(preset === p)}>{l}</button>)}
        </fieldset>
        {preset === "custom" && <><div className="w-40"><Field label="From"><Input type="date" value={custom.start} max={custom.end} onChange={(e) => setCustom({ ...custom, start: e.target.value })} /></Field></div><div className="w-40"><Field label="To" error={ok ? null : "Choose a start before the end."}><Input type="date" value={custom.end} min={custom.start} onChange={(e) => setCustom({ ...custom, end: e.target.value })} /></Field></div></>}
        <div className="w-full min-w-44 sm:w-56"><Select aria-label="Episode" value={episode} onChange={(e) => setEpisode(e.target.value)}><option value="">All episodes</option>{eps.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></div>
        <div className="w-full min-w-44 sm:w-56"><Select aria-label="Product" value={product} onChange={(e) => setProduct(e.target.value)}><option value="">All products</option>{prods.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></div>
      </div>
      {!ok ? <p role="alert">Choose a valid range to see the report.</p> : <Gate {...d} retry={d.reload}>{(r) => <Body id={id} r={r} prev={prev.data} days={range} onEpisode={(e) => setEpisode(e)} />}</Gate>}
    </>
  );
}

function Change({ d, vs, unit = "%" }: { d: Delta | null; vs: string; unit?: string }) {
  if (!d) return null;
  return <p className={cx("mt-2 text-sm font-semibold tabular-nums", d.dir === "up" ? "text-go" : "text-stop")}><span aria-hidden>{d.dir === "up" ? "▲" : "▼"} {d.pct}{unit === "%" ? "%" : ` ${unit}`}</span><span className="sr-only">{d.dir === "up" ? "Up" : "Down"} {d.pct} {unit === "%" ? "percent" : unit}</span> <span className="font-normal text-muted">vs {vs}</span></p>;
}

function Body({ id, r, prev, days: range, onEpisode }: { id: string; r: BrandReport; prev: BrandReport | null; days: { start: string; end: string }; onEpisode: (id: string) => void }) {
  const [metric, setMetric] = useState<Metric>("impressions");
  const days = useMemo(() => fillDays(r.start, new Date(Date.parse(r.end) - 1).toISOString(), r.daily, (date) => ({ date, impressions: 0, views: 0, clicks: 0 })), [r]);
  const m = METRICS.find((x) => x.id === metric)!;
  const active = days.filter((x) => x.impressions + x.views + x.clicks > 0);
  const thin = active.length < 7;
  const split = splitOf(r.engagement_exact, r.engagement_similar);
  const n = days.length;
  const vs = `previous ${plural(n, "day")}`;
  const e = r.engagement, pe = prev?.engagement;
  const byClicks = r.products.some((p) => p.store_click > 0);
  const ranked = [...r.products].sort((a, b) => (byClicks ? b.store_click - a.store_click : 0) || b.impression - a.impression).slice(0, 5);
  const epRows = [...r.episodes].sort((a, b) => scansOf(b) - scansOf(a) || b.impression - a.impression).slice(0, 5).map((x) => ({ x, sec: r.observed_screen_time.filter((s) => s.episode_id === x.episode_id).reduce((a, s) => a + s.seconds, 0) }));
  const empty = !hasActivity(e);
  return (
    <div className="grid gap-12">
      {r.demo && <p className="-mb-6 text-sm text-muted">Demo data: created by testing, not real viewers.</p>}
      {empty ? (
        <NoItems title="No activity in this period" action={<div className="flex flex-wrap gap-2"><Link href={`/business/${id}/placements`} className="inline-flex min-h-11 items-center rounded-full bg-gold px-5 font-semibold text-gold-ink">See placements</Link><Link href={`/business/${id}/products`} className="inline-flex min-h-11 items-center rounded-full border border-hair px-5 text-sm">Open products</Link></div>}>
          Numbers start when a viewer scans an episode or opens one of your products. A product shows up once a production identifies it and the episode is published. Try a longer range, or clear the episode and product filters.</NoItems>
      ) : (
        <div className="grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="grid min-w-0 content-start gap-10">
            <section aria-label="Key numbers" className="grid grid-cols-2 gap-x-8 gap-y-8 sm:grid-cols-3">
              <div><Stat size="lg" label="Scans of episodes" value={fmtInt(scansOf(e))} /><Change d={pe ? deltaOf(scansOf(e), scansOf(pe)) : null} vs={vs} /></div>
              <div><Stat size="lg" label="Store clicks" value={fmtInt(e.store_click)} /><Change d={pe ? deltaOf(e.store_click, pe.store_click) : null} vs={vs} /></div>
              <div className="col-span-2 sm:col-span-1"><Stat size="lg" label="Click-through rate" value={ctrLabel(e) === "No clicks yet" ? <span className="text-2xl font-medium tracking-normal text-muted">No clicks yet</span> : ctrLabel(e)} hint={e.impression === 0 ? "No impressions in this period" : undefined} /><Change d={pe ? deltaPoints(e.click_through_rate, pe.click_through_rate) : null} vs={vs} unit="pts" /></div>
            </section>
            {thin ? (
              <section aria-labelledby="thin-h" className="grid gap-4">
                <div><h2 id="thin-h" className="text-xl font-semibold tracking-tight">Too few days for a trend</h2><p className="mt-1 text-sm text-muted">{active.length === 1 ? "Only one day has" : `Only ${active.length} days have`} activity so far. A trend needs at least 7 days; until then, here is each day.</p></div>
                <div className="w-scroll" tabIndex={0} role="region" aria-label="Activity per day"><table className="w-table"><caption className="sr-only">Activity per day</caption><thead><tr><th scope="col">Day</th><th scope="col" className="num">Impressions</th><th scope="col" className="num">Product views</th><th scope="col" className="num">Store clicks</th></tr></thead>
                  <tbody>{active.map((x) => <tr key={x.date}><th scope="row" className="font-normal tabular-nums">{x.date}</th><td className="num">{fmtInt(x.impressions)}</td><td className="num">{fmtInt(x.views)}</td><td className="num">{fmtInt(x.clicks)}</td></tr>)}</tbody></table></div>
                {r.markers.length > 0 && <p className="text-sm text-muted">{r.markers.map((mk) => `${mk.label}, ${mk.date.slice(0, 10)}`).join(" · ")}</p>}
              </section>
            ) : (
                          <Panel bare title={m.label} actions={<div role="group" aria-label="Metric" className="flex flex-wrap gap-1.5">{METRICS.map((x) => <button key={x.id} type="button" aria-pressed={metric === x.id} onClick={() => setMetric(x.id)} className={pill(metric === x.id)}>{x.label}</button>)}</div>}>
              <LineChart tall points={days.map((x) => ({ label: x.date, value: x[metric] }))} series={m.label} unit={m.label.toLowerCase()} markers={r.markers} />
            </Panel>
            )}
          </div>
          <aside className="grid min-w-0 content-start gap-8">
            <Panel bare title="Exact vs similar">
              {split ? (
                <div className="grid gap-3">
                  <div role="img" aria-label={`Exact ${split.exactPct} percent, similar ${100 - split.exactPct} percent, by ${split.basis}`} className="flex h-3 gap-0.5 overflow-hidden rounded-lg">
                    {split.exact > 0 && <div className="bg-gold" style={{ width: `${split.exactPct}%` }} />}{split.similar > 0 && <div className="bg-teal" style={{ width: `${100 - split.exactPct}%` }} />}
                  </div>
                  <div className="flex justify-between text-sm tabular-nums"><span><span className="text-gold">Exact</span> {fmtInt(split.exact)}</span><span><span className="text-teal">Similar</span> {fmtInt(split.similar)}</span></div>
                  <p className="text-xs text-muted">Share of {split.basis}</p>
                </div>
              ) : <p className="text-sm text-muted">–<span className="sr-only"> No exact or similar activity yet.</span> No exact or similar activity in this period.</p>}
            </Panel>
            <Panel bare className="border-t border-hair pt-6" title={byClicks ? "Products by store clicks" : "Products by impressions"}>
              {ranked.length === 0 ? <p className="text-sm text-muted">No product has activity in this period.</p> : (
                <ol className="grid gap-1">{ranked.map((p, i) => (
                  <li key={p.product_id}><Link href={`/business/${id}/products/${p.product_id}`} className={cx("grid min-h-11 grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-[14px] px-3 text-[15px] transition-colors duration-150", i === 0 ? "bg-gold-deep text-gold" : "hover:bg-text/[.05]")}>
                    <span className="tabular-nums text-muted">{i + 1}</span><span className="truncate">{p.title}</span><span className="tabular-nums">{fmtInt(byClicks ? p.store_click : p.impression)}</span></Link></li>
                ))}</ol>
              )}
            </Panel>
            <Panel bare className="border-t border-hair pt-6" title="Episodes driving engagement">
              {epRows.length === 0 ? <p className="text-sm text-muted">No episode has activity in this period.</p> : (
                <ul className="grid gap-1">{epRows.map(({ x, sec }, i) => { const sc = scansOf(x); return (
                  <li key={x.episode_id}><button type="button" onClick={() => onEpisode(x.episode_id)} title="Show only this episode" className={cx("grid min-h-11 w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-3 rounded-[14px] px-3 py-2 text-left text-[15px] transition-colors duration-150", i === 0 ? "bg-gold-deep text-gold" : "hover:bg-text/[.05]")}>
                    <Play aria-hidden className={cx("mt-1 size-3.5 fill-current", i === 0 ? "" : "text-muted")} /><span className="min-w-0"><span className="block [overflow-wrap:anywhere]">{x.show} · S{x.season} E{x.episode}</span>{sec > 0 && <span className="tc block text-xs text-muted">on screen up to {fmtSeconds(sec)}</span>}</span><span className="tabular-nums">{sc > 0 ? plural(sc, "scan") : `${fmtInt(x.impression)} views`}</span></button></li>); })}</ul>
              )}
            </Panel>
          </aside>
        </div>
      )}
      {!empty && (
        <dl className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
          {([["Impressions", e.impression], ["Product views", e.product_view], ["Saves", e.save]] as [string, number][]).map(([k, v]) => <div key={k} className="flex items-baseline gap-2"><dt className="text-muted">{k}</dt><dd className="tabular-nums font-medium">{fmtInt(v)}</dd></div>)}
        </dl>
      )}
      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="obs-h" className="grid content-start gap-3">
          <div className="flex flex-wrap items-center gap-3"><h2 id="obs-h" className="text-[13px] font-medium text-muted">Observed screen time</h2><span className="rounded-full border border-dashed border-muted/60 px-3 py-0.5 text-xs">Observed, upper bound</span></div>
          <p className="max-w-prose text-sm text-muted">{r.definitions.screen_time ?? "Total length of the shots where the verified product was detected."}</p>
          {r.observed_screen_time.length === 0 ? <p className="text-sm text-muted">No verified product of yours has been observed in a published episode yet.</p> : (
            <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><thead><tr><th scope="col">Product</th><th scope="col">Episode</th><th scope="col" className="num">At most</th><th scope="col" className="num">Appearances</th></tr></thead>
              <tbody>{r.observed_screen_time.map((s, i) => <tr key={i}><td>{s.product ?? "Brand only"}</td><td>{s.show}, S{s.season} E{s.episode}</td><td className="num">{fmtSeconds(s.seconds)}</td><td className="num">{s.appearances}</td></tr>)}</tbody></table></div>
          )}
        </section>
        <div className="grid content-start gap-8">
          <section aria-labelledby="ins-h"><h2 id="ins-h" className="mb-3 text-[13px] font-medium text-muted">Insights</h2>
            {r.insights.length === 0 ? <p className="text-sm text-muted">No insights for this period.</p> : <ul className="flex flex-wrap gap-2">{r.insights.map((i) => <li key={i} className="rounded-[18px] border border-gold/45 bg-gold/[.12] px-4 py-2.5 text-sm font-medium">{i}</li>)}</ul>}</section>
          <section aria-labelledby="un-h" className="rounded-[22px] border border-dashed border-muted/50 p-5">
            <h2 id="un-h" className="text-[13px] font-medium text-muted">Unavailable</h2>
            <dl className="mt-3 grid gap-3 text-sm">{r.unavailable.map((u) => <div key={u}><dt className="font-medium">{humanize(u)}</dt><dd className="mt-0.5 text-muted">{(r.definitions[u] ?? UNAVAILABLE[u] ?? "This is not measured by SceneSeen.").replace(/^Unavailable:\s*/, "")}</dd></div>)}</dl>
          </section>
        </div>
      </div>
      <details className="group rounded-[22px] border border-hair">
        <summary className="flex min-h-12 items-center px-5 text-sm font-medium transition-colors duration-150 hover:text-gold">All numbers by product, episode and kind of match</summary>
        <div className="grid gap-8 p-5 pt-0 xl:grid-cols-2">
          <div><h3 className="mb-2 text-[13px] text-muted">Products</h3><SortTable rows={r.products.map((p) => ({ key: p.product_id, name: p.title, c: p }))} first="Product" /></div>
          <div><h3 className="mb-2 text-[13px] text-muted">Episodes</h3><SortTable rows={r.episodes.map((x) => ({ key: x.episode_id, name: `${x.show}, S${x.season} E${x.episode}`, c: x }))} first="Episode" /></div>
          <div className="xl:col-span-2"><h3 className="mb-2 text-[13px] text-muted">Exact: a verified product. Similar: looks alike.</h3>
            <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Engagement by kind of match</caption><thead><tr><th scope="col">Measure</th><th scope="col" className="num">Exact</th><th scope="col" className="num">Similar</th></tr></thead>
              <tbody>{([["Impressions", "impression"], ["Product views", "product_view"], ["Store clicks", "store_click"], ["Saves", "save"], ["Click-through rate", "click_through_rate"]] as [string, keyof Counts][]).map(([l, k]) => <tr key={k}><th scope="row" className="font-normal">{l}</th><td className="num">{k === "click_through_rate" ? ctrLabel(r.engagement_exact) : fmtInt(r.engagement_exact[k])}</td><td className="num">{k === "click_through_rate" ? ctrLabel(r.engagement_similar) : fmtInt(r.engagement_similar[k])}</td></tr>)}</tbody></table></div></div>
        </div>
      </details>
      <p className="-mt-6 text-xs text-muted">Days with no recorded events count as 0. {range.start} to {range.end}.</p>
    </div>
  );
}

type Row = { key: string; name: string; c: Counts };
type SortKey = "name" | "impression" | "product_view" | "store_click" | "click_through_rate";
function SortTable({ rows, first }: { rows: Row[]; first: string }) {
  const [k, setK] = useState<SortKey>("impression");
  const [dir, setDir] = useState<1 | -1>(-1);
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    if (k === "name") return dir * a.name.localeCompare(b.name);
    const x = a.c[k], y = b.c[k];
    if (x === null && y === null) return 0;
    if (x === null) return 1;          // dashes sink to the bottom either way
    if (y === null) return -1;
    return dir * (x - y);
  }), [rows, k, dir]);
  if (rows.length === 0) return <p className="text-sm text-muted">Nothing recorded in this period.</p>;
  const th = (key: SortKey, label: string, num = true) => (
    <th scope="col" className={num ? "num" : ""} aria-sort={k === key ? (dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => { if (k === key) setDir((x) => (x === 1 ? -1 : 1)); else { setK(key); setDir(key === "name" ? 1 : -1); } }} className="inline-flex min-h-9 items-center gap-1 font-medium">{label}{k === key && (dir === 1 ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />)}</button>
    </th>
  );
  return (
    <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><thead><tr>{th("name", first, false)}{th("impression", "Impressions")}{th("product_view", "Views")}{th("store_click", "Clicks")}{th("click_through_rate", "CTR")}</tr></thead>
      <tbody>{sorted.map((r) => <tr key={r.key}><td className="[overflow-wrap:anywhere]">{r.name}</td><td className="num">{fmtInt(r.c.impression)}</td><td className="num">{fmtInt(r.c.product_view)}</td><td className="num">{fmtInt(r.c.store_click)}</td><td className="num">{ctrLabel(r.c)}</td></tr>)}</tbody></table></div>
  );
}
