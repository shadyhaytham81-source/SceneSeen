"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download } from "lucide-react";
import type { Instance, StudioEpisode } from "@sceneseen/api-client";
import { Button, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useToast } from "@/lib/work/context";
import { download } from "@/lib/work/io";
import { COUNTED, clock, onScreen, screenTime } from "@/lib/work/screen-time";
import { Badge, Gate, NoItems, Thumb } from "../kit";

/** Every object of the episode: the list endpoint pages at 200. */
async function allObjects(id: string): Promise<Instance[]> {
  const out: Instance[] = [];
  for (let offset = 0; ; offset += 200) {
    const p = await api.studio.objects(id, { limit: 200, offset });
    out.push(...p.items);
    if (!p.items.length || out.length >= p.total) return out;
  }
}

type Key = "label" | "first" | "appearances" | "seconds" | "confidence";
const COLS: { id: Key; label: string; num?: boolean }[] = [
  { id: "label", label: "Object" }, { id: "first", label: "First seen", num: true }, { id: "appearances", label: "Shots", num: true },
  { id: "seconds", label: "On screen", num: true }, { id: "confidence", label: "AI confidence", num: true },
];

/** What the analysis found in one episode, from the real objects, shots and reviews. */
export function ResultsSummary({ ep, goReview }: { ep: StudioEpisode; goReview: (id?: string) => void }) {
  const d = useData(async () => {
    const [tl, objs] = await Promise.all([api.studio.timeline(ep.id), allObjects(ep.id)]);
    return { tl, objs };
  }, [ep.id, ep.analysis_version, ep.objects.suggested, ep.objects.confirmed]);
  return (
    <Gate {...d} retry={d.reload} rows={5}>
      {({ tl, objs }) => {
        if (!tl.shots.length) return <NoItems title="No results yet">Upload the video and run the analysis. Its results appear here.</NoItems>;
        return <Results ep={ep} tl={tl} objs={objs} goReview={goReview} />;
      }}
    </Gate>
  );
}

function Results({ ep, tl, objs, goReview }: { ep: StudioEpisode; tl: Awaited<ReturnType<typeof api.studio.timeline>>; objs: Instance[]; goReview: (id?: string) => void }) {
  const runtime = tl.duration ?? ep.duration ?? null;
  const st = useMemo(() => screenTime(objs, tl.shots, runtime), [objs, tl.shots, runtime]);
  const counted = objs.filter((o) => COUNTED.includes(o.review));
  const byId = new Map(objs.map((o) => [o.id, o] as const));
  const identified = counted.filter((o) => o.placement?.status === "approved" && o.placement.product?.id);
  const brands = new Set(identified.map((o) => o.placement!.brand).filter(Boolean));
  const conf = counted.map((o) => o.detection_confidence).filter((c): c is number => c !== null);
  const avg = conf.length ? conf.reduce((a, b) => a + b, 0) / conf.length : null;
  const top = [...st.rows].sort((a, b) => b.seconds - a.seconds).slice(0, 8);
  const most = Math.max(1, ...top.map((r) => r.seconds));
  return (
    <div className="grid gap-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="kicker">Analysis results</p><p className="mt-1 text-muted">Runtime {runtime ? clock(runtime) : "unknown"} · {ep.objects.suggested ?? 0} still to review</p></div>
        <Export ep={ep} />
      </div>

      <dl className="grid gap-px overflow-hidden rounded-[22px] border border-hair bg-hair sm:grid-cols-2 xl:grid-cols-4">
        <Card k="Scenes" v={tl.scenes.length} note={`${tl.shots.length} shots, ${new Set(tl.shots.map((s) => s.unique_group ?? s.id)).size} unique camera set-ups`} />
        <Card k="Objects in play" v={counted.length} note={`${identified.length ? `${identified.length} identified as products, across ${brands.size} ${brands.size === 1 ? "brand" : "brands"}` : "None identified as a product yet"}${objs.length > counted.length ? `. ${objs.length - counted.length} set aside as not commercial or removed` : ""}`} gold={identified.length > 0} />
        <Card k="Object time on screen" v={onScreen(st.any)} note={st.share !== null ? `${Math.round(st.share * 100)}% of the runtime has at least one object` : "Runtime unknown"} />
        <Card k="Average AI confidence" v={avg === null ? "–" : `${Math.round(avg * 100)}%`} note="How sure the detector is about the kind of object. It does not confirm a product." />
      </dl>

      {top.length > 0 && (
        <section aria-labelledby="bars-h">
          <h2 id="bars-h" className="text-lg font-medium">Screen time per object</h2>
          <p className="mb-5 mt-1 max-w-prose text-sm text-muted">The shots each object appears in, added up. Gaps between appearances are not counted. It is an upper bound: an object may not be visible for the whole shot.</p>
          <ul className="grid gap-3">
            {top.map((r) => (
              <li key={r.id} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_4.5rem] items-center gap-4 text-sm">
                <button type="button" onClick={() => goReview(r.id)} className="truncate text-left hover:underline hover:underline-offset-4" title={r.label}>{r.label}</button>
                <span aria-hidden className="h-3 overflow-hidden rounded-full bg-text/[.07]"><span className={cx("block h-full rounded-full", r.review === "confirmed" ? "bg-gold" : "bg-gold/45")} style={{ width: `${(r.seconds / most) * 100}%` }} /></span>
                <span className="tc text-right tabular-nums">{onScreen(r.seconds)}</span>
              </li>
            ))}
          </ul>
          <p className="tc mt-3 flex items-center gap-4 text-muted" aria-hidden><span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-gold" />Confirmed</span><span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-gold/45" />Needs review</span></p>
        </section>
      )}

      <Table rows={st.rows.map((r) => ({ ...r, confidence: byId.get(r.id)?.detection_confidence ?? null, placement: byId.get(r.id)?.placement ?? null }))} goReview={goReview} />
    </div>
  );
}

