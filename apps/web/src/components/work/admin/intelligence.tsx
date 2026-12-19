"use client";
import { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { Button, ErrorNote, Field, Input, Select, cx } from "@/components/ui";
import { rest, OpsError } from "@/lib/ops/http";
import { fmtInt } from "@/lib/work/format";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { opportunities, quality, rate, type SharedProduct, type SharedReport, type SharedTotals } from "@/lib/work/intelligence";
import { Badge, Modal, PageHead, Pager, Panel, SearchBox } from "../kit";

const initial = { brand_id: "", category: "", start: "", end: "" };
const products = { q: "", sort: "generated", missing: false, offset: 0 };
const sorts = { generated: "Most generated", no: "Most negative ratings", missing: "Photo gaps first", clicks: "Most clicks", saves: "Most saved", title: "Product name" };
type Scope = typeof initial;
type Filters = typeof products;

function useReport(scope: Scope, filters: Filters, invalid: boolean) {
  const [version, bump] = useState(0);
  const [result, setResult] = useState<{ scope: Scope; filters: Filters; data: SharedReport }>();
  const [error, fail] = useState<Error | null>(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    if (invalid) return;
    let current: AbortController | undefined;
    let timer: number;
    async function load() {
      if (document.hidden || current) return;
      current = new AbortController();
      const controller = current;
      const timeout = window.setTimeout(() => controller.abort(), 45000);
      setBusy(true);
      fail(null);
      try {
        const data = await rest<SharedReport>("GET", "/shared/insights", { query: { ...scope, ...filters, limit: PAGE }, signal: controller.signal });
        if (current) setResult({ scope, filters, data });
      } catch (e) {
        if (!current) return;
        setResult(undefined);
        fail(controller.signal.aborted ? new Error("The shared catalogue took too long to respond.") :
          e instanceof OpsError && [401,403,404,503].includes(e.status) ? new Error("Shared reports require an authorised administrator and a configured mobile data connection.") : e as Error);
      } finally {
        clearTimeout(timeout);
        if (current) {
          current = undefined;
          setBusy(false);
          timer = window.setTimeout(load, 60000);
        }
      }
    }
    function visible() {
      clearTimeout(timer);
      void load();
    }
    void load();
    document.addEventListener("visibilitychange", visible);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      clearTimeout(timer);
      current?.abort();
      current = undefined;
    };
  }, [scope, filters, invalid, version]);
  const data = !invalid && result?.scope === scope ? result.data : undefined;
  return { busy, error, options: result?.data, data, page: result?.filters === filters ? data : undefined, refresh: () => bump(v => v + 1) };
}

function Feedback({ row }: { row: Pick<SharedTotals, "yes" | "mid" | "no"> }) {
  const q = quality(row);
  if (!q.total) return <span className="text-xs text-muted">No ratings</span>;
  return <div className="min-w-28">
    <div className="flex h-2 overflow-hidden rounded-sm bg-hair" aria-hidden>
      <span className="bg-teal" style={{ flex: row.yes }} />
      <span className="bg-gold" style={{ flex: row.mid }} />
      <span className="bg-stop" style={{ flex: row.no }} />
    </div>
    <p className="mt-1 flex gap-2 font-mono text-xs tabular-nums" title={q.positive + " positive · " + q.negative + " negative"}>
      <span className="text-teal"><span className="sr-only">Positive </span>+{fmtInt(row.yes)}</span>
      <span className="text-gold"><span className="sr-only">Intermediate </span>~{fmtInt(row.mid)}</span>
      <span className="text-stop"><span className="sr-only">Negative </span>−{fmtInt(row.no)}</span>
    </p>
  </div>;
}

