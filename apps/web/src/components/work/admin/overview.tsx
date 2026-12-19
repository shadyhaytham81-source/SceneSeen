"use client";
import Link from "next/link";
import { useState } from "react";
import { ErrorNote, Field, Select, btn } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { fillDays, fmtInt, humanize } from "@/lib/work/format";
import { LineChart } from "../chart";
import { Gate, LoadMark, PageHead, Panel } from "../kit";

const LABELS: Record<string, string> = { users: "Users", brands: "Brands", products: "Products", shows: "Shows", published_episodes: "Published episodes", approved_placements: "Approved placements", pending_placements: "Waiting for verification", disputed_placements: "Disputed", pending_organizations: "Organisations to approve", failed_jobs: "Failed jobs", open_messages: "Open messages" };
const LINKS: Record<string, string> = { pending_placements: "/control/verification", disputed_placements: "/control/verification", pending_organizations: "/control/organisations", failed_jobs: "/control/queue", open_messages: "/control/messages", users: "/control/users", products: "/control/products" };

const LABELS_SENTENCE: Record<string, string> = { pending_placements: "waiting for verification", disputed_placements: "identifications disputed", pending_organizations: "organisations to approve", failed_jobs: "failed jobs", open_messages: "open messages" };
const ATTENTION = ["pending_placements", "disputed_placements", "pending_organizations", "failed_jobs", "open_messages"];

export function AdminOverview() {
  const [days, setDays] = useState(30);
  const o = useData(() => api.admin.overview(days), [days]);
  const h = useData(() => api.admin.health(), [], { poll: () => 30000 });
  const counts: Record<string, number> = o.data?.counts ?? {};
  const need = ATTENTION.filter((k) => (counts[k] ?? 0) > 0);
  return (
    <>
      <PageHead title="Overview" sub="Website operations" actions={<Link className={btn("secondary")} href="/control/intelligence">Mobile intelligence →</Link>} />
      <div className="grid gap-12">
        <section aria-labelledby="na-h">
          <h2 id="na-h" className="sr-only">Needs attention</h2>
          {!o.data ? (o.error ? <ErrorNote error={o.error} retry={o.reload} /> : <LoadMark />) : need.length === 0 ? <p className="text-lg text-muted">Nothing is waiting for a decision.</p> : (
            <ul>{need.map((k, i) => (
              <li key={k} className="flex flex-wrap items-center justify-between gap-4 border-b border-hair py-4 first:pt-0">
                <p className={i === 0 ? "text-2xl tracking-tight" : "text-lg text-muted"}><span className="font-semibold tabular-nums text-text">{fmtInt(counts[k])}</span> {(LABELS_SENTENCE[k] ?? humanize(k).toLowerCase())}</p>
                <Link href={LINKS[k]} className={i === 0 ? btn("primary", "sm") : btn("secondary", "sm")}>{i === 0 && k === "pending_placements" ? "Review" : "Open"}</Link>
              </li>))}</ul>
          )}
        </section>
        <section aria-label="System health">
          <Gate {...h} retry={h.reload} rows={1}>{(x) => {
            const q = x.queue, busyJobs = (q.queued ?? 0) + (q.running ?? 0);
            const bad = x.disk_warning || x.stuck_jobs.length > 0 || (q.failed ?? 0) > 0;
            const worker = x.workers.length > 0 ? `${x.workers.length} ${x.workers.length === 1 ? "worker" : "workers"}` : busyJobs === 0 ? "Idle" : "Jobs are being processed by the server";
            return (
              <div className="grid gap-3">
                <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"><span className={bad ? "font-medium text-gold" : "font-medium text-go"}>{bad ? "Needs a look" : "All systems normal"}</span><span className="text-muted">{x.disk_free_gb.toFixed(1)} GB free</span><span className="text-muted">{worker}</span><span className="tabular-nums text-muted">{q.queued ?? 0} queued · {q.running ?? 0} running · {q.failed ?? 0} failed</span>
                  <button type="button" onClick={h.reload} className="min-h-9 rounded-full px-3 text-muted transition-colors duration-150 hover:text-text">Refresh</button></p>
                {x.disk_warning && <p role="alert" className="rounded-[14px] border border-stop bg-stop/10 px-4 py-3 text-sm"><strong>Low disk space:</strong> {x.disk_free_gb.toFixed(1)} GB free. Uploads and analysis can fail. Free space soon.</p>}
                {x.stuck_jobs.length > 0 && <p role="alert" className="rounded-[14px] border border-gold/60 bg-gold-deep px-4 py-3 text-sm"><strong>{x.stuck_jobs.length} stuck {x.stuck_jobs.length === 1 ? "job" : "jobs"}:</strong> running with no progress. <Link className="underline underline-offset-4" href="/control/queue">Open jobs</Link> to retry or cancel.</p>}
                <details className="text-xs text-muted"><summary className="min-h-8 cursor-pointer">System details</summary>{([["Database", x.database], ["Migration", x.migration], ["AI", x.ai], ["Sign-in", x.auth_provider], ["Storage", x.storage], ["Environment", x.environment]] as [string, string][]).map(([k, v]) => `${k} ${v}`).join(" · ")}</details>
              </div>
            );
          }}</Gate>
        </section>
        {o.data && (
          <Panel bare title="Viewer activity" actions={<div className="w-40"><Field label="Period"><Select value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</Select></Field></div>}>
            <Activity d={o.data} />
          </Panel>
        )}
        {o.data && (
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">{Object.entries(counts).filter(([k]) => !ATTENTION.includes(k)).map(([k, v]) => <span key={k}>{LINKS[k] ? <Link href={LINKS[k]} className="hover:text-text">{LABELS[k] ?? humanize(k)}</Link> : (LABELS[k] ?? humanize(k))} <span className="tabular-nums text-text">{fmtInt(v)}</span></span>)}</p>
        )}
      </div>
    </>
  );
}

function Activity({ d }: { d: { daily: { date: string; events: number }[]; days: number } }) {
  const filled = d.daily.length ? fillDays(d.daily[0].date, d.daily[d.daily.length - 1].date, d.daily, (date) => ({ date, events: 0 })) : [];
  const active = filled.filter((x) => x.events > 0);
  if (active.length < 7) return (
    <div className="grid gap-3">
      <p className="text-lg font-medium">{active.length === 0 ? "Nothing recorded in this period." : "Too few days for a trend."}</p>
      {active.length > 0 && <div className="w-scroll max-h-60" tabIndex={0} role="region" aria-label="Events per day"><table className="w-table"><caption className="sr-only">Viewer events per day</caption><thead><tr><th scope="col">Day</th><th scope="col" className="num">Events</th></tr></thead><tbody>{active.map((x) => <tr key={x.date}><th scope="row" className="font-normal tabular-nums">{x.date}</th><td className="num">{fmtInt(x.events)}</td></tr>)}</tbody></table></div>}
    </div>
  );
  return <><LineChart series="Viewer events" unit="events" points={filled.map((x) => ({ label: x.date, value: x.events }))} /><p className="mt-3 text-xs text-muted">Impressions, views, clicks and saves together, over {d.days} days.</p></>;
}