function Card({ k, v, note, gold }: { k: string; v: React.ReactNode; note: string; gold?: boolean }) {
  return (
    <div className="bg-canvas p-5">
      <dt className="text-sm text-muted">{k}</dt>
      <dd className="title mt-2 text-3xl tabular-nums">{v}</dd>
      <dd className={cx("mt-2 text-sm", gold ? "text-gold" : "text-muted")}>{note}</dd>
    </div>
  );
}

type TRow = ReturnType<typeof screenTime>["rows"][number] & { confidence: number | null; placement: Instance["placement"] };

function Table({ rows, goReview }: { rows: TRow[]; goReview: (id?: string) => void }) {
  const [sort, setSort] = useState<{ k: Key; desc: boolean }>({ k: "seconds", desc: true });
  const sorted = useMemo(() => {
    const v = (r: TRow) => (sort.k === "label" ? r.label.toLowerCase() : sort.k === "confidence" ? r.confidence ?? -1 : sort.k === "first" ? r.first : r[sort.k]);
    return [...rows].sort((a, b) => { const x = v(a), y = v(b); const c = x < y ? -1 : x > y ? 1 : 0; return sort.desc ? -c : c; });
  }, [rows, sort]);
  if (!rows.length) return <NoItems title="No objects to count">Removed and not-commercial objects are left out of the results.</NoItems>;
  return (
    <section aria-labelledby="tbl-h">
      <h2 id="tbl-h" className="text-lg font-medium">Detected objects</h2>
      <p className="mb-4 mt-1 text-sm text-muted">Choose a column to sort. Choose an object to inspect it in Review.</p>
      <div className="w-scroll" tabIndex={0} role="region" aria-label="Detected objects">
        <table className="w-full min-w-[40rem] text-sm">
          <thead><tr className="border-b border-hair text-left text-muted">
            {COLS.map((c) => (
              <th key={c.id} scope="col" aria-sort={sort.k === c.id ? (sort.desc ? "descending" : "ascending") : "none"} className={cx("pb-2 font-normal", c.num && "text-right")}>
                <button type="button" onClick={() => setSort((s) => ({ k: c.id, desc: s.k === c.id ? !s.desc : c.id !== "label" && c.id !== "first" }))} className={cx("inline-flex items-center gap-1 hover:text-text", sort.k === c.id && "text-text")}>
                  {c.label}{sort.k === c.id && (sort.desc ? <ArrowDown aria-hidden className="size-3.5" /> : <ArrowUp aria-hidden className="size-3.5" />)}
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id} className="border-b border-hair">
                <td className="py-2.5 pr-3">
                  <button type="button" onClick={() => goReview(r.id)} className="flex min-w-0 items-center gap-3 text-left">
                    <Thumb src={r.crop_url} alt="" className="size-10 shrink-0 rounded-lg" />
                    <span className="min-w-0"><span className="block truncate font-medium hover:underline hover:underline-offset-4">{r.label}</span>
                      <span className="mt-0.5 flex gap-1.5">{r.placement?.status === "approved" ? <Badge tone="warn">{r.placement.product?.title ?? r.placement.brand}</Badge> : r.review === "confirmed" ? <Badge tone="good">Confirmed</Badge> : <Badge>Needs review</Badge>}</span></span>
                  </button>
                </td>
                <td className="tc py-2.5 text-right tabular-nums">{clock(r.first)}</td>
                <td className="tc py-2.5 text-right tabular-nums">{r.appearances}</td>
                <td className="tc py-2.5 text-right tabular-nums">{onScreen(r.seconds)}</td>
                <td className="tc py-2.5 text-right tabular-nums text-muted">{r.confidence === null ? "Added by a person" : `${Math.round(r.confidence * 100)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Export({ ep }: { ep: StudioEpisode }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (ext: "csv" | "json") => { setBusy(ext); try { await download(api.studio.exportPath(ep.id, ext), `sceneseen-s${ep.season}e${ep.number}.${ext}`); } catch (e) { toast.error(e); } finally { setBusy(null); } };
  return (
    <div role="group" aria-label="Export report" className="flex items-center gap-2">
      <span className="text-sm text-muted">Export</span>
      {(["csv", "json"] as const).map((x) => <Button key={x} size="sm" variant={x === "csv" ? "primary" : "secondary"} busy={busy === x} onClick={() => void go(x)}><Download aria-hidden className="size-4" />{x.toUpperCase()}</Button>)}
    </div>
  );
}