const measures = { scans: "Scans", generated: "Generated", clicks: "Shop clicks", yes: "Positive", mid: "Intermediate", no: "Negative" };
function Activity({ daily, select }: { daily: SharedReport["daily"]; select: (date: string) => void }) {
  const [metric, setMetric] = useState<keyof typeof measures>("scans");
  const max = Math.max(1, ...daily.map(x => x[metric]));
  return <Panel title="Daily activity" actions={<Select aria-label="Chart measure" value={metric} onChange={e => setMetric(e.target.value as keyof typeof measures)}>{Object.entries(measures).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</Select>}>
    <p className="mb-3 text-xs text-muted">Active dates in UTC. Select a day to filter the report.</p>
    {!daily.length && <p>No activity recorded for this selection.</p>}
    <div className="max-h-72 overflow-y-auto">
      {daily.map(row => <button key={row.date} type="button" onClick={() => select(row.date)} className="grid min-h-11 w-full grid-cols-[auto_1fr_auto] items-center gap-3 border-t border-hair py-2 text-left text-xs hover:bg-raised sm:grid-cols-[auto_1fr_4rem_9rem]">
        <span className="font-mono">{row.date}</span>
        <span className="h-3 bg-raised"><span className="block h-full bg-gold" style={{ width: (100 * row[metric] / max) + "%" }}/></span>
        <span className="text-right font-mono">{fmtInt(row[metric])}</span>
        <span className="hidden text-right text-muted sm:block">{quality(row).positive} positive</span>
      </button>)}
    </div>
  </Panel>;
}

function Breakdown({ data, scope, select }: { data: SharedReport; scope: Scope; select: (v: Partial<Scope>) => void }) {
  const [group, setGroup] = useState<"brand" | "category">("category");
  const [order, setOrder] = useState<"generated" | "no" | "missing" | "clicks" | "saves">("generated");
  const byBrand = group === "brand" && !scope.brand_id;
  const rows = byBrand
    ? data.brands.map(x => ({ ...x, name: x.name, apply: { brand_id: x.id } }))
    : data.categories.map(x => ({ ...x, name: x.category, apply: { category: x.category } }));
  rows.sort((a,b) => b[order] - a[order]);
  return <Panel title={byBrand ? "Compare brands" : "Compare categories"} className="min-w-0" actions={<div className="flex flex-wrap gap-2">
    {!scope.brand_id && <Select className="!w-auto" aria-label="Group by" value={group} onChange={e => setGroup(e.target.value as typeof group)}><option value="category">Categories</option><option value="brand">Brands</option></Select>}
    <Select className="!w-auto" aria-label="Rank by" value={order} onChange={e => setOrder(e.target.value as typeof order)}>{Object.entries(sorts).filter(([k]) => k !== "title").map(([k,v]) => <option key={k} value={k}>{v}</option>)}</Select>
  </div>}>
    <p className="mb-3 text-xs text-muted">Select a name to filter. Feedback shows positive (+), intermediate (~) and negative (−) votes.</p>
    <div className="w-scroll max-h-96" tabIndex={0} role="region" aria-label="Performance comparison">
      <table className="w-table"><thead><tr><th>{byBrand ? "Brand" : "Category"}</th><th>Generated</th><th>Feedback</th><th>Clicks</th><th>Saved</th><th>Indexed / total</th><th>Missing</th></tr></thead>
        <tbody>{rows.map(row => <tr key={JSON.stringify(row.apply)}>
          <th scope="row"><button type="button" className="min-h-10 text-left text-gold hover:underline" onClick={() => select(row.apply)}>{row.name}</button></th>
          <td>{fmtInt(row.generated)}</td><td><Feedback row={row} /></td><td>{fmtInt(row.clicks)}</td><td>{fmtInt(row.saves)}</td>
          <td>{fmtInt(row.indexed)} / {fmtInt(row.products)}</td><td>{fmtInt(row.missing)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p>No matching records.</p>}
  </Panel>;
}

function ProductCheck({ item, brand, close }: { item: SharedProduct; brand?: string; close: () => void }) {
  return <Modal open title="Product check" onClose={close}>
    <div className="grid gap-2 [overflow-wrap:anywhere]">
      {item.image_url?.startsWith("https://cdn.shopify.com/") && <img className="h-44 w-full rounded-lg object-contain" src={item.image_url+(item.image_url.includes("?")?"&":"?")+"width=420"} referrerPolicy="no-referrer" alt={item.title} />}
      <h3 className="text-xl">{item.title}</h3>
      <p className="text-sm text-muted">{brand} · {item.category} · {item.colour || "Colour unavailable"}</p>
      <code className="text-xs text-muted">{item.id}</code>
      <p>{item.photos ? fmtInt(item.photos) + " indexed photos" : "No photo embeddings. Check the source image and indexing job."}</p>
      <p className="text-sm">{fmtInt(item.generated)} generated · {fmtInt(item.clicks)} clicks · {fmtInt(item.saves)} saved</p>
      <Feedback row={item} />
      {quality(item).review && <p className="text-sm text-gold">Review the product type, colour and reference photos. At least half of five or more votes were negative.</p>}
      {([["Product", item.product_url], ["Photo", item.image_url]] as const).map(([label,url]) => url?.startsWith("https://") ?
        <a key={label} className="py-2 text-teal underline" href={url} target="_blank" rel="noopener noreferrer">{label} ↗</a> :
        <span key={label} className="text-sm text-muted">{label} link unavailable</span>)}
    </div>
  </Modal>;
}

function Summary({ data, scope, check }: { data: SharedReport; scope: Scope; check: (category: string, sort: string) => void }) {
  const t = data.totals;
  const { gap, review, intent } = opportunities(data.categories);
  const focused = !!(scope.category || scope.brand_id);
  return <>
    <dl className="grid grid-cols-2 divide-x divide-hair border-y border-hair py-4 sm:grid-cols-4">
      {[[focused ? "Scans with matches" : "Stored scans", t.scans], ["Generated", t.generated], ["Shop clicks", t.clicks], ["Ratings", t.ratings]].map(([name,value]) => <div key={name} className="px-3 py-2">
        <dt className="text-xs text-muted">{name}</dt><dd className="figure mt-1 text-3xl">{fmtInt(Number(value))}</dd>
      </div>)}
    </dl>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="grid min-w-0 gap-4">
        <Activity daily={data.daily} select={date => check(date, "date")} />
        <Panel title="Matching feedback">
          <Feedback row={t} />
          <p className="mt-3 text-sm">{t.ratings ? quality(t).positive + " positive · " + quality(t).negative + " negative" : "Waiting for viewer ratings"}</p>
          <p className="mt-2 text-xs text-muted">Positive (+), intermediate (~) and negative (−) votes reflect subjective feedback. Multiple votes may come from one person. Accuracy has not been independently measured.</p>
        </Panel>
      </div>
      <div className="grid min-w-0 gap-4">
        <Panel title="Priorities">
          <div className="grid divide-y divide-hair text-sm">
            {review && <button className="py-3 text-left hover:text-gold" onClick={() => check(review.category, "no")}>Review {review.category} → <span className="block text-muted">{review.no} of {review.ratings} votes were negative.</span></button>}
            {gap && <button className="py-3 text-left hover:text-gold" onClick={() => check(gap.category, "missing")}>Check {gap.category} photos → <span className="block text-muted">{gap.missing} products without an indexed photo.</span></button>}
            {intent && <button className="py-3 text-left hover:text-gold" onClick={() => check(intent.category, "clicks")}>Inspect {intent.category} → <span className="block text-muted">Most shop clicks ({intent.clicks}). Check stock and links.</span></button>}
            {!intent && !review && !gap && <p>No priorities meet the thresholds.</p>}
          </div>
          <details className="mt-3 text-xs text-muted"><summary className="cursor-pointer">How priorities work</summary><p className="mt-2">We flag the category with the most negative votes if at least half of five or more votes were negative. Coverage and shop activity use the largest count in each group.</p></details>
        </Panel>
        <Panel title="Current catalogue">
          <p className="figure text-3xl">{rate(t.indexed,t.products)} <span className="text-sm text-muted">with indexed photos</span></p>
          <div className="my-3 h-2 bg-raised"><div className="h-full bg-teal" style={{ width: t.products ? rate(t.indexed,t.products) : 0 }} /></div>
          <dl className="grid gap-2 text-sm">
            {Object.entries({ "Indexed products": fmtInt(t.indexed) + " / " + fmtInt(t.products), "Photo embeddings": fmtInt(t.photos), "Missing colour": fmtInt(t.missing_colour), "Invalid URLs": fmtInt(t.invalid_urls), "Saved products": fmtInt(t.saves), "Verified items": fmtInt(t.approved) }).map(([k,v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-muted">{k}</dt><dd className="font-mono">{v}</dd></div>)}
          </dl>
        </Panel>
      </div>
    </div>
    {!focused && <Panel title="Object detection">
      <p className="text-sm">{fmtInt(t.detections)} detections · {fmtInt(t.unmatched)} unmatched · {t.p95_ms == null ? "Latency unavailable" : "95th percentile scan time " + (t.p95_ms/1000).toFixed(2) + " s"}</p>
      <p className="mt-3 text-xs text-muted">Unmatched objects by category</p>
      <ul className="mt-2 flex flex-wrap gap-2">{data.unmatched.map(x => <li key={x.category}><Badge tone="warn">{x.category} · {x.count}</Badge></li>)}</ul>
      {!data.unmatched.length && <p className="text-sm">No unmatched categories recorded.</p>}
    </Panel>}
  </>;
}

function ProductTable({ data, navigate, offset }: { data: SharedReport; navigate: (offset: number) => void; offset: number }) {
  const [id, select] = useState("");
  const item = data.products.find(x => x.id === id);
  const brands = new Map(data.brands.map(b => [b.id,b.name]));
  return <>
    <p role="status" className="my-3 text-xs text-muted">{fmtInt(data.product_count)} matching products. Select a product to check photos, links and ratings.</p>
    {data.products.length > 0 && <div className="w-scroll" tabIndex={0} role="region" aria-label="Mobile products">
      <table className="w-table">
        <thead><tr><th>Product</th><th>Indexed photos</th><th>Generated</th><th>Feedback</th><th>Clicks</th><th>Saved</th></tr></thead>
        <tbody>{data.products.map(p => <tr key={p.id}>
          <td><button className="min-h-11 min-w-40 max-w-80 text-left hover:text-gold" onClick={() => select(p.id)}>{p.title || p.id}<span className="block text-xs text-muted">{brands.get(p.brand_id)} · {p.category}</span></button></td>
          <td>{p.photos || <Badge tone="warn">Missing</Badge>}</td><td>{fmtInt(p.generated)}</td><td><Feedback row={p} /></td><td>{fmtInt(p.clicks)}</td><td>{fmtInt(p.saves)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <Pager total={data.product_count} offset={offset} onChange={navigate} />
    {item && <ProductCheck item={item} brand={brands.get(item.brand_id)} close={() => select("")} />}
  </>;
}

function Csv({ scope, filters }: { scope: Scope; filters: Filters }) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  async function save() {
    setBusy(true);
    fail(false);
    try {
      const query = new URLSearchParams();
      Object.entries({ ...scope, q: filters.q, sort: filters.sort, missing: filters.missing }).forEach(([k,v]) => { if (v) query.set(k, String(v)); });
      const response = await fetch("/api/proxy/shared/insights.csv?" + query, { cache: "no-store", signal: AbortSignal.timeout(45000) });
      if (!response.ok || !response.headers.get("content-type")?.includes("csv")) throw new Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = "sceneseen-products.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),5000);
    } catch { fail(true); }
    finally { setBusy(false); }
  }
  return <><Button variant="secondary" size="sm" busy={busy} onClick={save}><Download size={15} /> Export filtered products</Button>{error && <p role="alert" className="text-sm text-stop">Export unavailable. Retry the download.</p>}</>;
}

export function Intelligence() {
  const [scope, setScope] = useState(initial);
  const [filters, setFilters] = useState(products);
  const [q, setQ] = useState("");
  const search = useDebounced(q.trim());
  const invalid = !!scope.end && scope.start > scope.end;
  const { busy, error, options, data, page, refresh } = useReport(scope, filters, invalid);
  useEffect(() => setFilters(f => f.q === search ? f : { ...f, q: search, offset: 0 }), [search]);
  function change(values: Partial<Scope>, sort = "generated") {
    setScope({ ...scope, ...values });
    setQ("");
    setFilters({ ...products, sort, missing: sort === "missing" });
  }
  function showProducts() {
    requestAnimationFrame(() => document.getElementById("mobile-products")?.scrollIntoView({ block: "start" }));
  }
  const brand = options?.brands.find(b => b.id === scope.brand_id);
  return <>
    <PageHead title="SceneSeen Intelligence" sub="Mobile discovery · Read-only · All dates in UTC" actions={<Button variant="secondary" busy={busy && !invalid} disabled={invalid} onClick={refresh}><RefreshCw size={16} /> Refresh</Button>} />
    <div className="intel grid min-w-0 gap-5">
      <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]">
        <Field label="Brand"><Select value={scope.brand_id} onChange={e => change({ brand_id: e.target.value, category: "" })}>
          <option value="">All brands</option>{options?.brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select></Field>
        <Field label="Category"><Select value={scope.category} onChange={e => change({ category: e.target.value })}>
          <option value="">All categories</option>{options?.categories.map(c => <option key={c.category}>{c.category}</option>)}
        </Select></Field>
        <Field label="From"><Input type="date" value={scope.start} max={scope.end || undefined} onChange={e => change({ start: e.target.value })} /></Field>
        <Field label="Through"><Input type="date" value={scope.end} min={scope.start || undefined} onChange={e => change({ end: e.target.value })} /></Field>
        <Button variant="secondary" onClick={() => change(initial)}>Reset</Button>
      </div>
      {invalid ? <p role="alert">Choose an end date on or after the start date.</p> : error ? <ErrorNote error={error} retry={refresh} /> : !data ? <p role="status">Reading the shared catalogue and mobile activity…</p> : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-medium">{brand?.name || "All brands"} · {scope.category || "All categories"}</h2>
          <span className={cx("font-mono text-xs", data.stale ? "text-gold" : "text-muted")}>{data.stale ? "Stale snapshot" : "Updated"} · {new Date(data.as_of).toISOString().slice(0,19).replace("T"," ")} UTC</span>
        </div>
        <p className="text-sm text-muted">Generated recommendations count results returned for scans. Impressions, product views and purchases are unavailable. Ratings and clicks use event dates. Catalogue, verified items and saves show current records.{(scope.brand_id || scope.category) && " Scans count only those with matching recommendations. Clear both filters for unmatched objects and latency."}</p>
        <Summary data={data} scope={scope} check={(value,sort) => {
          if (sort === "date") change({ start: value, end: value });
          else { change({ category: value },sort); showProducts(); }
        }} />
        <Breakdown data={data} scope={scope} select={v => { change(v); window.scrollTo(0,0); }} />
      </>}
      {!invalid && !error && <Panel id="mobile-products" title="Product performance" className="min-w-0 scroll-mt-20" actions={page && q.trim() === filters.q && <Csv scope={scope} filters={filters} />}>
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox label="Find a product" value={q} onChange={setQ} />
          <Select aria-label="Sort products" value={filters.sort} className="!w-auto" onChange={e => setFilters({ ...filters, sort: e.target.value, offset: 0 })}>{Object.entries(sorts).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</Select>
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={filters.missing} onChange={e => setFilters({ ...filters, missing: e.target.checked, offset: 0 })} /> Missing embeddings</label>
        </div>
        {page && q.trim() === filters.q ? <ProductTable data={page} offset={filters.offset} navigate={offset => { setFilters({ ...filters, offset }); showProducts(); }} /> : <p role="status" className="py-4 text-sm text-muted">Checking products…</p>}
      </Panel>}
    </div>
  </>;
}
