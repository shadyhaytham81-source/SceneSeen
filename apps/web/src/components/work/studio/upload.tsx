"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Film, RotateCcw, Square, UploadCloud, X } from "lucide-react";
import type { RecentUpload } from "@sceneseen/api-client";
import { Button, Field, Input, Select, btn, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useMe, useToast } from "@/lib/work/context";
import { errMsg, jobActive, relTime, stageText } from "@/lib/work/format";
import { needsYou, uploadStep, type UploadStep } from "@/lib/work/next-step";
import { useOrgChoices } from "@/lib/work/hooks";
import { uploadRaw } from "@/lib/work/io";
import { clock } from "@/lib/work/screen-time";
import { Badge, LoadMark, NoItems } from "../kit";

const ACCEPT = "video/mp4,video/quicktime,video/x-matroska,video/webm,.mp4,.mov,.mkv,.webm,.m4v,.avi";
const mb = (n: number) => (n > 1e9 ? `${(n / 1073741824).toFixed(1)} GB` : `${(n / 1048576).toFixed(n > 1e8 ? 0 : 1)} MB`);

/** "The.Cairo.Hour.S02E04.Night.drive.mp4" → title, season, number and episode title. */
export function guess(name: string) {
  const stem = name.replace(/\.[^.]+$/, "").replaceAll("_", " ").replaceAll(".", " ");
  const m = /\bs(\d{1,3})[ ._-]*e(\d{1,4})\b/i.exec(stem);
  const clean = (s: string) => s.replace(/[-–—]+/g, " ").replace(/\s+/g, " ").trim();
  if (!m) return { title: clean(stem).slice(0, 200), series: false, season: 1, number: 1, episode: "" };
  return { title: clean(stem.slice(0, m.index)).slice(0, 200), series: true, season: +m[1], number: +m[2], episode: clean(stem.slice(m.index + m[0].length)).slice(0, 200) };
}

export function UploadPage() {
  const toast = useToast();
  const list = useData(() => api.studio.uploads(), [], { poll: (d) => (d.items.some((i) => jobActive(i.job)) ? 2500 : null) });
  const [sending, setSending] = useState<{ name: string; frac: number } | null>(null);
  const items = list.data?.items ?? [];
  const analysed = items.filter((u) => u.analysis_version && !jobActive(u.job));
  /** The decisions left and the publication of each analysed title: what its next step depends on. */
  const eps = useData(async () => Object.fromEntries(await Promise.all(analysed.map(async (u) => [u.id, await api.studio.episode(u.id).catch(() => null)] as const))), [analysed.map((u) => u.id + u.analysis_version).join()]);
  const step = (u: RecentUpload) => uploadStep(u, eps.data?.[u.id]);
  const waiting = items.filter((u) => needsYou(step(u))).sort((a, b) => ORDER.indexOf(step(a).kind) - ORDER.indexOf(step(b).kind)), rest = items.filter((u) => !needsYou(step(u)));
  /** Wait once, so the page opens on its final layout; never again, or a half-filled upload form would be lost. */
  const opened = useRef(false);
  if (list.error || (list.data && (!analysed.length || analysed.some((u) => eps.data && u.id in eps.data)))) opened.current = true;
  if (!opened.current) return <LoadMark className="min-h-96" />;
  return (
    <div className="mx-auto grid max-w-4xl gap-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="title text-3xl sm:text-4xl">{waiting.length ? "Continue your titles" : "Upload a film or episode"}</h1>
          <p className="mt-2 max-w-2xl text-muted">{waiting.length ? `${waiting.length} ${waiting.length === 1 ? "title is" : "titles are"} waiting for you. Nothing goes public until you review and publish it.` : "SceneSeen finds the scenes, the clothes and the set objects by itself once the video is in. You review what it found before anything goes public."}</p>
        </div>
        {waiting.length > 0 && <a href="#upload" className={btn("secondary")}><UploadCloud aria-hidden className="size-4" />Upload a video</a>}
      </header>
      {waiting.length > 0 && <ul aria-label="Waiting for you" className="-mt-6 border-t border-hair">{waiting.map((u, i) => <Row key={u.id} u={u} step={step(u)} first={i === 0} onChanged={list.reload} />)}</ul>}
      <div id="upload" className="grid scroll-mt-24 gap-4">
      {waiting.length > 0 && <h2 className="text-lg font-medium">Upload a film or episode</h2>}
      <Sender busy={!!sending} onProgress={setSending} onDone={() => { setSending(null); list.reload(); }} onRefused={() => { setSending(null); list.reload(); }} onError={(e) => { setSending(null); toast.error(e); list.reload(); }} />
      </div>
      <section aria-labelledby="recent-h">
        <div className="mb-3 flex items-baseline justify-between border-b border-hair pb-3">
          <h2 id="recent-h" className="text-lg font-medium">{waiting.length ? "Other titles" : "Recent uploads"}</h2>
          {list.data && <p className="tc text-muted">{rest.length} {rest.length === 1 ? "title" : "titles"}</p>}
        </div>
        {sending && <SendingRow name={sending.name} frac={sending.frac} />}
        {list.error && <p role="alert" className="py-4 text-sm">{errMsg(list.error)} <button className="underline underline-offset-4" onClick={list.reload}>Try again</button></p>}
        {list.data && list.data.items.length === 0 && !sending && <NoItems title="Nothing uploaded yet">Your first video appears here while it uploads and while SceneSeen analyses it.</NoItems>}
        <ul>{rest.map((u) => <Row key={u.id} u={u} step={step(u)} onChanged={list.reload} />)}</ul>
      </section>
    </div>
  );
}

