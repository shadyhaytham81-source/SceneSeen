"use client";
import { useRef, useState } from "react";
import { Square, Upload, Play, RotateCcw } from "lucide-react";
import type { GrantScope, Job, StudioEpisode } from "@sceneseen/api-client";
import { Button, Field, Input, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useRun, useToast } from "@/lib/work/context";
import { explainJob, fmtDate, fmtDateTime, humanize, jobActive, relTime, jobKind, stageText } from "@/lib/work/format";
import { uploadRaw } from "@/lib/work/io";
import { Badge, ConfirmDialog, DL, Panel, Progress, Stat, type ConfirmSpec } from "../kit";

const SCOPES: { id: GrantScope; label: string; help: string }[] = [
  { id: "analyse", label: "Analyse", help: "Allows the system to process the video." },
  { id: "retain", label: "Retain", help: "Allows us to keep the video and frames after analysis." },
  { id: "publish", label: "Publish", help: "Allows public pages for this episode. Publishing is blocked without it." },
  { id: "commercialise", label: "Commercialise", help: "Recorded for your contracts. SceneSeen does not enforce this one yet." },
];

export function Overview({ ep, onChanged }: { ep: StudioEpisode; onChanged: () => void }) {
  const total = Object.values(ep.objects).reduce((a, b) => a + (b ?? 0), 0);
  const suggested = ep.objects.suggested ?? 0;
  const analysed = !!ep.analysis_version;
  return (
    <div className="grid gap-12">
      <div className="grid gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div className="grid content-start gap-10">
          <section aria-labelledby="va-h"><h2 id="va-h" className="mb-4 text-[13px] font-medium text-muted">Video and analysis</h2><VideoAndAnalysis ep={ep} onChanged={onChanged} /></section>
          {total > 0 && (
            <section aria-labelledby="gl-h"><h2 id="gl-h" className="mb-4 text-[13px] font-medium text-muted">At a glance</h2>
              <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4"><Stat label="Objects" value={total} /><Stat label="Suggested" value={suggested} /><Stat label="Confirmed" value={ep.objects.confirmed ?? 0} /><Stat label="Not commercial" value={ep.objects.not_commercial ?? 0} /></div>
              <p className="mt-4 text-sm text-muted">{analysed ? "Analysed" : "Not analysed yet"}</p>
            </section>
          )}
        </div>
        <Rights ep={ep} onChanged={onChanged} />
      </div>
    </div>
  );
}

/** One next step, from the real state of the episode. */
export function nextStep(ep: Pick<StudioEpisode, "rights" | "has_video" | "analysis_version" | "job" | "publication">, total: number, suggested: number): { text: string; action?: "review" | "publish"; label?: string } {
  if (!ep.rights.some((r) => r.scope === "analyse")) return { text: "record who allows the analysis. Add an Analyse right in the table." };
  if (!ep.has_video) return { text: "upload the episode video." };
  if (jobActive(ep.job)) return { text: `${stageText(ep.job!.stage)}. This page updates by itself.` };
  if (!ep.analysis_version) return { text: "analyse the video. It finds shots, scenes and objects." };
  if (suggested > 0) return { text: `review ${suggested} ${suggested === 1 ? "object" : "objects"} that still need a decision.`, action: "review", label: "Open review" };
  if (!ep.publication?.live && total > 0) return { text: "identify products, then publish.", action: "publish", label: "Go to publish" };
  return { text: ep.publication?.live ? "published. Re-publish after you change identifications." : "nothing left to decide.", action: "publish", label: "Go to publish" };
}

/** One line, full text on hover; a link when it is a URL. */
function Reference({ text }: { text?: string }) {
  if (!text) return <p className="text-sm text-muted">–</p>;
  const url = /^https?:\/\/\S+$/.test(text.trim().split(/[ ,]+/).pop() ?? "") ? text.trim().split(/[ ,]+/).pop()! : null;
  return <p className="min-w-0 truncate text-sm" title={text}>{url ? <>{text.slice(0, text.length - url.length).replace(/[ ,]+$/, "")}{text.length > url.length ? " " : ""}<a href={url} target="_blank" rel="noreferrer" className="text-muted underline underline-offset-4 hover:text-text">link</a></> : text}</p>;
}

