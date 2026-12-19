"use client";
import { useEffect, useState, type RefObject } from "react";
import { Check, Crosshair, GitMerge, Scissors, Trash2, Undo2 } from "lucide-react";
import { timecode, type Instance, type InstanceDetail, type ObjectType, type Occurrence, type StudioEpisode } from "@sceneseen/api-client";
import { Button, Field, Input, Select, SimilarTag, UnknownTag, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useRun } from "@/lib/work/context";
import { fmtDateTime, humanize, similarityText } from "@/lib/work/format";
import { Badge, ConfirmDialog, Pic, type ConfirmSpec } from "../kit";
import { Identify, type IdentifyHandle } from "./identify";

export const reviewTone = (r: Instance["review"]) => (r === "confirmed" ? "good" : r === "suggested" ? "info" : r === "removed" ? "bad" : "idle") as "good" | "info" | "bad" | "idle";
export const reviewText: Record<Instance["review"], string> = { suggested: "Suggested", confirmed: "Confirmed", not_commercial: "Not commercial", removed: "Removed" };

export interface InspectorProps {
  ep: StudioEpisode; inst: InstanceDetail; others: Instance[]; types: ObjectType[];
  onChanged: () => void; onSelect: (id: string) => void; onSeek: (o: Occurrence) => void; identifyRef: RefObject<IdentifyHandle | null>;
}
export function Inspector({ ep, inst, others, types, onChanged, onSelect, onSeek, identifyRef }: InspectorProps) {
  const { busy, run } = useRun();
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const [label, setLabel] = useState(inst.label);
  const [picked, setPicked] = useState<string[]>([]);
  const [mergeId, setMergeId] = useState("");
  useEffect(() => { setLabel(inst.label); setPicked([]); setMergeId(""); }, [inst.id, inst.label]);
  const edit = ep.can_verify;
  const patch = async (b: { review?: Instance["review"]; label?: string; type_id?: string }, ok: string) => { if (await run(() => api.studio.updateObject(ep.id, inst.id, b), ok)) onChanged(); };
  const merge = others.filter((o) => o.id !== inst.id && o.type_id === inst.type_id && o.review !== "removed");
  const locked = !!inst.placement || !!inst.pending;
  return (
    <div className="grid gap-5 2xl:block 2xl:columns-2 2xl:gap-10 2xl:[&>*]:mb-6 2xl:[&>*]:break-inside-avoid">
      <div className="flex gap-3">
        <Pic src={inst.crop_url} alt={`Crop of ${inst.label}`} className="size-24 shrink-0 rounded-frame" />
        <div className="grid min-w-0 content-start gap-1.5">
          <h3 className="title text-lg [overflow-wrap:anywhere]">{inst.label}</h3>
          <p className="flex flex-wrap gap-1.5"><Badge tone={reviewTone(inst.review)}>{reviewText[inst.review]}</Badge><Badge>{inst.origin === "human" ? "Added by a person" : "Found by the system"}</Badge><Badge>{humanize(inst.category)}</Badge></p>
          <p className="text-sm text-muted">{inst.appearances} {inst.appearances === 1 ? "appearance" : "appearances"}{inst.first_seen !== null && <> · first at <span className="tc">{timecode(inst.first_seen)}</span></>}</p>
          {!inst.placement && !inst.pending && <UnknownTag />}
        </div>
      </div>

      {edit ? (
        <div className="flex flex-wrap gap-2">
          {inst.review === "removed" || inst.review === "not_commercial" ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => patch({ review: "suggested" }, "Restored.")}><Undo2 aria-hidden className="size-4" />Restore</Button>
            : <Button size="sm" variant="secondary" disabled={busy || locked} title={locked ? "Revoke the identification first" : undefined} onClick={() => setConfirm({ title: "Remove this object?", body: "It disappears from review and from the published episode. You can restore it from the Removed filter.", confirm: "Remove", danger: true, onConfirm: () => patch({ review: "removed" }, "Removed.") })}><Trash2 aria-hidden className="size-4" />Remove</Button>}
        </div>
      ) : <p className="text-sm text-muted">View only: your role cannot change objects.</p>}

      {edit && (
        <div className="@container"><form className="grid gap-2 @lg:grid-cols-[1fr_1fr_auto] @lg:items-start" onSubmit={(e) => { e.preventDefault(); if (label.trim() && label.trim() !== inst.label) void patch({ label: label.trim() }, "Renamed."); }}>
          <Field label="Name"><Input value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} /></Field>
          <Field label="Kind" hint={locked ? "Revoke the identification to change the kind." : undefined}>
            <Select value={inst.type_id} disabled={busy || locked} onChange={(e) => void patch({ type_id: e.target.value }, "Kind changed.")}>
              {!types.some((t) => t.id === inst.type_id) && <option value={inst.type_id}>{humanize(inst.type_id)}</option>}
              {types.map((t) => <option key={t.id} value={t.id}>{t.category_name}: {t.label}</option>)}
            </Select>
          </Field>
          <Button type="submit" variant="secondary" className="@lg:mt-7" disabled={busy || !label.trim() || label.trim() === inst.label}>Rename</Button>
        </form></div>
      )}

      <section aria-labelledby="occ-h">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h4 id="occ-h" className="text-sm font-semibold">Appearances</h4>
          {edit && inst.occurrences.length > 1 && <Button size="sm" variant="secondary" disabled={busy || picked.length === 0 || picked.length >= inst.occurrences.length}
            onClick={() => setConfirm({ title: "Split into a new object?", body: `${picked.length} selected ${picked.length === 1 ? "appearance moves" : "appearances move"} to a new object. The new object has no identification.`, confirm: "Split", onConfirm: async () => { const r = await run(() => api.studio.splitObject(ep.id, inst.id, picked), "Split done."); if (r) { setPicked([]); onChanged(); onSelect(r.new.id); } } })}><Scissors aria-hidden className="size-4" />Split selected ({picked.length})</Button>}
        </div>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
          {inst.occurrences.map((o) => (
            <li key={o.id} className={cx("rounded-card border p-1", picked.includes(o.id) ? "border-text bg-text/5" : "border-hair")}>
              <button type="button" onClick={() => onSeek(o)} aria-label={`Go to ${timecode(o.start)} in the video`} className="block w-full"><Pic src={o.crop_url} alt="" className="aspect-square w-full rounded-frame" /></button>
              <div className="mt-1 flex items-center justify-between gap-1 text-xs">
                <span className="tc">{timecode(o.start)}</span>
                {!o.observed && <span title="Inferred between detections, not seen here directly" className="text-muted">inferred</span>}
                {edit && inst.occurrences.length > 1 && <label className="flex min-h-7 items-center gap-1"><input type="checkbox" checked={picked.includes(o.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.id] : p.filter((x) => x !== o.id)))} /><span className="sr-only">Select appearance at {timecode(o.start)} for splitting</span></label>}
              </div>
              <button type="button" onClick={() => onSeek(o)} className="mt-0.5 inline-flex min-h-7 items-center gap-1 text-xs underline-offset-2 hover:underline"><Crosshair aria-hidden className="size-3" />Show on frame</button>
            </li>
          ))}
        </ul>
        {edit && merge.length > 0 && (
          <div className="mt-3 flex flex-wrap items-end gap-2"><Field label="Same object as another one of this type?"><Select value={mergeId} onChange={(e) => setMergeId(e.target.value)}><option value="">Choose an object</option>{merge.map((o) => <option key={o.id} value={o.id}>{o.label} · first at {timecode(o.first_seen ?? 0)}</option>)}</Select></Field>
            <Button size="sm" variant="secondary" disabled={!mergeId || busy} onClick={() => { const o = merge.find((x) => x.id === mergeId); setConfirm({ title: "Merge two objects?", body: `“${o?.label}” becomes part of “${inst.label}”. Their appearances are joined.`, confirm: "Merge", onConfirm: async () => { if (await run(() => api.studio.mergeObjects(ep.id, inst.id, mergeId), "Merged.")) { setMergeId(""); onChanged(); } } }); }}><GitMerge aria-hidden className="size-4" />Merge</Button></div>
        )}
      </section>

      <section aria-labelledby="sim-h">
        <h4 id="sim-h" className="mb-1 text-sm font-semibold">Similar products</h4>
        <p className="mb-2 text-sm text-muted">Found by looks only. Similar is never the same item and is shown to viewers in its own section.</p>
        {inst.similar.length === 0 ? <p className="text-sm text-muted">No similar products found.</p> : (
          <ul className="grid gap-2">
            {inst.similar.map((s) => (
              <li key={s.product.id} className="flex items-center gap-3 rounded-card border border-dashed border-teal/70 p-2">
                <Pic src={s.product.image_url} alt="" className="size-14 shrink-0 rounded-frame" />
                <div className="min-w-0 grow text-sm"><p className="truncate font-medium">{s.product.title}</p><p className="text-muted">{s.product.brand.name}</p>
                  <p className="flex flex-wrap items-center gap-2"><SimilarTag small /><span className="tc text-muted">{similarityText(s.similarity)}</span><span className="text-xs text-muted">{s.tier === "strict" ? "close match" : "broader match"}</span></p></div>
                {ep.can_verify && !locked && <Button size="sm" variant="secondary" onClick={() => identifyRef.current?.prefill(`${s.product.brand.name} ${s.product.title}`)}>Use as starting point</Button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="id-h"><h4 id="id-h" className="mb-2 text-sm font-semibold">Identification</h4><Identify ref={identifyRef} ep={ep} inst={inst} onChanged={onChanged} /></section>

      <section aria-labelledby="hist-h"><h4 id="hist-h" className="mb-2 text-sm font-semibold">History</h4>
        {inst.identification_history.length === 0 && inst.events.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
          <div className="grid gap-4 text-sm">
            {inst.identification_history.length > 0 && <div><p className="mb-1 font-medium">Identification</p><ol className="grid gap-1.5 border-l border-hair pl-3">{inst.identification_history.map((h, i) => <li key={i}><span className="font-medium capitalize">{h.action}</span> by {h.by ?? "the system"} <span className="tc text-muted">{fmtDateTime(h.at)}</span>{h.note && <span className="block text-muted">“{h.note}”</span>}</li>)}</ol></div>}
            {inst.events.length > 0 && <div><p className="mb-1 font-medium">Edit log</p><ol className="grid gap-1.5 border-l border-hair pl-3">{inst.events.map((h, i) => <li key={i}><span className="font-medium">{humanize(h.action)}</span> by {h.by ?? "the system"} <span className="tc text-muted">{fmtDateTime(h.at)}</span></li>)}</ol></div>}
          </div>
        )}
      </section>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
