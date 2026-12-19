"use client";
import Link from "next/link";
import { RotateCcw, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Field, Select } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import { elapsed } from "@/lib/ops/episodes";
import type { JobLogLine, OpsJob } from "@/lib/ops/types";
import { useNow } from "@/lib/ops/use-now";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { explainJob, fmtDateTime, humanize, jobActive, jobKind, relTime, stageText } from "@/lib/work/format";
import { PAGE } from "@/lib/work/hooks";
import { Badge, Gate, NoItems, PageHead, Pager, Progress } from "../work/kit";

const KINDS = ["analyse_episode", "similar_episode", "embed_brand", "ingest_source"];
const tone = (j: OpsJob) => (j.status === "done" ? "good" : j.status === "failed" ? "bad" : j.status === "cancelled" ? "idle" : "info") as "good" | "bad" | "idle" | "info";

export function Queue() {
  const [status, setStatus] = useState(""); const [kind, setKind] = useState(""); const [offset, setOffset] = useState(0);
  const d = useData(() => opsApi.jobs({ status: status || undefined, kind: kind || undefined, limit: PAGE, offset }), [status, kind, offset], { poll: (r) => (r.items.some(jobActive) ? 2000 : 10000) });
  const sum = useData(() => opsApi.jobSummary(), [], { poll: () => 4000 });
  const live = !!d.data?.items.some(jobActive);
  const now = useNow(live);
  return (
    <>
      <PageHead title="Processing Queue" sub={<span aria-live="polite">{live ? "Updating every 2 seconds while work is running." : "Nothing is running. Checking every 10 seconds."}</span>} />
      {sum.data && <p className="mb-6 flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums text-muted"><span><b className="text-text">{sum.data.by_status.queued}</b> queued</span><span><b className="text-text">{sum.data.by_status.running}</b> running</span><span><b className="text-text">{sum.data.by_status.failed}</b> failed</span><span><b className="text-text">{sum.data.by_status.done}</b> done</span>{sum.data.oldest_queued_seconds !== null && <span>oldest waiting {elapsed(new Date(Date.now() - sum.data.oldest_queued_seconds * 1000).toISOString())}</span>}</p>}
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="w-44"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">Any</option>{["queued", "running", "done", "failed", "cancelled"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field></div>
        <div className="w-56"><Field label="Kind"><Select value={kind} onChange={(e) => { setKind(e.target.value); setOffset(0); }}><option value="">Any</option>{KINDS.map((s) => <option key={s} value={s}>{jobKind(s)}</option>)}</Select></Field></div>
      </div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No jobs">{status || kind ? "No job matches these filters." : "Upload a video and process it to see work here."}</NoItems> : undefined}>{(r) => (
        <>
          <ul className="border-t border-hair">{r.items.map((j) => <li key={j.id} className="border-b border-hair"><JobLine job={j} now={now} onChanged={d.reload} /></li>)}</ul>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
    </>
  );
}

