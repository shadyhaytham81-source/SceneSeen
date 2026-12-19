"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { RotateCcw, Square, UploadCloud } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Button, Field, Input, Select, Textarea, btn, cx } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import { OpsError } from "@/lib/ops/http";
import type { ShowKind, UploadSession } from "@/lib/ops/types";
import { HASH_LIMIT, fileProblem, sendChunks, sha256Hex } from "@/lib/ops/upload";
import { useData } from "@/lib/use-data";
import { useMe, useRun } from "@/lib/work/context";
import { errMsg } from "@/lib/work/format";
import { Badge, ErrorBox, FormRow, PageHead, Progress, Steps } from "./kit";

const CONFIRM = "I confirm that SceneSeen may process this video: the rights holder has allowed analysis, and the reference given is accurate.";
const mb = (n: number) => `${(n / 1048576).toFixed(n > 1e8 ? 0 : 1)} MB`;
type Phase = "idle" | "checking" | "creating" | "uploading" | "finishing" | "uploaded" | "processing" | "started";
interface Dup { label: string; episodeId?: string }

export function UploadContent() {
  const me = useMe();
  const preset = useSearchParams().get("episode");
  const meta = useData(() => opsApi.me(), []);
  const orgs = useData(() => opsApi.organizations("production"), []);
  const { run } = useRun();
  const [org, setOrg] = useState("");
  const orgId = org || meta.data?.studio_org_id || orgs.data?.items[0]?.id || "";
  const shows = useData(() => (orgId ? opsApi.shows({ org_id: orgId, limit: 100 }) : Promise.resolve(null)), [orgId]);
  const presetEp = useData(() => (preset ? opsApi.episode(preset) : Promise.resolve(null)), [preset]);
  const [target, setTarget] = useState<"new" | string>("new");
  const [kind, setKind] = useState<ShowKind>("movie");
  const [c, setC] = useState({ title: "", title_ar: "", description: "", year: "", release: "", season: "1", number: "1", epTitle: "" });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [info, setInfo] = useState<{ d: number; w: number; h: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dup, setDup] = useState<Dup | null>(null);
  const [sha, setSha] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [rights, setRights] = useState({ grantor: "", reference: "", ok: false });
  const [phase, setPhase] = useState<Phase>("idle");
  const [sent, setSent] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const ids = useRef<{ showId?: string; episodeId?: string; session?: UploadSession }>({});
  const ctl = useRef<AbortController | null>(null);
  const suggestion = useRef("");
  const picker = useRef<HTMLInputElement>(null);
  const shown = (shows.data?.items ?? []);
  const existing = target !== "new" ? shown.find((s) => s.id === target) : undefined;
  const k = presetEp.data ? presetEp.data.show_kind : existing ? existing.kind : kind;
  const isSeries = k === "series";
  const busy = ["checking", "creating", "uploading", "finishing", "processing"].includes(phase);
  const maxMb = meta.data?.max_video_mb;

  useEffect(() => { if (!file) { setPreview(null); setInfo(null); return; } const u = URL.createObjectURL(file); setPreview(u); setInfo(null); return () => URL.revokeObjectURL(u); }, [file]);

  const choose = async (f: File | null | undefined) => {
    if (!f || busy) return;
    ids.current = { ...ids.current, session: undefined };
    setErr(null); setDup(null); setSha(null); setSent(0); setPhase("idle");
    const p = fileProblem(f, maxMb);
    setProblem(p); setFile(p ? null : f);
    setRights(old => ({ ...old, ok: false, reference: "" }));
    if (p) return;
    if (!preset && target === "new" && (!c.title.trim() || c.title === suggestion.current)) {
      const stem = f.name.replace(/\.[^.]+$/, "");
      const part = /\bs(\d{1,3})[ ._-]*e(\d{1,4})\b/i.exec(stem.replaceAll("_", " "));
      if (part) setKind("series");
      suggestion.current = stem.slice(0, part?.index).replace(/[._-]+/g, " ").trim().slice(0, 200);
      setC(old => ({ ...old, title: suggestion.current,
        ...(part ? { season: String(+part[1]), number: String(+part[2]) } : {}) }));
    }
    // Duplicate check before anything is created: hash the file here and compare with every stored video. The server checks again.
    setPhase("checking");
    try {
      const h = await sha256Hex(f);
      setSha(h);
      if (h) {
        const have = await opsApi.episodes({ has_video: true, limit: 100 });
        const hit = have.items.find((e) => e.video_sha256 === h);
        if (hit) setDup({ label: hit.show_kind === "series" ? `${hit.show_title} S${hit.season} E${hit.number}` : hit.show_title, episodeId: hit.id });
      }
    } catch { /* the server checks again */ }
    setPhase("idle");
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); void choose(e.dataTransfer.files?.[0]); };

  const titleOk = !!preset || target !== "new" || c.title.trim().length > 0;
  const epOk = !!preset || !isSeries || (Number(c.season) >= 1 && Number(c.number) >= 1);
  const rightsOk = rights.grantor.trim().length >= 2 && rights.reference.trim().length >= 3 && rights.ok;
  const ready = !!file && !!orgId && titleOk && epOk && rightsOk && !busy && !dup && !(preset && !presetEp.data);

  /** Create what is missing, then start (or resume) the chunked upload with the rights grant in the same request. */
  const upload = async () => {
    if (!file) return;
    setErr(null);
    ctl.current = new AbortController();
    try {
      const i = ids.current;
      if (!i.session) {
        setPhase("creating");
        if (!i.episodeId) {
          if (preset) i.episodeId = preset;
          else {
            if (!i.showId) {
              if (existing) i.showId = existing.id;
              else i.showId = (await opsApi.createShow({ org_id: orgId, kind, title: c.title.trim(), title_ar: c.title_ar.trim() || null, description: c.description, year: c.year ? Number(c.year) : null, release_date: c.release || null })).id;
            }
            const sh = await opsApi.show(i.showId);
            const only = sh.seasons.flatMap((s) => s.episodes);
            if (sh.kind !== "series") i.episodeId = only[0]?.id;
            else i.episodeId = (await opsApi.createEpisode(i.showId, { season: Number(c.season), number: Number(c.number), title: c.epTitle.trim() || undefined, release_at: c.release ? new Date(c.release).toISOString() : null })).id;
          }
        }
        if (!i.episodeId) throw new OpsError(409, "no_episode", "This title has no episode to attach a video to.");
        const s = await opsApi.initUpload(i.episodeId, { filename: file.name, size: file.size, sha256: sha ?? undefined,
          rights: { grantor: rights.grantor.trim(), reference: `${rights.reference.trim()} | Operator confirmation by ${me.email} on ${new Date().toISOString().slice(0, 10)}: “${CONFIRM}”` } });
        if ("status" in s && s.status === "unchanged") { setErr(s.message); setPhase("idle"); return; }
        i.session = s as UploadSession;
      }
      setPhase("uploading");
      await sendChunks(file, i.session, setSent, ctl.current.signal);
      setPhase("finishing");
      await opsApi.completeUpload(i.session.id, false);
      i.session = undefined;
      setPhase("uploaded");
    } catch (e) {
      if (e instanceof OpsError && e.code === "cancelled") { setErr("Upload cancelled. Nothing was kept on the server."); ids.current.session = undefined; setSent(0); }
      else if (e instanceof OpsError && e.code === "duplicate_video") { const x = e.extra.existing_episode as { label?: string; episode_id?: string; id?: string } | undefined; setDup({ label: x?.label ?? "another episode", episodeId: x?.episode_id ?? x?.id }); ids.current.session = undefined; }
      else setErr(`${errMsg(e)}${ids.current.session ? " Choose “Retry upload” to continue from where it stopped." : ""}`);
      setPhase("idle");
    }
  };
  const cancel = async () => {
    ctl.current?.abort();
    const s = ids.current.session;
    if (s) { try { await opsApi.cancelUpload(s.id); } catch { /* already closed */ } }
  };
  const process = async () => {
    setPhase("processing");
    const j = await run(() => opsApi.analyse(ids.current.episodeId!), "Processing started.");
    setPhase(j ? "started" : "uploaded");
  };
  const reset = () => { ids.current = {}; setFile(null); setPhase("idle"); setSent(0); setErr(null); setDup(null); setC({ ...c, title: "", title_ar: "", description: "", year: "", release: "", epTitle: "" }); setRights({ grantor: "", reference: "", ok: false }); };

  if (meta.error) return <ErrorBox error={meta.error} retry={meta.reload} />;
  if (!meta.data || !orgs.data) return <p role="status" className="py-10 text-muted">Loading…</p>;
  const step = phase === "started" ? 3 : phase === "uploaded" || phase === "processing" ? 2 : 1;
  const resuming = !!ids.current.session && phase === "idle";
  return (
    <>
      <PageHead title="Upload Content" sub="Add a film, a series episode or a single video, send the file, then process it." />
      <Steps steps={[{ label: "Describe and send", state: step > 1 ? "done" : "current" }, { label: "Process video", state: step > 2 ? "done" : step === 2 ? "current" : "todo" }, { label: "Watch it in the queue", state: step === 3 ? "current" : "todo" }]} />
      <div className="mt-6">
        <FormRow title="Video" note={`MP4, MOV, MKV or WebM${maxMb ? `, up to ${maxMb} MB` : ""}. It is sent in ${Math.round(8)} MB parts, so a dropped connection resumes instead of starting over. The server reads the file before accepting it.`}>
          <div role="group" aria-label="Choose a video file" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
            className={cx("grid justify-items-center gap-2 rounded-[22px] border border-dashed px-6 py-10 text-center transition-colors duration-150", drag ? "border-gold bg-gold-deep" : "border-muted/50", busy && "opacity-50")}>
            <UploadCloud aria-hidden className="size-7 text-muted" />
            <p className="font-medium">Drop a video here</p>
            <input ref={picker} type="file" className="sr-only" tabIndex={-1} accept="video/mp4,video/quicktime,video/x-matroska,video/webm,.mp4,.mov,.mkv,.webm" disabled={busy} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} data-testid="video-input" />
            <Button variant="secondary" disabled={busy} onClick={() => picker.current?.click()}>Choose a file</Button>
          </div>
          {problem && <p role="alert" className="rounded-card border border-stop/60 bg-stop/10 px-3 py-2 text-sm">{problem}</p>}
          {dup && <p role="alert" className="rounded-card border border-gold/60 bg-gold-deep px-3 py-2 text-sm"><strong>Duplicate.</strong> This exact video is already attached to {dup.label}. {dup.episodeId && <Link className="underline underline-offset-4" href={`/studio/library/episodes/${dup.episodeId}`}>Open it</Link>} Choose a different file to continue.</p>}
          {file && preview && (
            <div className="grid gap-2">
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video src={preview} controls preload="metadata" className="max-h-80 w-full rounded-[16px] border border-hair bg-black" aria-label={`Preview of ${file.name}`} onLoadedMetadata={(e) => setInfo({ d: e.currentTarget.duration, w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} onError={() => setProblem("Your browser cannot play this file, so there is no preview. The server may still be able to read it.")} />
              <p className="text-sm text-muted [overflow-wrap:anywhere]">{file.name} · {mb(file.size)}{info && Number.isFinite(info.d) ? ` · ${Math.floor(info.d / 60)}:${String(Math.round(info.d % 60)).padStart(2, "0")} · ${info.w}×${info.h}` : ""}{phase === "checking" ? " · checking for duplicates…" : file.size > HASH_LIMIT ? " · too large to check here; the server checks for duplicates when the upload ends" : sha ? " · checked against stored videos" : ""}</p>
            </div>
          )}
        </FormRow>

        <FormRow title="Content" note="Who it belongs to and what it is. Arabic title and description are optional.">
          {preset ? (
            presetEp.data ? <p className="text-sm">Adding the video to <strong>{presetEp.data.show_title}{presetEp.data.show_kind === "series" ? ` · S${presetEp.data.season} E${presetEp.data.number}` : ""}</strong>. <Link className="underline underline-offset-4" href="/studio/upload">Upload something else</Link></p> : presetEp.error ? <ErrorBox error={presetEp.error} retry={presetEp.reload} /> : <p role="status" className="text-sm text-muted">Loading the episode…</p>
          ) : <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Production"><Select value={orgId} disabled={busy || !!ids.current.showId} onChange={(e) => { setOrg(e.target.value); setTarget("new"); }}>{orgs.data.items.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
              <Field label="Add to"><Select value={target} disabled={busy || !!ids.current.episodeId} onChange={(e) => setTarget(e.target.value)}><option value="new">A new title</option>{shown.map((s) => <option key={s.id} value={s.id}>{s.title} ({s.kind})</option>)}</Select></Field>
            </div>
            {target === "new" && <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Type"><Select value={kind} disabled={busy} onChange={(e) => setKind(e.target.value as ShowKind)}><option value="movie">Movie</option><option value="series">Series (episodes)</option><option value="standalone">Standalone video</option></Select></Field>
                <Field label="Title"><Input required value={c.title} maxLength={200} disabled={busy} onChange={(e) => setC({ ...c, title: e.target.value })} /></Field>
              </div>
              <details><summary className="cursor-pointer py-3 text-sm text-muted">Release date, Arabic title and description</summary>
              <div className="grid gap-3">
                <Field label="Release date (optional)"><Input type="date" value={c.release} disabled={busy} onChange={(e) => setC({ ...c, release: e.target.value })} /></Field>
                <Field label="Arabic title"><Input dir="rtl" lang="ar" value={c.title_ar} maxLength={200} disabled={busy} onChange={(e) => setC({ ...c, title_ar: e.target.value })} /></Field>
              <Field label="Description"><Textarea rows={3} value={c.description} maxLength={4000} disabled={busy} onChange={(e) => setC({ ...c, description: e.target.value })} /></Field>
              </div></details>
            </>}
            {isSeries && <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Season"><Input type="number" min={1} value={c.season} disabled={busy} onChange={(e) => setC({ ...c, season: e.target.value })} /></Field>
              <Field label="Episode number"><Input type="number" min={1} value={c.number} disabled={busy} onChange={(e) => setC({ ...c, number: e.target.value })} /></Field>
              <Field label="Episode title (optional)"><Input value={c.epTitle} maxLength={200} disabled={busy} onChange={(e) => setC({ ...c, epTitle: e.target.value })} /></Field>
            </div>}
          </>}
        </FormRow>

        <FormRow title="Rights" note="Your confirmation is stored with the permission, together with your email and today’s date, in the same step that starts the upload.">
          <Field label="Granted by" hint="Person or company."><Input value={rights.grantor} maxLength={200} disabled={busy || !!ids.current.session} onChange={(e) => setRights({ ...rights, grantor: e.target.value })} /></Field>
          <Field label="Reference" hint="Contract, email or licence number."><Input value={rights.reference} maxLength={1500} disabled={busy || !!ids.current.session} onChange={(e) => setRights({ ...rights, reference: e.target.value })} /></Field>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 shrink-0" checked={rights.ok} disabled={busy || !!ids.current.session} onChange={(e) => setRights({ ...rights, ok: e.target.checked })} /><span>{CONFIRM}</span></label>
        </FormRow>

        <FormRow title="Send and process">
          {err && <p role="alert" className="rounded-card border border-stop/60 bg-stop/10 px-3 py-2 text-sm">{err}</p>}
          {(phase === "uploading" || phase === "creating" || phase === "finishing") && (
            <div className="grid gap-2" aria-live="polite">
              <p className="text-sm">{phase === "creating" ? "Creating the entry and recording the rights…" : phase === "finishing" ? "Upload finished. The server is checking the file…" : `Uploaded ${file ? mb(sent) : ""} of ${file ? mb(file.size) : ""}`}</p>
              {phase !== "creating" && file && <Progress value={phase === "finishing" ? 1 : sent / file.size} label="Upload progress" />}
              {phase === "uploading" && <Button variant="secondary" className="justify-self-start" onClick={() => void cancel()}><Square aria-hidden className="size-4" />Cancel upload</Button>}
            </div>
          )}
          {phase === "idle" && <div className="flex flex-wrap items-center gap-3"><Button onClick={() => void upload()} disabled={!ready}>{resuming ? <><RotateCcw aria-hidden className="size-4" />Retry upload</> : "Upload video"}</Button>{!ready && <p className="text-sm text-muted">{!file ? "Choose a video." : dup ? "Choose a different video." : !titleOk ? "Add a title." : !epOk ? "Add a season and episode number." : !rightsOk ? "Fill in the rights and tick the confirmation." : ""}</p>}</div>}
          {phase === "checking" && <p role="status" className="text-sm text-muted">Checking for duplicates…</p>}
          {(phase === "uploaded" || phase === "processing") && (
            <div className="grid gap-3"><p className="flex items-center gap-2 text-sm"><Badge tone="good">Uploaded</Badge> The server accepted and read the video.</p>
              <div><Button busy={phase === "processing"} onClick={() => void process()}>Process video</Button></div></div>
          )}
          {phase === "started" && (
            <div className="grid gap-3"><p className="flex items-center gap-2 text-sm"><Badge tone="info">Processing</Badge> Shots, scenes and objects are being found.</p>
              <div className="flex flex-wrap gap-3"><Link href="/studio/queue" className={btn("primary")}>Open the queue</Link><Link href={`/studio/library/episodes/${ids.current.episodeId}`} className={btn("secondary")}>Open the episode</Link><Button variant="ghost" onClick={reset}>Upload another</Button></div></div>
          )}
        </FormRow>
      </div>
    </>
  );
}