function Rights({ ep, onChanged }: { ep: StudioEpisode; onChanged: () => void }) {
  const { busy, run } = useRun();
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [scope, setScope] = useState<GrantScope | null>(null);
  const [f, setF] = useState({ grantor: "", reference: "", valid_until: "" });
  const open = scope ?? null;
  const cols = "md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.2fr)_6.5rem_auto]";
  return (
    <section aria-labelledby="rt-h">
      <h2 id="rt-h" className="mb-1 text-[13px] font-medium text-muted">Rights</h2>
      <p className="mb-4 text-sm text-muted">Who allowed what, and where it is written down.</p>
      <div className={cx("hidden gap-x-4 border-b border-hair px-1 pb-2 text-[13px] text-muted md:grid", cols)} aria-hidden><span>Right</span><span>Granted by</span><span>Reference</span><span>Until</span><span className="w-40" /></div>
      <ul>
        {SCOPES.map((s) => {
          const g = ep.rights.find((r) => r.scope === s.id);
          return (
            <li key={s.id} className="border-b border-hair py-3">
              <div className={cx("grid items-center gap-x-4 gap-y-2 px-1", cols)}>
                <div title={s.help}><p className="font-medium">{s.label}</p><p className={cx("text-sm", g ? "text-go" : "text-gold")}>{g ? "Granted" : "Not granted"}</p></div>
                <p className="truncate text-sm" title={g?.grantor}>{g?.grantor ?? <span className="text-muted">–</span>}</p>
                <Reference text={g?.reference} />
                <p className="text-sm tabular-nums">{g ? (g.valid_until ? fmtDate(g.valid_until) : "No end") : <span className="text-muted">–</span>}</p>
                {ep.can_edit ? <div className="flex gap-2 md:w-40 md:justify-end"><Button size="sm" variant="secondary" aria-expanded={open === s.id} onClick={() => { setScope(open === s.id ? null : s.id); setF({ grantor: g?.grantor ?? "", reference: g?.reference ?? "", valid_until: g?.valid_until?.slice(0, 10) ?? "" }); }}>{g ? "Change" : "Add grant"}</Button>
                  {g && <Button size="sm" variant="ghost" className="border border-stop text-stop hover:bg-stop/10" onClick={() => setConfirm({ title: `Revoke the ${s.label.toLowerCase()} grant?`, body: s.id === "publish" ? "The public pages and QR codes of this episode stop working at once." : s.help, confirm: "Revoke grant", danger: true, onConfirm: async () => { if (await run(() => api.studio.revokeGrant(ep.id, s.id), "Grant revoked.")) onChanged(); } })}>Revoke</Button>}</div> : <span />}
              </div>
              {open === s.id && (
                <form className="mt-4 grid gap-3 px-1 sm:grid-cols-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.studio.grant(ep.id, s.id, { grantor: f.grantor.trim(), reference: f.reference.trim(), valid_until: f.valid_until || null }), "Grant saved.")) { setScope(null); onChanged(); } }}>
                  <Field label="Granted by" hint="Person or company."><Input required value={f.grantor} onChange={(e) => setF({ ...f, grantor: e.target.value })} /></Field>
                  <Field label="Reference" hint="Contract or email."><Input required value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
                  <Field label="Valid until (optional)"><Input type="date" value={f.valid_until} onChange={(e) => setF({ ...f, valid_until: e.target.value })} /></Field>
                  <div className="sm:col-span-3"><Button type="submit" busy={busy}>Save grant</Button></div>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}

function VideoAndAnalysis({ ep, onChanged }: { ep: StudioEpisode; onChanged: () => void }) {
  const toast = useToast();
  const { busy, run } = useRun();
  const [file, setFile] = useState<File | null>(null);
  const [frac, setFrac] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const job = ep.job;
  const active = jobActive(job);
  const analysed = !!ep.analysis_version;
  const worked = Object.values(ep.objects).some((n) => (n ?? 0) > 0) && analysed;
  const upload = async () => {
    if (!file) return;
    setErr(null); setFrac(0);
    ctl.current = new AbortController();
    const r = await uploadRaw(api.studio.videoPath(ep.id, file.name), file, setFrac, ctl.current.signal);
    setFrac(null);
    if (r.ok) { toast.ok("Video uploaded. You can analyse it now."); setFile(null); onChanged(); } else setErr(r.message);
  };
  const start = () => run(() => api.studio.analyse(ep.id), "Analysis started.").then((j) => { if (j) onChanged(); });
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <p className="flex flex-wrap items-center gap-2 font-medium">Video <Badge tone={ep.has_video ? "good" : "idle"}>{ep.has_video ? "Uploaded" : "No video yet"}</Badge></p>
        {ep.can_edit && (
          <div className="grid gap-2">
            <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (frac === null && !active) { setFile(e.dataTransfer.files?.[0] ?? null); setErr(null); } }}
              className={cx("grid cursor-pointer justify-items-center gap-1 rounded-[22px] border border-dashed border-muted/50 px-6 py-8 text-center transition-colors duration-150 hover:border-gold focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-gold", (frac !== null || active) && "pointer-events-none opacity-50")}>
              <input type="file" className="sr-only" accept="video/*,.mkv,.avi,.m4v" disabled={frac !== null || active} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setErr(null); }} />
              <span className="font-medium">{ep.has_video ? "Replace the video" : "Upload the episode video"}</span>
              <span className="text-sm text-muted">Drop a file here or click to choose it. MP4, MOV, MKV, WebM, M4V or AVI. Large files take a while; keep this page open.</span>
            </label>
            {file && frac === null && <div className="flex flex-wrap items-center gap-2"><p className="text-sm">{file.name} · {(file.size / 1048576).toFixed(1)} MB</p><Button size="sm" onClick={() => (worked ? setConfirm({ title: "Replace the video?", body: "People have already worked on this episode, so the server will refuse a replacement. Create a new episode for a different video.", confirm: "Try anyway", danger: true, onConfirm: upload }) : void upload())}><Upload aria-hidden className="size-4" />Upload</Button></div>}
            {frac !== null && <div className="grid gap-1"><Progress value={frac} label="Upload progress" /><Button size="sm" variant="secondary" className="justify-self-start" onClick={() => ctl.current?.abort()}><Square aria-hidden className="size-4" />Cancel upload</Button></div>}
            {err && <p role="alert" className="rounded-card border border-stop/60 bg-stop/10 px-3 py-2 text-sm">{err}</p>}
            {active && <p className="text-sm text-muted">Uploads are paused while a job is running.</p>}
          </div>
        )}
      </div>
      <div className="grid gap-3 border-t border-hair pt-4">
        <p className="font-medium">Analysis</p>
        {job && <JobCard job={job} onChanged={onChanged} canAct={ep.can_edit} />}
        {!job && <p className="text-sm text-muted">{analysed ? "Analysis finished." : "Not started."}</p>}
        {ep.can_edit && (
          <div className="flex flex-wrap gap-2">
            <Button variant={analysed ? "secondary" : "primary"} busy={busy} disabled={!ep.has_video || active} onClick={() => (analysed ? setConfirm({ title: "Analyse again?", body: "Running the analysis again can change shots and objects. Corrections you made are kept where they still apply.", confirm: "Analyse again", onConfirm: () => void start() }) : void start())}><Play aria-hidden className="size-4" />{analysed ? "Analyse again" : "Analyse episode"}</Button>
            {analysed && <Button variant="secondary" busy={busy} disabled={active} onClick={() => void run(() => api.studio.refreshSimilar(ep.id), "Refreshing similar products.").then((j) => j && onChanged())}>Refresh similar products</Button>}
          </div>
        )}
        {!ep.has_video && ep.can_edit && <p className="text-sm text-muted">Upload the video first.</p>}
        {ep.can_edit && !ep.rights.some((r) => r.scope === "analyse") && <p className="text-sm text-muted">The analysis needs an “Analyse” grant. Add one in Rights.</p>}
      </div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

/** A job with its live progress. The parent polls while it is active. */
export function JobCard({ job, onChanged, canAct, compact }: { job: Job; onChanged: () => void; canAct: boolean; compact?: boolean }) {
  const { busy, run } = useRun();
  const note = explainJob(job);
  const tone = job.status === "done" ? "good" : job.status === "failed" ? "bad" : job.status === "cancelled" ? "idle" : "info";
  return (
    <div className="grid gap-2 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{jobKind(job.kind)}</p><Badge tone={tone}>{job.cancel_requested && jobActive(job) ? "Stopping" : humanize(job.status)}</Badge></div>
      {jobActive(job) && <><p aria-live="polite">{stageText(job.stage)}{job.attempts > 1 ? ` (attempt ${job.attempts})` : ""}</p><Progress value={job.progress} label={`${jobKind(job.kind)} progress`} /></>}
      {note && <p className="rounded-card bg-text/5 px-3 py-2">{note}</p>}
      {job.error && <details><summary className="min-h-8 text-muted">Technical message</summary><pre className="tc mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-text/5 p-2">{job.error}</pre></details>}
      {!compact && <p className="text-xs text-muted">Started <time dateTime={job.created_at} title={fmtDateTime(job.created_at)}>{relTime(job.created_at)}</time>{job.finished_at ? <>, finished <time dateTime={job.finished_at} title={fmtDateTime(job.finished_at)}>{relTime(job.finished_at)}</time></> : ""}</p>}
      {canAct && (jobActive(job) || job.status === "failed" || job.status === "cancelled") && (
        <div className="flex gap-2">
          {jobActive(job) && !job.cancel_requested && <Button size="sm" variant="secondary" busy={busy} onClick={() => void run(() => api.studio.cancelJob(job.id), "Stopping the job.").then((r) => r && onChanged())}><Square aria-hidden className="size-4" />Cancel</Button>}
          {!jobActive(job) && <Button size="sm" variant="secondary" busy={busy} onClick={() => void run(() => api.studio.retryJob(job.id), "Job restarted.").then((r) => r && onChanged())}><RotateCcw aria-hidden className="size-4" />Retry</Button>}
        </div>
      )}
    </div>
  );
}