/** Waiting titles, closest to going public first. */
const ORDER: UploadStep["kind"][] = ["publish", "review", "retry", "analyse", "video"];

/** Drop a file, say where it belongs, confirm the analysis right, send. */
function Sender({ busy, onProgress, onDone, onRefused, onError }: { busy: boolean; onProgress: (s: { name: string; frac: number }) => void; onDone: () => void; onRefused: () => void; onError: (e: unknown) => void }) {
  const me = useMe();
  const { orgs, loading } = useOrgChoices("production");
  const [orgId, setOrgId] = useState("");
  const org = orgs.find((o) => o.id === orgId) ?? orgs[0];
  const shows = useData(() => (org ? api.studio.shows({ limit: 100 }) : Promise.resolve(null)), [org?.id]);
  const mine = useMemo(() => (shows.data?.items ?? []).filter((s) => s.org_id === org?.id), [shows.data, org?.id]);
  const [file, setFile] = useState<File | null>(null);
  const [length, setLength] = useState<number | null>(null);
  const [drag, setDrag] = useState(false);
  const [target, setTarget] = useState("new");
  const [f, setF] = useState({ title: "", series: true, season: "1", number: "1", episode: "" });
  const [ok, setOk] = useState(false);
  /** Why the last attempt was refused. It stays on the form: a toast is gone before a long message is read. */
  const [problem, setProblem] = useState<{ text: string; existing?: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);
  const existing = mine.find((s) => s.id === target);
  const series = existing ? existing.kind === "series" : f.series;

  useEffect(() => {
    if (!file) { setLength(null); return; }
    const u = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata"; v.src = u;
    v.onloadedmetadata = () => { setLength(Number.isFinite(v.duration) ? v.duration : null); URL.revokeObjectURL(u); };
    v.onerror = () => URL.revokeObjectURL(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const choose = (x: File | null | undefined) => {
    if (!x || busy) return;
    setFile(x); setOk(false); setProblem(null);
    const g = guess(x.name);
    const match = mine.find((s) => s.title.toLowerCase() === g.title.toLowerCase());
    setTarget(match ? match.id : "new");
    setF({ title: g.title, series: g.series, season: String(g.season), number: String(g.number), episode: g.episode });
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files?.[0]); };
  const ready = !!file && !!org && ok && (target !== "new" || f.title.trim().length > 0) && (!series || (+f.season >= 1 && +f.number >= 1)) && !busy;

  const send = async () => {
    if (!file || !org) return;
    const name = file.name;
    setProblem(null);
    onProgress({ name, frac: 0 });
    try {
      const showId = existing?.id ?? (await api.studio.createShow({ org_id: org.id, title: f.title.trim(), kind: series ? "series" : "movie" })).id;
      const detail = await api.studio.show(showId);
      const season = series ? +f.season : 1, number = series ? +f.number : 1;
      const have = detail.seasons.find((s) => s.number === season)?.episodes.find((e) => e.number === number);
      if (have?.has_video) throw new Error(`${detail.title}${series ? ` S${season} E${number}` : ""} already has a video. Open it from the list below to replace it.`);
      const epId = have?.id ?? (await api.studio.createEpisode(showId, { season, number, title: series ? f.episode.trim() || undefined : undefined })).id;
      await api.studio.grant(epId, "analyse", { grantor: org.name, reference: `Confirmed at upload by ${me.email} on ${new Date().toISOString().slice(0, 10)}` });
      ctl.current = new AbortController();
      const r = await uploadRaw(api.studio.videoPath(epId, name), file, (frac) => onProgress({ name, frac }), ctl.current.signal);
      if (r.code === "duplicate_video") {
        setProblem({ text: r.existing ? r.message! : "This exact video is already in another production on SceneSeen. Open that production, or choose a different file.", existing: r.existing });
        onRefused();
        return;
      }
      if (!r.ok) throw new Error(r.message ?? "The upload stopped.");
      await api.studio.analyse(epId);
      setFile(null); setOk(false);
      onDone();
    } catch (e) { setProblem({ text: errMsg(e) }); onError(e); }
  };

  if (!loading && orgs.length === 0) return <NoItems title="You are not part of a production yet">Join or create a production from your account page to upload videos. <Link className="underline underline-offset-4" href="/account#spaces">Open your account</Link></NoItems>;
  return (
    <section aria-label="Upload" className="grid gap-6">
      {!file ? (
        <div role="group" aria-label="Choose a video file" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          className={cx("grid justify-items-center gap-3 rounded-[28px] border border-dashed px-6 py-16 text-center transition-colors duration-150", drag ? "border-gold bg-gold-deep/60" : "border-muted/40 bg-text/[.02]", busy && "pointer-events-none opacity-50")}>
          <span className="grid size-14 place-items-center rounded-full bg-gold-deep text-gold"><UploadCloud aria-hidden className="size-7" /></span>
          <p className="text-lg font-medium">Drag and drop your video file here</p>
          <p className="text-sm text-muted">MP4, MOV, MKV or WebM. Keep this page open while it uploads.</p>
          <input ref={picker} type="file" className="sr-only" tabIndex={-1} accept={ACCEPT} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} data-testid="video-input" />
          <Button className="mt-2" disabled={busy} onClick={() => picker.current?.click()}>Browse files</Button>
        </div>
      ) : (
        <form className="grid gap-6 rounded-[28px] border border-hair bg-text/[.03] p-5 sm:p-7" onSubmit={(e) => { e.preventDefault(); if (ready) void send(); }}>
          <div className="flex items-center gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gold-deep text-gold"><Film aria-hidden className="size-6" /></span>
            <div className="min-w-0 flex-1"><p className="truncate font-medium" title={file.name}>{file.name}</p><p className="tc text-muted">{mb(file.size)}{length ? ` · ${clock(length)}` : ""}</p></div>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setFile(null)} aria-label="Choose another file"><X aria-hidden className="size-4" /></Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {orgs.length > 1 && <Field label="Production"><Select value={org?.id ?? ""} disabled={busy} onChange={(e) => { setOrgId(e.target.value); setTarget("new"); }}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>}
            <Field label="Add it to"><Select value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)}><option value="new">A new title</option>{mine.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.kind === "movie" ? "film" : "series"})</option>)}</Select></Field>
          </div>
          {target === "new" && (
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Field label="Title"><Input required maxLength={200} value={f.title} disabled={busy} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
              <fieldset className="grid gap-1.5"><legend className="mb-1.5 text-sm font-medium">It is a</legend>
                <div className="flex rounded-full border border-hair p-1">{([[true, "Series"], [false, "Film"]] as const).map(([v, l]) => (
                  <label key={l} className={cx("cursor-pointer rounded-full px-4 py-1.5 text-sm transition-colors", f.series === v ? "bg-gold text-gold-ink" : "text-muted hover:text-text")}>
                    <input type="radio" name="kind" className="sr-only" checked={f.series === v} disabled={busy} onChange={() => setF({ ...f, series: v })} />{l}</label>))}</div>
              </fieldset>
            </div>
          )}
          {series && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-[6rem_6rem_minmax(0,1fr)]">
              <Field label="Season"><Input type="number" min={1} max={100} value={f.season} disabled={busy} onChange={(e) => setF({ ...f, season: e.target.value })} /></Field>
              <Field label="Episode"><Input type="number" min={1} max={2000} value={f.number} disabled={busy} onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
              <div className="col-span-2 sm:col-span-1"><Field label="Episode title (optional)"><Input maxLength={200} value={f.episode} disabled={busy} onChange={(e) => setF({ ...f, episode: e.target.value })} /></Field></div>
            </div>
          )}
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-hair px-4 py-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-gold,#f2b544)]" checked={ok} disabled={busy} onChange={(e) => setOk(e.target.checked)} />
            <span><span className="font-medium">{org?.name ?? "Your production"} owns this video or may let SceneSeen analyse it.</span><span className="mt-0.5 block text-muted">We record this with your name and today&apos;s date. Publishing rights are asked for later, before anything goes public.</span></span>
          </label>
          {problem && <p role="alert" className="rounded-2xl border border-stop/60 px-4 py-3 text-sm">{problem.text}{problem.existing && <> <Link href={`/studio/episodes/${problem.existing}`} className="text-gold underline underline-offset-4">Open it</Link></>}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!ready}><UploadCloud aria-hidden className="size-4" />Upload and analyse</Button>
            {busy && <Button variant="secondary" onClick={() => ctl.current?.abort()}><Square aria-hidden className="size-4" />Cancel upload</Button>}
            {!ok && !busy && <p className="text-sm text-muted">Tick the box to continue.</p>}
          </div>
        </form>
      )}
    </section>
  );
}

