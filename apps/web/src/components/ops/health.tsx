"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import { elapsed } from "@/lib/ops/episodes";
import { useData } from "@/lib/use-data";
import { fmtDateTime, fmtInt, humanize, relTime } from "@/lib/work/format";
import { Badge, DL, Gate, PageHead, Panel } from "../work/kit";

const gb = (n: number) => `${n.toFixed(1)} GB`;
const yes = (ok: boolean, a = "OK", b = "Problem") => <Badge tone={ok ? "good" : "bad"}>{ok ? a : b}</Badge>;
const Section = ({ title, children }: { title: string; children: ReactNode }) => <Panel bare title={title} className="border-t border-hair pt-6">{children}</Panel>;

export function Health() {
  const d = useData(() => opsApi.health(), [], { poll: () => 10000 });
  return (
    <>
      <PageHead title="System Health" sub={d.data ? <span>Checked <time dateTime={d.data.checked_at}>{fmtDateTime(d.data.checked_at)}</time>. Refreshes every 10 seconds.</span> : undefined} actions={<Button variant="secondary" busy={d.loading && !!d.data} onClick={d.reload}>Check now</Button>} />
      <Gate {...d} retry={d.reload}>{(h) => (
        <div className="grid gap-8">
          <p className="flex items-center gap-3 text-lg">{yes(h.status === "ok", "All systems normal", "Needs a look")}<span className="sr-only">Overall status {h.status}</span></p>
          {h.worker.warning && <p role="alert" className="rounded-[14px] border border-gold/60 bg-gold-deep px-4 py-3 text-sm">{h.worker.warning}</p>}
          {h.storage.warning && <p role="alert" className="rounded-[14px] border border-stop bg-stop/10 px-4 py-3 text-sm"><strong>Low disk space:</strong> {gb(h.storage.disk_free_gb)} free. Uploads and analysis can fail.</p>}
          <div className="grid gap-x-16 gap-y-2 xl:grid-cols-2">
            <Section title="Database"><DL items={[["Status", yes(h.database.ok, "Reachable", "Unreachable")], ["Response", h.database.latency_ms != null ? `${h.database.latency_ms} ms` : "–"], ["Server", h.database.server ?? "–"], ["Migration", <span key="m" className="tc">{h.database.migration ?? "–"}</span>], ["Vector search", h.database.pgvector ? `pgvector ${h.database.pgvector}` : "Not installed"]]} /></Section>
            <Section title="Storage"><DL items={[["Kind", h.storage.kind], ["Free", `${gb(h.storage.disk_free_gb)} of ${gb(h.storage.disk_total_gb)} (${h.storage.disk_used_percent}% used)`], ["Status", yes(!h.storage.warning, "Enough space", "Low space")], ["Unfinished uploads", `${(h.storage.open_upload_bytes / 1048576).toFixed(1)} MB`], ["Location", <span key="p" className="tc">{h.storage.path}</span>]]} /></Section>
            <Section title="Workers"><DL items={[["Status", yes(h.worker.alive, "A worker is alive", "No worker")], ["Last heartbeat", h.worker.heartbeat_age_seconds === null ? "Never" : `${h.worker.heartbeat_age_seconds} s ago`], ["Jobs running", fmtInt(h.worker.running_jobs_with_live_lease)], ["Mode", h.worker.inline ? "Inline in the API process" : "Separate worker process"]]} />
              {h.worker.workers.length > 0 && <div className="w-scroll mt-4" tabIndex={0} role="region" aria-label="Workers"><table className="w-table"><caption className="sr-only">Workers</caption><thead><tr><th scope="col">Worker</th><th scope="col">Host</th><th scope="col">Seen</th><th scope="col">State</th></tr></thead><tbody>{h.worker.workers.map((w) => <tr key={w.worker}><td className="tc">{w.worker}</td><td>{w.host} · {w.pid}</td><td className="tabular-nums">{w.seconds_ago} s ago</td><td>{yes(w.alive, w.current_job_id ? "Working" : "Idle", "Gone")}</td></tr>)}</tbody></table></div>}
            </Section>
            <Section title="Queue"><DL items={[["Queued", fmtInt(h.queue.queued)], ["Running", fmtInt(h.queue.running)], ["Failed", <Link key="f" className="-my-3 inline-flex min-h-11 min-w-11 items-center underline underline-offset-4" href="/control/queue">{fmtInt(h.queue.failed)}</Link>], ["Done", fmtInt(h.queue.done)], ["Cancelled", fmtInt(h.queue.cancelled)], ["Oldest waiting", h.queue.oldest_queued_seconds === null ? "Nothing waiting" : elapsed(new Date(Date.now() - h.queue.oldest_queued_seconds * 1000).toISOString())], ["Stuck jobs", h.queue.expired_leases ? <Badge key="s" tone="bad">{h.queue.expired_leases}</Badge> : "None"]]} /></Section>
            <Section title="AI models"><DL items={[["AI", yes(h.ai.enabled, "On", "Off")], ...h.ai.models.map((m): [string, ReactNode] => [m.name, <span key={m.name}>{m.version ?? "version unknown"} · {m.available ? "installed" : <b className="text-stop">not installed</b>} · {m.loaded_in_api_process ? "loaded here" : "loads on first use"}</span>])]} /><p className="mt-3 text-xs text-muted">{h.ai.note}</p></Section>
            <Section title="Recognition index"><DL items={[["Reference frames", fmtInt(h.recognition_index.reference_frames)], ["With vectors", fmtInt(h.recognition_index.frames_with_vectors)], ["Episodes indexed", `${fmtInt(h.recognition_index.episodes_indexed)} (${fmtInt(h.recognition_index.published_episodes_indexed)} published)`], ["Frames per episode", String(h.recognition_index.avg_frames_per_episode)], ["Last indexed", h.recognition_index.last_indexed_at ? relTime(h.recognition_index.last_indexed_at) : "Never"], ["Frame models", h.recognition_index.frame_models.join(", ") || "–"]]} /><p className="mt-3 text-sm"><Link className="underline underline-offset-4" href="/control/recognition">Open the Recognition Lab</Link></p></Section>
            <Section title="Versions"><DL items={Object.entries(h.versions).map(([k, v]): [string, ReactNode] => [humanize(k), <span key={k} className="tc">{v ?? "–"}</span>])} /></Section>
          </div>
        </div>
      )}</Gate>
    </>
  );
}
