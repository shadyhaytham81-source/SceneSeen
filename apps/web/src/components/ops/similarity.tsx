"use client";
import { Check, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { money, timecode } from "@sceneseen/api-client";
import { Button, Field, Input, Select, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { opsApi } from "@/lib/ops/api";
import { epLabel, useEpisodes } from "@/lib/ops/episodes";
import type { SimilarityResult } from "@/lib/ops/types";
import { useData } from "@/lib/use-data";
import { errMsg, humanize } from "@/lib/work/format";
import { Badge, Gate, PageHead, Panel, Pic, Tabs, Thumb } from "../work/kit";
import { ImageDrop } from "./imagedrop";

type Mark = "relevant" | "irrelevant";
const KEY = "sceneseen.ops.similarity.marks.v1";
const load = (): Record<string, Mark> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Mark>; } catch { return {}; } };

export function SimilarityLab() {
  const [src, setSrc] = useState<"upload" | "object">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [episode, setEpisode] = useState(""); const [objectId, setObjectId] = useState("");
  const [brandIds, setBrandIds] = useState<string[]>([]);
  const [umbrella, setUmbrella] = useState(""); const [type, setType] = useState(""); const [model, setModel] = useState("");
  const [k, setK] = useState("6"); const [min, setMin] = useState(""); const [unfiltered, setUnfiltered] = useState(false); const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<{ r: SimilarityResult; key: string; queryImg: string | null; wall: number } | null>(null);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  useEffect(() => setMarks(load()), []);

  const eps = useEpisodes();
  const brands = useData(() => opsApi.brands({ limit: 100 }), []);
  const facets = useData(() => api.discover.facets(), []);
  const models = useData(() => opsApi.similarityModels(), []);
  const objs = useData(() => (episode ? api.studio.objects(episode, { limit: 100 }) : Promise.resolve(null)), [episode]);
  const det = useData(() => (episode && objectId ? api.studio.object(episode, objectId) : Promise.resolve(null)), [episode, objectId]);
  const occ = useMemo(() => det.data?.occurrences.find((o) => o.observed && o.crop_url) ?? det.data?.occurrences.find((o) => o.crop_url) ?? null, [det.data]);
  const types = (facets.data?.umbrellas ?? []).filter((u) => !umbrella || u.id === umbrella).flatMap((u) => u.types);
  const installed = (models.data?.models ?? []).filter((m) => m.installed);
  const can = src === "upload" ? !!file : !!occ;

  const run = async () => {
    setBusy(true); setErr(null); setRes(null);
    const t = performance.now();
    try {
      const r = await opsApi.similarity({ image: src === "upload" ? file ?? undefined : undefined, occurrence_id: src === "object" ? occ?.id : undefined, brand_ids: brandIds, umbrella: umbrella || undefined, type: type || undefined, model: model || undefined, k: Math.min(50, Math.max(1, Number(k) || 6)), min_similarity: min === "" ? null : Number(min), unfiltered, include_hidden: hidden });
      const key = src === "upload" && file ? `upload:${file.name}:${file.size}:${file.lastModified}` : `occ:${occ?.id}`;
      setRes({ r, key, queryImg: src === "upload" ? null : occ?.crop_url ?? null, wall: Math.round(performance.now() - t) });
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const mark = (pid: string, m: Mark) => {
    if (!res) return;
    const id = `${res.key}::${res.r.model}::${pid}`;
    const next = { ...marks }; if (next[id] === m) delete next[id]; else next[id] = m;
    setMarks(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or blocked: the mark stays on screen only */ }
  };
  const mine = res ? res.r.results.map((x) => marks[`${res.key}::${res.r.model}::${x.product.id}`]) : [];
  const rel = mine.filter((m) => m === "relevant").length, irr = mine.filter((m) => m === "irrelevant").length;
  const toggleBrand = (id: string) => setBrandIds((b) => (b.includes(id) ? b.filter((x) => x !== id) : [...b, id]));

  return (
    <>
      <PageHead title="Similarity Lab" sub="Rank catalogue products for a picture and judge how good the ranking is." />
      <div className="grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <form className="grid content-start gap-4" onSubmit={(e) => { e.preventDefault(); void run(); }} aria-label="Search settings">
          <Tabs label="Query source" bare value={src} onChange={(v) => { setSrc(v); setRes(null); }} tabs={[{ id: "upload", label: "Upload an image" }, { id: "object", label: "Pick an object" }]} />
          {src === "upload" ? <ImageDrop file={file} onFile={setFile} label="Query image" disabled={busy} /> : (
            <div className="grid gap-3">
              <Field label="Episode"><Select value={episode} onChange={(e) => { setEpisode(e.target.value); setObjectId(""); }}><option value="">Choose an episode</option>{(eps.data?.items ?? []).filter((e) => e.status !== "draft").map((x) => <option key={x.id} value={x.id}>{epLabel(x)}</option>)}</Select></Field>
              {episode && <Gate {...objs} retry={objs.reload} empty={objs.data && objs.data.items.length === 0 ? <p className="text-sm text-muted">This episode has no detected objects.</p> : undefined}>{(o) => (
                <ul className="grid max-h-64 gap-1 overflow-y-auto pr-1" aria-label="Detected objects">{o.items.map((i) => <li key={i.id}><button type="button" aria-pressed={objectId === i.id} onClick={() => setObjectId(i.id)} className={cx("flex min-h-12 w-full items-center gap-3 rounded-[14px] p-1.5 text-left text-sm", objectId === i.id ? "bg-gold-deep text-gold" : "hover:bg-text/[.04]")}><Pic src={i.crop_url} alt="" className="size-11 shrink-0 rounded-[10px]" /><span className="min-w-0"><span className="block truncate font-medium">{i.label}</span><span className="tc text-muted">{i.first_seen !== null ? timecode(i.first_seen) : "–"} · {i.type_id}</span></span></button></li>)}</ul>
              )}</Gate>}
              {objectId && det.loading && !det.data && <p role="status" className="text-xs text-muted">Loading crops…</p>}
              {objectId && det.data && !occ && <p role="alert" className="text-sm text-stop">This object has no saved crop to search with.</p>}
            </div>
          )}
          <Field label="Embedding model" hint={models.data ? `Active: ${models.data.active}` : undefined}><Select value={model} onChange={(e) => setModel(e.target.value)}><option value="">Active model</option>{installed.map((m) => <option key={m.id} value={m.id}>{m.id}{m.active ? " (active)" : ""} · floor {m.similarity_floor}</option>)}</Select></Field>
          {models.data && models.data.models.some((m) => !m.installed) && <p className="-mt-2 text-xs text-muted">Not installed on this server: {models.data.models.filter((m) => !m.installed).map((m) => m.id).join(", ")}.</p>}
          <div className="grid grid-cols-2 gap-3"><Field label="Group"><Select value={umbrella} onChange={(e) => { setUmbrella(e.target.value); setType(""); }}><option value="">Any</option>{(facets.data?.umbrellas ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
            <Field label="Type"><Select value={type} onChange={(e) => setType(e.target.value)}><option value="">From the query</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field></div>
          <fieldset className="grid gap-1"><legend className="mb-1 text-sm font-medium">Brands <span className="font-normal text-muted">{brandIds.length ? `(${brandIds.length} chosen)` : "(all)"}</span></legend>
            <div className="max-h-36 overflow-y-auto rounded-[14px] border border-hair p-2">{(brands.data?.items ?? []).map((b) => <label key={b.id} className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={brandIds.includes(b.id)} onChange={() => toggleBrand(b.id)} />{b.name}</label>)}{brands.data?.items.length === 0 && <p className="text-sm text-muted">No brands yet.</p>}</div></fieldset>
          <div className="grid grid-cols-2 gap-3"><Field label="Results (k)"><Input type="number" min={1} max={50} value={k} onChange={(e) => setK(e.target.value)} /></Field><Field label="Minimum cosine" hint="Empty = model floor"><Input type="number" min={-1} max={1} step="0.01" value={min} onChange={(e) => setMin(e.target.value)} /></Field></div>
          <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="size-4" checked={unfiltered} onChange={(e) => setUnfiltered(e.target.checked)} />Ignore the product-type rule</label>
          <label className="flex min-h-9 items-center gap-3 text-sm"><input type="checkbox" className="size-4" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />Include hidden products</label>
          <div><Button type="submit" busy={busy} disabled={!can}>Find similar products</Button></div>
        </form>

        <div className="min-w-0" aria-live="polite">
          {busy && <p role="status" className="text-sm text-muted">Embedding the picture and searching the catalogue…</p>}
          {err && <p role="alert" className="rounded-card border border-stop/60 bg-stop/10 px-3 py-2 text-sm">{err}</p>}
          {!busy && !err && !res && <p className="text-sm text-muted">Choose a picture and run the search. Results appear here, ranked.</p>}
          {res && (
            <div className="grid gap-6">
              <Panel bare title="Search summary">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                  {([["Model", <span key="m" className="tc [overflow-wrap:anywhere]">{res.r.model_version}</span>], ["Candidates searched", res.r.candidate_count.toLocaleString("en")], ["Cosine floor", res.r.similarity_floor === null ? "–" : res.r.similarity_floor.toFixed(2)], ["Total latency", `${res.r.latency_ms.total} ms`], ["Decode", `${res.r.latency_ms.decode} ms`], ["Embed", `${res.r.latency_ms.embed} ms`], ["Search", `${res.r.latency_ms.search} ms`], ["Round trip", `${res.wall} ms`]] as [string, React.ReactNode][]).map(([a, b]) => <div key={a}><dt className="text-xs text-muted">{a}</dt><dd className="tabular-nums">{b}</dd></div>)}
                </dl>
                <p className="mt-3 text-xs text-muted">Query: {res.r.query.label || "uploaded picture"}{res.r.query.type ? ` · type ${humanize(res.r.query.type)}` : ""}{res.r.query.color ? ` · ${res.r.query.color}` : ""}{res.r.is_active_model ? "" : " · not the active model"}. Scores are cosine similarity, not a probability.</p>
                {res.r.message && <p className="mt-2 text-sm">{res.r.message}</p>}
              </Panel>
              <div className="grid items-start gap-4 sm:grid-cols-[10rem_minmax(0,1fr)] lg:grid-cols-[12rem_minmax(0,1fr)]">
                <figure className="grid content-start gap-1.5">{src === "upload" && file ? <UploadThumb file={file} /> : <Pic src={res.queryImg} alt="Query crop" className="aspect-square w-full rounded-[14px]" />}<figcaption className="text-xs text-muted">Query</figcaption></figure>
                {res.r.results.length === 0 ? <p className="self-center text-sm text-muted">No product reached the similarity floor. Lower “Minimum cosine”, ignore the type rule, or check the brand and type filters.</p> : (
                  <ol className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(12.5rem,1fr))]" aria-label="Ranked results">{res.r.results.map((x) => { const m = marks[`${res.key}::${res.r.model}::${x.product.id}`]; return (
                    <li key={x.product.id} className={cx("grid content-start gap-2 rounded-[16px] border p-2.5 text-sm", m === "relevant" ? "border-go/60" : m === "irrelevant" ? "border-stop/50 opacity-80" : "border-hair")}>
                      <div className="relative"><Thumb src={x.product.image_url} className="aspect-square w-full rounded-[12px]" /><span className="tc absolute left-2 top-2 rounded-md bg-canvas/85 px-1.5 py-0.5">#{x.rank}</span></div>
                      <div className="min-w-0"><p className="truncate font-medium" title={x.product.title}>{x.product.title}</p><p className="truncate text-xs text-muted">{x.product.brand.name}{x.product.price !== null ? ` · ${money(x.product.price, x.product.currency)}` : ""}</p></div>
                      <p className="flex flex-wrap items-center gap-2"><span className="tabular-nums font-medium">{x.similarity.toFixed(3)}</span><span className="text-xs text-muted">cosine, not a probability</span><Badge tone={x.tier === "strict" ? "info" : "idle"}>{x.tier === "strict" ? "Same type" : "Broader type"}</Badge></p>
                      <div className="flex flex-wrap gap-2" role="group" aria-label={`Judge ${x.product.title}`}>
                        <Button size="sm" variant="secondary" className={m === "relevant" ? "border-go bg-go/15 text-go" : ""} aria-pressed={m === "relevant"} onClick={() => mark(x.product.id, "relevant")}><Check aria-hidden className="size-4" />Relevant</Button>
                        <Button size="sm" variant="secondary" className={m === "irrelevant" ? "border-stop bg-stop/10 text-stop" : ""} aria-pressed={m === "irrelevant"} onClick={() => mark(x.product.id, "irrelevant")}><X aria-hidden className="size-4" />Not relevant</Button>
                      </div></li>); })}</ol>
                )}
              </div>
              <p className="text-sm" role="status">{rel + irr === 0 ? "Mark results to see how many are right." : `Marked ${rel + irr} of ${res.r.results.length}: ${rel} relevant, ${irr} not relevant${rel + irr > 0 ? ` (${Math.round((100 * rel) / (rel + irr))}% of the marked ones)` : ""}.`} <span className="text-muted">Marks are saved only in this browser (localStorage); the platform has no API for them yet.</span></p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function UploadThumb({ file }: { file: File }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { const x = URL.createObjectURL(file); setU(x); return () => URL.revokeObjectURL(x); }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return u ? <img src={u} alt="Query image" className="aspect-square w-full rounded-[14px] bg-raised object-contain" /> : null;
}