const rowCls = "grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-b border-hair py-4 sm:grid-cols-[6rem_minmax(0,1fr)_auto]";

function SendingRow({ name, frac }: { name: string; frac: number }) {
  return (
    <div className={rowCls} aria-live="polite">
      <div className="grid aspect-video place-items-center rounded-xl bg-text/[.06] text-muted"><UploadCloud aria-hidden className="size-5" /></div>
      <div className="min-w-0"><p className="truncate font-medium">{name}</p><Bar value={frac} label="Upload progress" /><p className="tc mt-1 text-muted">Uploading · {Math.round(frac * 100)}%</p></div>
      <div className="col-span-2 sm:col-span-1 sm:justify-self-end"><Badge tone="warn">Uploading</Badge></div>
    </div>
  );
}

function Bar({ value, label }: { value: number; label: string }) {
  const p = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} className="mt-2 h-1.5 max-w-md overflow-hidden rounded-full bg-text/10"><div className="h-full rounded-full bg-gold transition-[width] duration-300" style={{ width: `${p}%` }} /></div>;
}

function Row({ u, step, first = false, onChanged }: { u: RecentUpload; step: UploadStep; first?: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (f: () => Promise<unknown>, msg: string) => { setBusy(true); try { await f(); toast.ok(msg); onChanged(); } catch (e) { toast.error(e); } finally { setBusy(false); } };
  const name = u.show.kind === "series" ? `${u.show.title} · S${u.season} E${u.number}${u.title ? ` ${u.title}` : ""}` : u.show.title;
  const job = u.job;
  const active = jobActive(job);
  const failed = job?.status === "failed" && !u.analysis_version;
  const ready = !!u.analysis_version && !active;
  const state = active ? { tone: "warn" as const, text: "Processing" } : failed ? { tone: "bad" as const, text: "Failed" } : ready ? { tone: "good" as const, text: step.kind === "live" ? "Live" : "Ready" } : u.has_video ? { tone: "idle" as const, text: "Not analysed" } : { tone: "idle" as const, text: "No video" };
  const href = `/studio/episodes/${u.id}${step.tab ? `?tab=${step.tab}` : ""}`;
  const asks = needsYou(step), look = first ? "primary" as const : "secondary" as const;
  return (
    <li className={rowCls}>
      <Link href={href} tabIndex={-1} aria-hidden className="block overflow-hidden rounded-xl bg-text/[.06]">
        {u.thumb_url || u.show.poster_url ? <img src={u.thumb_url ?? u.show.poster_url!} alt="" className="aspect-video w-full object-cover" /> : <span className="grid aspect-video place-items-center text-muted"><Film aria-hidden className="size-5" /></span>}
      </Link>
      <div className="min-w-0">
        <p className="flex min-w-0 items-baseline gap-2"><Link href={href} className="truncate font-medium hover:underline hover:underline-offset-4">{name}</Link>{u.duration ? <span className="tc shrink-0 text-muted">{clock(u.duration)}</span> : null}</p>
        {active && job && <><Bar value={job.progress} label={`Analysis of ${name}`} /><p className="tc mt-1 text-muted">{stageText(job.stage)} · {Math.round(job.progress * 100)}%</p></>}
        {failed && job && <p className="mt-1 text-sm text-stop" title={job.error ?? undefined}>The analysis stopped with an error. Retry, or open the episode for details.</p>}
        {ready && <p className="tc mt-1 text-muted">{u.scenes} {u.scenes === 1 ? "scene" : "scenes"} · {u.objects} detected {u.objects === 1 ? "object" : "objects"}</p>}
        {ready && job?.status === "failed" && <p className="mt-1 text-sm text-stop" title={job.error ?? undefined}>The latest analysis failed. These are the previous results. Retry, or open the episode for details.</p>}
        {!active && !failed && !ready && <p className="tc mt-1 text-muted">{u.has_video ? "Uploaded, waiting for analysis" : "Created"} {relTime(u.created_at)}</p>}
      </div>
      <div className="col-start-2 flex items-center gap-2 sm:col-start-auto sm:justify-self-end">
        {job?.status === "failed" && u.can_edit && <Button size="sm" variant={look} busy={busy} onClick={() => void act(() => api.studio.retryJob(job.id), "Analysis restarted.")}><RotateCcw aria-hidden className="size-4" />Retry analysis</Button>}
        {!active && !failed && !ready && u.has_video && u.can_edit && <Button size="sm" variant={look} busy={busy} onClick={() => void act(() => api.studio.analyse(u.id), "Analysis started.")}>Analyse</Button>}
        {(step.kind === "video" || step.kind === "review" || step.kind === "publish") && <Link href={href} className={btn(look, "sm")}>{step.label}</Link>}
        {ready && !asks && <Link href={href} className="text-sm text-gold underline-offset-4 hover:underline">Open</Link>}
        {(!asks || failed) && <Badge tone={state.tone}>{state.text}</Badge>}
      </div>
    </li>
  );
}
