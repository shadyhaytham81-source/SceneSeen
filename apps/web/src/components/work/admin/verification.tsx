"use client";
import { useEffect, useState } from "react";
import { bestAppearance, middleOf } from "@/lib/work/frame";
import { EVIDENCE, timecode, type Timeline, type VerificationItem } from "@sceneseen/api-client";
import { Button, Field, Select, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useMe, useRun } from "@/lib/work/context";
import { fmtDateTime, humanize, placementTone } from "@/lib/work/format";
import { PAGE } from "@/lib/work/hooks";
import { Badge, ConfirmDialog, FitImage, Gate, NoItems, PageHead, Pager, type ConfirmSpec } from "../kit";

const tlCache = new Map<string, Promise<Timeline>>();
const timelineOf = (ep: string) => { let p = tlCache.get(ep); if (!p) { p = api.studio.timeline(ep); tlCache.set(ep, p); p.catch(() => tlCache.delete(ep)); } return p; };
interface FrameInfo { url: string; box: [number, number, number, number] | null; time: number }

/** The whole frame the object was found in, with the gold box, so a reviewer sees it in context. */
function EvidenceFrame({ it }: { it: VerificationItem }) {
  const f = useData<FrameInfo | null>(async () => {
    try {
      const [o, tl] = await Promise.all([api.studio.object(it.episode.id, it.instance_id), timelineOf(it.episode.id)]);
      const occ = bestAppearance(o.occurrences);
      const shot = occ && tl.shots.find((s) => s.id === occ.shot_id);
      if (!occ || !shot?.thumb_url) return null;
      return { url: shot.thumb_url, box: occ.observed && occ.box.length === 4 ? [occ.box[0], occ.box[1], occ.box[2], occ.box[3]] : null, time: middleOf(occ) };
    } catch { return null; }
  }, [it.id]);
  const d = f.data;
  if (!f.data && f.loading) return <div className="grid aspect-video place-items-center rounded-[22px] border border-hair bg-raised text-sm text-muted">Loading the frame…</div>;
  if (!d) return <div className="grid gap-2"><FitImage src={it.crop_url} alt={`In the episode: ${it.object}`} /><p className="text-[13px] text-muted">Crop from the episode. The full frame is not available.</p></div>;
  return (
    <figure className="grid gap-2">
      <div className="relative overflow-hidden rounded-[22px] border border-hair bg-raised">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={d.url} alt={`In the episode: ${it.object}`} className="block h-auto w-full" />
        {d.box && <div className="detbox" aria-hidden style={{ left: `${d.box[0] * 100}%`, top: `${d.box[1] * 100}%`, width: `${(d.box[2] - d.box[0]) * 100}%`, height: `${(d.box[3] - d.box[1]) * 100}%` }}><span className="dettag" style={d.box[1] < 0.1 ? { bottom: "auto", top: 6, left: 6 } : undefined}>{it.object}</span></div>}
      </div>
      <figcaption className="text-[13px] text-muted">In the episode · <span className="tc">{timecode(d.time)}</span>{d.box ? "" : " · repeated camera set-up, not marked"}</figcaption>
    </figure>
  );
}

