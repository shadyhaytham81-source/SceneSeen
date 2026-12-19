"use client";
import { Square } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import { elapsed } from "@/lib/ops/episodes";
import type { RunOut } from "@/lib/ops/types";
import { useNow } from "@/lib/ops/use-now";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { fmtDateTime, fmtInt, humanize, relTime, stageText } from "@/lib/work/format";
import { Badge, Gate, Progress } from "../work/kit";

export const runActive = (r: Pick<RunOut, "status">) => r.status === "queued" || r.status === "running";
const tone = (r: RunOut) => (r.status === "done" ? "good" : r.status === "failed" ? "bad" : r.status === "cancelled" ? "idle" : "info") as "good" | "bad" | "idle" | "info";

/** The numbers an ingestion run reports. Nothing here is estimated: each is a counter the run keeps. */
export function RunCounts({ r }: { r: RunOut }) {
  const items: [string, number | undefined][] = [["Found", r.discovered], ["New", r.created], ["Updated", r.updated], ["Unchanged", r.unchanged], ["Duplicates", r.duplicates], ["Failed", r.failed], ["Images saved", r.images_downloaded], ["Images failed", r.images_failed], ["Embedded", r.embedded], ["Embedding pending", r.embedding_pending]];
  return <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-5">{items.filter(([, v]) => v !== undefined).map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="tabular-nums">{fmtInt(v)}</dd></div>)}</dl>;
}

export function RunItem({ run: r, label, onChanged }: { run: RunOut; label?: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useRun();
  const now = useNow(runActive(r));
  const when = r.started_at ? `${runActive(r) ? "running for" : "took"} ${elapsed(r.started_at, runActive(r) ? null : r.finished_at, now)}` : r.status === "queued" ? `waiting ${elapsed(r.created_at, null, now)}` : "";
  return (
    <li className="grid gap-2 border-b border-hair py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><p><span className="font-medium">{label ?? "Run"}</span> <span className="text-muted">· {humanize(r.trigger)} · <time dateTime={r.created_at} title={fmtDateTime(r.created_at)}>{relTime(r.created_at)}</time>{when ? ` · ${when}` : ""}</span></p><Badge tone={tone(r)}>{humanize(r.status)}</Badge></div>
      {runActive(r) && <div className="grid gap-1"><p aria-live="polite">{r.stage ? stageText(r.stage) : "Waiting for a worker"}</p>{r.progress !== null && r.progress !== undefined && r.status === "running" && <Progress value={r.progress} label="Run progress" running />}</div>}
      <RunCounts r={r} />
      <div className="flex flex-wrap gap-2">
        {runActive(r) && <Button size="sm" variant="secondary" busy={busy} onClick={() => void run(() => opsApi.cancelRun(r.id), "Stopping the run.").then((x) => x && onChanged())}><Square aria-hidden className="size-4" />Cancel</Button>}
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide report" : `Report${r.error_count ? ` (${r.error_count} errors)` : ""}`}</Button>
      </div>
      {open && <RunReport id={r.id} />}
    </li>
  );
}

function RunReport({ id }: { id: string }) {
  const d = useData(() => opsApi.run(id), [id], { poll: (r) => (runActive(r) ? 2000 : null) });
  return (
    <Gate {...d} retry={d.reload}>{(r) => (
      <div className="grid gap-3 rounded-[14px] border border-hair p-3 text-xs">
        {r.robots && Object.keys(r.robots).length > 0 && <div><p className="mb-1 font-medium">What robots.txt said</p><dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">{Object.entries(r.robots).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{humanize(k)}</dt><dd className="tc [overflow-wrap:anywhere]">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></div>)}</dl></div>}
        {r.errors && r.errors.length > 0 && <div><p className="mb-1 font-medium">Errors ({r.errors.length})</p><ul className="tc max-h-40 overflow-auto rounded bg-text/5 p-2">{r.errors.map((e, i) => <li key={i} className="[overflow-wrap:anywhere]">{e.row !== undefined ? `row ${e.row}: ` : ""}{e.reason ?? e.message ?? JSON.stringify(e)}{e.url ? ` (${e.url})` : ""}</li>)}</ul></div>}
        {r.log && r.log.length > 0 && <div><p className="mb-1 font-medium">Log</p><div role="log" tabIndex={0} aria-label="Run log" className="tc max-h-48 overflow-auto rounded bg-text/5 p-2">{r.log.map((l, i) => <p key={i} className="[overflow-wrap:anywhere]">{typeof l === "string" ? l : `${l.at ? new Date(l.at).toLocaleTimeString("en-GB") + " " : ""}${l.message ?? JSON.stringify(l)}`}</p>)}</div></div>}
        {!r.errors?.length && !r.log?.length && !Object.keys(r.robots ?? {}).length && <p className="text-muted">This run has nothing more to report yet.</p>}
      </div>
    )}</Gate>
  );
}
