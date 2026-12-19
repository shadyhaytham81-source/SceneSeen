"use client";
import { useEffect, useState } from "react";
import { Download, QrCode } from "lucide-react";
import type { QRCode, StudioShowDetail } from "@sceneseen/api-client";
import { Button, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun, useToast } from "@/lib/work/context";
import { fmtDate, humanize } from "@/lib/work/format";
import { download } from "@/lib/work/io";
import { Badge, ConfirmDialog, Gate, NoItems, type ConfirmSpec } from "../kit";

const KINDS: QRCode["kind"][] = ["show", "episode", "scene", "campaign"];
const target = (q: QRCode, show: StudioShowDetail) => {
  if (q.kind === "show" || q.kind === "campaign") return q.campaign ? `${show.title}, campaign "${q.campaign}"` : show.title;
  const ep = show.seasons.flatMap((s) => s.episodes).find((e) => e.id === q.episode_id);
  return `${show.title}, ${ep ? `S${ep.season} E${ep.number}` : "episode"}${q.kind === "scene" ? ", one scene" : ""}`;
};

export function QRPanel({ show }: { show: StudioShowDetail }) {
  const list = useData(() => api.studio.qrCodes(show.id), [show.id]);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const { run } = useRun();
  return (
    <section aria-labelledby="qr-h">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2"><h2 id="qr-h" className="text-[13px] font-medium text-muted">QR codes</h2><span className="text-sm text-muted">Print them on screen, posters or packaging.</span></div>
      {show.can_edit && <CreateQR show={show} onDone={list.reload} />}
      <div className="mt-4">
        <Gate {...list} retry={list.reload} rows={2} empty={list.data && list.data.items.length === 0 ? <NoItems title="No QR codes yet">A code opens the show, one episode or one scene on SceneSeen, and counts every scan.</NoItems> : undefined}>
          {(d) => (
            <ul>
              {d.items.map((q) => (
                <li key={q.id} className="flex flex-wrap gap-6 border-t border-hair py-6">
                  <QRImage q={q} />
                  <div className="grid min-w-0 flex-1 content-start gap-2 text-sm">
                    <p className="text-base font-medium [overflow-wrap:anywhere]">{humanize(q.kind)}: {target(q, show)}</p>
                    <p className="flex flex-wrap items-center gap-2"><span className="tc text-muted">{q.code}</span>{!q.active && <Badge tone="bad">Revoked</Badge>}</p>
                    {q.url && <p className="text-muted [overflow-wrap:anywhere]">Opens <span className="tc text-text">{q.url}</span></p>}
                    <p><span className="font-medium tabular-nums">{q.scans ?? 0}</span> {q.scans === 1 ? "scan" : "scans"} · made {fmtDate(q.created_at)}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <DownloadBtn q={q} ext="svg" /><DownloadBtn q={q} ext="png" />
                      {show.can_edit && q.active && <Button size="sm" variant="secondary" onClick={() => setConfirm({ title: "Revoke this QR code?", body: "Printed copies will stop working and open a page saying the code is no longer active. This cannot be undone.", confirm: "Revoke code", danger: true, onConfirm: async () => { if (await run(() => api.studio.revokeQR(q.id), "Code revoked.")) list.reload(); } })}>Revoke</Button>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Gate>
      </div>
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}

function DownloadBtn({ q, ext }: { q: QRCode; ext: "svg" | "png" }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return <Button size="sm" variant="secondary" busy={busy} aria-label={`Download ${ext.toUpperCase()} for code ${q.code}`} onClick={async () => { setBusy(true); try { await download(ext === "svg" ? q.svg_url : q.png_url, `sceneseen-${q.code}.${ext}`); } catch (e) { toast.error(e); } finally { setBusy(false); } }}><Download aria-hidden className="size-4" />{ext.toUpperCase()}</Button>;
}
/** The image needs the session, so it is fetched through the proxy and shown from a blob. */
function QRImage({ q }: { q: QRCode }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null, dead = false;
    api.raw("GET", q.png_url).then((r) => r.blob()).then((b) => { if (!dead) { url = URL.createObjectURL(b); setSrc(url); } }).catch(() => undefined);
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [q.png_url]);
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <span className={`shrink-0 self-start rounded-[18px] bg-text p-4 ${q.active ? "" : "opacity-40"}`}><img src={src} alt={`QR code ${q.code}`} className="size-32 rounded-[10px]" /></span> : <div className="grid size-40 shrink-0 place-items-center rounded-[18px] bg-raised"><QrCode aria-hidden className="size-6 opacity-50" /></div>;
}

function CreateQR({ show, onDone }: { show: StudioShowDetail; onDone: () => void }) {
  const { busy, run } = useRun();
  const eps = show.seasons.flatMap((s) => s.episodes);
  const [kind, setKind] = useState<QRCode["kind"]>("show");
  const [episodeId, setEpisodeId] = useState("");
  const [sceneId, setSceneId] = useState("");
  const [campaign, setCampaign] = useState("");
  const ep = episodeId || eps[0]?.id || "";
  const tl = useData(() => (kind === "scene" && ep ? api.studio.timeline(ep) : Promise.resolve(null)), [kind, ep]);
  const scene = sceneId || tl.data?.scenes[0]?.id || "";
  const needEp = kind === "episode" || kind === "scene";
  const ok = (!needEp || !!ep) && (kind !== "scene" || !!scene) && (kind !== "campaign" || !!campaign.trim());
  return (
    <form className="grid gap-3 pb-6 sm:grid-cols-2 lg:grid-cols-[10rem_1fr_1fr_auto] lg:items-end" onSubmit={async (e) => {
      e.preventDefault();
      if (await run(() => api.studio.createQR(show.id, { kind, episode_id: needEp ? ep : undefined, scene_id: kind === "scene" ? scene : undefined, campaign: kind === "campaign" ? campaign.trim() : undefined }), "QR code created.")) { setCampaign(""); onDone(); }
    }}>
      <Field label="New code for"><Select value={kind} onChange={(e) => setKind(e.target.value as QRCode["kind"])}>{KINDS.map((k) => <option key={k} value={k}>{humanize(k)}</option>)}</Select></Field>
      {needEp ? <Field label="Episode"><Select value={ep} onChange={(e) => { setEpisodeId(e.target.value); setSceneId(""); }}>{eps.map((x) => <option key={x.id} value={x.id}>S{x.season} E{x.number} {x.title}</option>)}</Select></Field> : <div className="hidden lg:block" />}
      {kind === "scene" ? <Field label="Scene" error={tl.error?.message}><Select value={scene} onChange={(e) => setSceneId(e.target.value)}>{(tl.data?.scenes ?? []).map((s) => <option key={s.id} value={s.id}>Scene {s.number}{s.title ? `: ${s.title}` : ""}</option>)}</Select></Field>
        : kind === "campaign" ? <Field label="Campaign name"><Input value={campaign} maxLength={80} onChange={(e) => setCampaign(e.target.value)} /></Field> : <div className="hidden lg:block" />}
      <Button type="submit" variant="secondary" busy={busy} disabled={!ok}>Create code</Button>
    </form>
  );
}
