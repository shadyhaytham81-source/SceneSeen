"use client";
import { useState } from "react";
import { Download, ExternalLink } from "lucide-react";
import { money, type StudioEpisode } from "@sceneseen/api-client";
import { Button, ExactStamp, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun, useToast } from "@/lib/work/context";
import { fmtDateTime, fmtCtr, humanize } from "@/lib/work/format";
import { publishSentence } from "@/lib/work/insight";
import { download } from "@/lib/work/io";
import { Badge, ConfirmDialog, Gate, NoItems, Panel, Pic, Stat, type ConfirmSpec } from "../kit";

export function PublishTab({ ep, onChanged }: { ep: StudioEpisode; onChanged: () => void }) {
  const pv = useData(() => api.studio.preview(ep.id), [ep.id, ep.status, ep.objects.confirmed, ep.objects.suggested]);
  const pubs = useData(() => api.studio.publications(ep.id), [ep.id, ep.publication?.version, ep.status]);
  const ex = useData(() => api.studio.objects(ep.id, { identified: true, limit: 20 }), [ep.id, ep.status, ep.objects.confirmed]);
  const sample = ex.data?.items.find((i) => i.placement?.status === "approved") ?? null;
  const pid = sample?.placement?.product?.id;
  const prodQ = useData(() => (pid ? api.discover.products({ q: sample?.placement?.product?.title, limit: 20 }).catch(() => null) : Promise.resolve(null)), [pid]);
  const prod = prodQ.data?.items.find((x) => x.id === pid) ?? null;
  const price = prod ? money(prod.price, prod.currency, "en") : null;
  const { busy, run } = useRun();
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const after = () => { pubs.reload(); pv.reload(); onChanged(); };
  const missing = pv.data?.missing_rights ?? [];
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="What viewers would see">
        <Gate {...pv} retry={pv.reload} rows={2}>{(p) => (
          <div className="grid gap-4">
            <p className="text-xl leading-snug tracking-tight [text-wrap:balance]">{publishSentence(p)}</p>
            {missing.length > 0 && (ep.can_edit && missing.length === 1 && missing[0] === "publish" ? <PublishRight ep={ep} onDone={after} /> : <p role="alert" className="rounded-[14px] border border-gold/60 bg-gold-deep px-4 py-3 text-sm">Missing rights: {missing.map(humanize).join(", ")}. Add them under Video and rights before publishing.</p>)}
            {ep.can_edit ? (
              <div className="flex flex-wrap gap-2">
                <Button busy={busy} disabled={missing.length > 0} onClick={() => setConfirm({ title: ep.publication?.live ? "Publish a new version?" : "Publish this episode?", body: `Viewers will see ${p.exact} exact ${p.exact === 1 ? "product" : "products"} and ${p.brand_only} brand-only. Unreviewed detections and pending product identities stay private.`, confirm: "Publish", onConfirm: async () => { if (await run(() => api.studio.publish(ep.id), "Published.")) after(); } })}>{ep.publication?.live ? "Publish new version" : "Publish"}</Button>
                {ep.publication?.live && <Button variant="secondary" busy={busy} onClick={() => setConfirm({ title: "Unpublish this episode?", body: "The public pages and QR codes for this episode stop showing products at once. Versions are kept and you can publish again.", confirm: "Unpublish", danger: true, onConfirm: async () => { if (await run(() => api.studio.unpublish(ep.id), "Unpublished.")) after(); } })}>Unpublish</Button>}
              </div>
            ) : <p className="text-sm text-muted">Only owners and members of the production can publish.</p>}
            {ep.publication?.live && <a href={`/shows/${ep.show.slug}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm underline underline-offset-2"><ExternalLink aria-hidden className="size-4" />Open the public page</a>}
          </div>
        )}</Gate>
      </Panel>
      <Panel title="What viewers see for a verified product" className="xl:col-span-2">
        {!sample?.placement ? <p className="text-sm text-muted">No verified product yet. When a verifier approves an identification, its card appears here exactly as viewers will see it.</p> : (
          <div aria-label="Preview, not clickable" className="pointer-events-none grid max-w-md gap-3 rounded-[20px] border-2 border-gold bg-raised p-3 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-4">
            <Pic src={prod?.image_url ?? sample.crop_url} alt={`In the episode: ${sample.label}`} className="aspect-[4/3] rounded-[14px] sm:aspect-[4/5]" />
            <div className="grid min-w-0 content-start gap-1.5">
              <ExactStamp by={sample.placement.evidence_kind} />
              <h4 className="text-lg font-bold leading-tight tracking-tight">{prod?.title ?? sample.placement.product?.title ?? sample.placement.brand ?? sample.label}</h4>
              <p className="text-xs text-muted">{prod?.brand.name ?? sample.placement.brand}{sample.placement.variant ? ` · ${sample.placement.variant.name}` : ""}</p>
              {price && <p className="text-lg font-bold tabular-nums"><bdi>{price}</bdi></p>}
              <span aria-hidden className="mt-1 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-gold font-semibold text-gold-ink">Shop now</span>
            </div>
          </div>
        )}
      </Panel>
      <Panel title="Versions">
        <Gate {...pubs} retry={pubs.reload} rows={2} empty={pubs.data && pubs.data.items.length === 0 ? <NoItems title="Not published yet">Each publish saves a version you can return to.</NoItems> : undefined}>{(d) => (
          <ul className="divide-y divide-hair">
            {d.items.map((v) => (
              <li key={v.version} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span><span className="font-medium">Version {v.version}</span> {v.current && <Badge tone="good">Current</Badge>}<span className="block text-muted">{fmtDateTime(v.created_at)} · {v.counts.exact} exact · {v.counts.objects} objects · {v.counts.scenes} scenes</span></span>
                {ep.can_edit && !v.current && <Button size="sm" variant="secondary" onClick={() => setConfirm({ title: `Go back to version ${v.version}?`, body: "Viewers see that version again. Your current work is not lost.", confirm: "Roll back", danger: true, onConfirm: async () => { if (await run(() => api.studio.rollback(ep.id, v.version), `Rolled back to version ${v.version}.`)) after(); } })}>Roll back</Button>}
              </li>
            ))}
          </ul>
        )}</Gate>
      </Panel>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}

export function ExportTab({ ep }: { ep: StudioEpisode }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const go = async (ext: "csv" | "json") => { setBusy(ext); try { await download(api.studio.exportPath(ep.id, ext), `sceneseen-s${ep.season}e${ep.number}.${ext}`); } catch (e) { toast.error(e); } finally { setBusy(null); } };
  return (
    <Panel title="Export the object list">
      <p className="mb-3 max-w-prose text-sm">One row per object that is not removed: what it is, when it appears, how it was reviewed and, if identified, the brand and product with the kind of evidence. Use the CSV in a spreadsheet and the JSON in other tools.</p>
      <div className="flex flex-wrap gap-2">{(["csv", "json"] as const).map((e) => <Button key={e} variant="secondary" busy={busy === e} onClick={() => void go(e)}><Download aria-hidden className="size-4" />Download {e.toUpperCase()}</Button>)}</div>
    </Panel>
  );
}

export function Developer({ ep }: { ep: StudioEpisode }) {
  const ev = useData(() => api.studio.evaluation(ep.id), [ep.id, ep.analysis_version]);
  return (
    <Panel title="How well did the analysis do?">
      <Gate {...ev} retry={ev.reload} rows={3}>{(e) => (
        <div className="grid gap-5">
          <p role="note" className="rounded-card bg-text/5 px-3 py-2 text-sm">{e.note}</p>
          <div className="grid grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4">
            <Stat label="Decided by people" value={e.decided} /><Stat label="Kept share" value={e.kept_share === null ? "–" : fmtCtr(e.kept_share)} hint={e.kept_share === null ? "Nothing decided yet" : "Confirmed out of decided"} /><Stat label="Added by people" value={e.added_by_people} hint="Missed by the system" />
            {(Object.keys(e.totals) as (keyof typeof e.totals)[]).map((k) => <Stat key={k} label={humanize(k)} value={e.totals[k]} />)}
          </div>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="mb-1 text-left text-sm font-medium">By kind of object</caption>
            <thead><tr><th scope="col">Kind</th>{(Object.keys(e.totals) as string[]).map((k) => <th key={k} scope="col" className="num">{humanize(k)}</th>)}</tr></thead>
            <tbody>{Object.entries(e.by_type).map(([k, v]) => <tr key={k}><th scope="row" className="font-normal">{humanize(k)}</th>{(Object.keys(e.totals) as (keyof typeof v)[]).map((r) => <td key={r} className="num">{v[r] ?? 0}</td>)}</tr>)}</tbody></table></div>
          {Object.keys(e.edits).length > 0 && <div><p className="mb-1 text-sm font-medium">Edits made by people</p><ul className="flex flex-wrap gap-2 text-sm">{Object.entries(e.edits).map(([k, v]) => <li key={k}><Badge>{humanize(k)}: {v}</Badge></li>)}</ul></div>}
        </div>
      )}</Gate>
    </Panel>
  );
}

/** The one right publishing needs, recorded where it is needed: who allows public pages, and where that is written down. */
function PublishRight({ ep, onDone }: { ep: StudioEpisode; onDone: () => void }) {
  const { busy, run } = useRun();
  const [f, setF] = useState({ grantor: "", reference: "" });
  return (
    <form className="grid gap-3 rounded-[18px] border border-gold/60 bg-gold-deep/60 p-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.studio.grant(ep.id, "publish", { grantor: f.grantor.trim(), reference: f.reference.trim() }), "Publishing right recorded.")) onDone(); }}>
      <p className="text-sm"><span className="font-medium">Before anything goes public, record who allows it.</span> <span className="text-muted">Viewers will see this episode&apos;s confirmed products on SceneSeen.</span></p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Allowed by" hint="Person or company that holds the rights."><Input required minLength={2} maxLength={200} value={f.grantor} onChange={(e) => setF({ ...f, grantor: e.target.value })} /></Field>
        <Field label="Where it is written down" hint="Contract number, email or licence."><Input required minLength={3} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
      </div>
      <div><Button type="submit" size="sm" busy={busy}>Record publishing right</Button></div>
    </form>
  );
}