const STOP = "border border-stop text-stop hover:bg-stop/10";
type St = "pending" | "disputed" | "approved" | "rejected" | "revoked";
export function Verification() {
  const me = useMe();
  const [status, setStatus] = useState<St>("pending");
  const [offset, setOffset] = useState(0);
  const d = useData(() => api.admin.verification({ status, limit: PAGE, offset }), [status, offset]);
  const { busy, run } = useRun();
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const ask = (it: VerificationItem, action: "approve" | "reject" | "revoke") => setConfirm({
    title: `${humanize(action)} this identification?`, confirm: humanize(action), danger: action !== "approve",
    body: action === "approve" ? `${it.object} will show as Exact once the episode is published.` : action === "reject" ? "The submitter is told it was not accepted." : "The Exact label leaves the public site at once.",
    noteLabel: action === "revoke" ? "Why is it being revoked?" : action === "reject" ? "Reason for the submitter (optional)" : "Note (optional)", noteRequired: action === "revoke",
    onConfirm: async (note) => { if (await run(() => api.studio.decidePlacement(it.id, action, note), `${humanize(action)} done.`)) d.reload(); },
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  const list = d.data?.items ?? [];
  const isOpen = (i: VerificationItem) => i.status === "pending" || i.status === "disputed";
  const cur = list.find((i) => i.id === activeId && isOpen(i)) ?? list.find(isOpen) ?? null;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !cur || busy) return;
      const el = e.target as HTMLElement | null;
      if (el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable)) return;
      if (document.querySelector("dialog[open]")) return;
      const k = e.key.toLowerCase();
      if (k === "a") { if (cur.own_submission && me.role !== "admin") return; e.preventDefault(); ask(cur, "approve"); }
      else if (k === "r") { e.preventDefault(); ask(cur, "reject"); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });
  return (
    <>
      <PageHead title="Verification" sub={<>Does the frame show what the production says it shows? Keys: <kbd className="tc rounded-md border border-hair px-1.5">A</kbd> approve, <kbd className="tc rounded-md border border-hair px-1.5">R</kbd> reject the highlighted item.</>} actions={<div className="w-44"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value as St); setOffset(0); }}>{(["pending", "disputed", "approved", "rejected", "revoked"] as St[]).map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field></div>} />
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title={status === "pending" ? "Nothing is waiting" : `Nothing is ${status}`}>{status === "pending" ? "New identifications from productions appear here as soon as they are submitted." : "Switch the status to see other items."}</NoItems> : undefined}>{(r) => (
        <>
          <ul className="grid gap-10">{r.items.map((it) => {
            const blocked = it.own_submission && me.role !== "admin";
            const open = it.status === "pending" || it.status === "disputed";
            return (
              <li key={it.id} onFocusCapture={() => setActiveId(it.id)} onPointerEnter={() => setActiveId(it.id)} className={cx("grid gap-5 border-l-2 pl-5 transition-colors duration-150", cur?.id === it.id && isOpen(it) ? "border-gold" : "border-transparent", "border-t border-t-hair pt-6 first:border-t-0 first:pt-0")}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 className="title text-2xl [overflow-wrap:anywhere]">{it.object}</h2>
                  <p className="text-sm text-muted">{it.show.title} · S{it.episode.season} E{it.episode.number}{it.status !== "pending" && <> · <Badge tone={placementTone(it.status)}>{humanize(it.status)}</Badge></>}</p>
                </div>
                <div className="grid items-start gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" role="group" aria-label="Side by side">
                  <EvidenceFrame it={it} />
                  <figure className="grid gap-2"><div className="overflow-hidden rounded-[22px] border border-hair"><FitImage src={it.product_detail?.image_url} alt={it.product_detail ? `Catalogue photo: ${it.product_detail.title}` : "No catalogue photo"} ratio="aspect-[4/3]" /></div><figcaption className="text-[13px] text-muted">{it.product_detail ? "Catalogue photo of the claimed product, not proof" : "No product chosen"}</figcaption></figure>
                </div>
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div><p className="text-[13px] text-muted">Claimed</p><p className="mt-1 text-lg">{it.product_detail ? <><strong className="font-semibold">{it.product_detail.title}</strong> by {it.product_detail.brand.name}{it.variant ? ` (${it.variant.name})` : ""}</> : it.brand ? <>Brand only: <strong className="font-semibold">{it.brand}</strong></> : "Unidentified"}</p></div>
                  <div><p className="text-[13px] text-muted">Evidence · {EVIDENCE[it.evidence_kind]}</p><p className="mt-1 border-l-2 border-gold pl-4 text-lg [overflow-wrap:anywhere]">{it.evidence}</p>{it.notes && <p className="mt-2 text-sm text-muted">{it.notes}</p>}</div>
                </div>
                <p className="text-sm text-muted">Submitted by {it.submitted_by_name ?? "unknown"}, {fmtDateTime(it.created_at)}{it.reviewed_at ? `. Decided ${fmtDateTime(it.reviewed_at)}` : ""}</p>
                {blocked && open && <p role="note" className="rounded-[14px] border border-hair px-4 py-3 text-sm">You submitted this, so another verifier has to approve it.</p>}
                <div className="flex flex-wrap items-center gap-3 rounded-[22px] border border-hair bg-text/[.035] p-3">
                  {open && <Button disabled={busy || blocked} onClick={() => ask(it, "approve")}>Approve<kbd aria-hidden className="tc rounded-md border border-gold-ink/30 px-1.5 text-xs opacity-70">A</kbd></Button>}
                  {open && <Button variant="ghost" className={STOP} disabled={busy} onClick={() => ask(it, "reject")}>Reject<kbd aria-hidden className="tc rounded-md border border-current/30 px-1.5 text-xs opacity-70">R</kbd></Button>}
                  {(it.status === "approved" || it.status === "disputed") && <Button variant="ghost" className={STOP} disabled={busy} onClick={() => ask(it, "revoke")}>Revoke</Button>}
                  {!open && it.status !== "approved" && <span className="px-2 text-sm text-muted">No decision to make.</span>}
                </div>
              </li>
            );
          })}</ul>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}