export function JobLine({ job: j, now, onChanged }: { job: OpsJob; now: number; onChanged: () => void }) {
  const { busy, run } = useRun();
  const [open, setOpen] = useState(false);
  const note = explainJob(j as never);
  const res = Object.entries(j.result ?? {});
  const ver = Object.entries(j.versions ?? {});
  const target = j.episode ? <Link className="hover:text-text hover:underline" href={`/studio/library/episodes/${j.episode.id}`}>{j.episode.label}</Link> : j.brand ? <Link className="hover:text-text hover:underline" href={`/control/brands/${j.brand.id}`}>{j.brand.name}</Link> : "Platform";
  const run_ = j.started_at ? elapsed(j.started_at, jobActive(j) ? null : j.finished_at, now) : null;
  return (
    <div className="grid gap-2 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0"><span className="font-medium">{jobKind(j.kind)}</span> <span className="text-muted">· {target}</span></p>
        <Badge tone={tone(j)}>{j.cancel_requested && jobActive(j) ? "Stopping" : humanize(j.status)}</Badge>
      </div>
      {jobActive(j) && <div className="grid gap-1"><p aria-live="polite">{j.status === "queued" ? "Waiting for a worker" : stageText(j.stage)}{j.attempts > 1 ? ` (attempt ${j.attempts} of ${j.max_attempts})` : ""}</p>{j.status === "running" && <Progress value={j.progress} label={`${jobKind(j.kind)} progress`} running />}</div>}
      <p className="text-xs text-muted tabular-nums">Queued <time dateTime={j.created_at} title={fmtDateTime(j.created_at)}>{relTime(j.created_at)}</time>{run_ ? ` · ${jobActive(j) ? "running for" : "took"} ${run_}` : j.status === "queued" ? ` · waiting ${elapsed(j.created_at, null, now)}` : ""}{j.worker ? ` · worker ${j.worker}` : ""}{!jobActive(j) && j.stage ? ` · last stage: ${stageText(j.stage).toLowerCase()}` : ""}</p>
      {note && <p className="rounded-card bg-text/5 px-3 py-2">{note}</p>}
      {j.error && <pre className="tc overflow-x-auto whitespace-pre-wrap rounded bg-text/5 p-2">{j.error}</pre>}
      <div className="flex flex-wrap items-center gap-2">
        {jobActive(j) && !j.cancel_requested && <Button size="sm" variant="secondary" busy={busy} onClick={() => void run(() => opsApi.cancelJob(j.id), "Stopping the job.").then((x) => x && onChanged())}><Square aria-hidden className="size-4" />Cancel</Button>}
        {(j.status === "failed" || j.status === "cancelled") && <Button size="sm" variant="secondary" busy={busy} onClick={() => void run(() => opsApi.retryJob(j.id), "Job queued again.").then((x) => x && onChanged())}><RotateCcw aria-hidden className="size-4" />Retry</Button>}
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide details" : `Logs and details${j.log_lines ? ` (${j.log_lines})` : ""}`}</Button>
      </div>
      {open && (
        <div className="grid gap-3 rounded-[14px] border border-hair p-3">
          {ver.length > 0 && <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-xs"><dt className="text-muted">Versions</dt><dd className="tc [overflow-wrap:anywhere]">{ver.map(([k, v]) => `${k} ${v}`).join(" · ")}</dd></dl>}
          {res.length > 0 && <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-xs">{res.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{humanize(k)}</dt><dd className="tc [overflow-wrap:anywhere]">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></div>)}</dl>}
          <LogView job={j} />
        </div>
      )}
    </div>
  );
}

/** Tails a job's log: loads once, then follows new lines while the job is active. */
export function LogView({ job }: { job: Pick<OpsJob, "id" | "status"> }) {
  const [lines, setLines] = useState<JobLogLine[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const after = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const active = job.status === "queued" || job.status === "running";
  useEffect(() => {
    let stop = false; let t: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const r = await opsApi.jobLog(job.id, after.current);
        if (stop) return;
        if (r.items.length) { after.current = r.next_after; setLines((l) => [...l, ...r.items]); }
        setErr(null); setLoaded(true);
        if (active || r.items.length >= 500) t = setTimeout(() => void tick(), 1500);
      } catch (e) { if (!stop) { setErr(e instanceof Error ? e.message : "Could not load the log."); setLoaded(true); } }
    };
    void tick();
    return () => { stop = true; if (t) clearTimeout(t); };
  }, [job.id, active]);
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [lines.length]);
  if (err) return <p role="alert" className="text-xs text-stop">{err}</p>;
  if (!loaded) return <p role="status" className="text-xs text-muted">Loading log…</p>;
  if (!lines.length) return <p className="text-xs text-muted">This job wrote no log lines.</p>;
  return <div ref={box} tabIndex={0} role="log" aria-label="Job log" className="max-h-56 overflow-auto rounded bg-text/5 p-2">{lines.map((l) => <p key={l.id} className="tc whitespace-pre-wrap [overflow-wrap:anywhere]"><span className="text-muted">{new Date(l.at).toLocaleTimeString("en-GB")}</span> <span className={l.level === "error" ? "text-stop" : l.level === "warning" ? "text-gold" : ""}>{l.message}</span></p>)}</div>;
}
