"use client";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { useRouter } from "next/navigation";
import { Camera, ImageUp, QrCode, RotateCcw, Zap } from "lucide-react";
import { cx } from "@/components/ui";
import { objectLabel, ApiError, type Scan, type ScanCandidate } from "@sceneseen/api-client";
import { api } from "@/lib/api";
import { safePath } from "@/lib/site/format";
import { useT } from "@/lib/site/lang-context";
import { HotspotFrame } from "./hotspot-frame";
import { ManualPicker } from "./manual-picker";
import { ScanResult } from "./scan-result";

type Phase =
  | { k: "idle" } | { k: "live" } | { k: "preview" } | { k: "working" }
  | { k: "result"; scan: Scan } | { k: "failed"; error: Error; unavailable: boolean };
interface Detector { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }
type DetectorCtor = new (o: { formats: string[] }) => Detector;

const KEY = "sceneseen.scan";
const store = {
  // nosemgrep: token-in-browser-storage -- opens this guest's own scan only, for this tab; it is not a sign-in
  save: (id: string, token: string | null | undefined) => { try { sessionStorage.setItem(KEY, JSON.stringify({ id, token: token ?? null })); } catch { /* private mode */ } },
  load: (): { id: string; token: string | null } | null => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { return null; } },
  clear: () => { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } },
};
/** Cap the longest side at 1600px (the API does the same) so uploads are quick on mobile data. Falls back to the original file. */
async function shrink(src: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(src, { imageOrientation: "from-image" });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")?.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? src), "image/jpeg", 0.9));
  } catch { return src; }
}

/** SceneLens: a full-height stage. The photo you take stays the same element from capture to results; the results sheet rises under it. */
export function ScanFlow({ api: apiOrigin }: { api: string }) {
  const { t, lang } = useT();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  const [photo, setPhoto] = useState<string | null>(null);
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [notice, setNotice] = useState<"denied" | "nocamera" | null>(null);
  const [canCamera, setCanCamera] = useState(true);
  const [canQr, setCanQr] = useState(false);
  const [qrOn, setQrOn] = useState(false);
  const [canTorch, setCanTorch] = useState(false);
  const [torch, setTorch] = useState(false);
  const [shutter, setShutter] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [live, setLive] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const blob = useRef<Blob | null>(null);
  const kind = useRef<"camera" | "upload">("upload");
  const [snap, setSnap] = useState<"half" | "full">("half");
  const sheetRef = useRef<HTMLElement>(null);
  const run = useRef(0);
  const ctl = useRef<AbortController | null>(null);

  const stopCamera = useCallback(() => { stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null; setCanTorch(false); setTorch(false); }, []);
  useEffect(() => stopCamera, [stopCamera]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  useEffect(() => {
    setCanCamera(!!navigator.mediaDevices?.getUserMedia);
    setCanQr(!!(window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector);
    // a reload keeps the last result for this tab only: the token lives in sessionStorage, never in a cookie or on a server
    const s = store.load();
    if (s) { setToken(s.token); api.scans.get(s.id, s.token).then((scan) => setPhase({ k: "result", scan })).catch(() => store.clear()); }
    else void navigator.permissions?.query({ name: "camera" as PermissionName }).then((p) => { if (p.state === "granted" && window.innerWidth < 900) void openCamera(); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (phase.k === "result" || phase.k === "failed") heading.current?.focus({ preventScroll: true }); }, [phase.k]);

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia) { setCanCamera(false); return setNotice("nocamera"); }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false });
      stream.current = s; setNotice(null); setPhase({ k: "live" });
      const caps = s.getVideoTracks()[0]?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
      setCanTorch(!!caps?.torch);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => undefined); } });
    } catch (e) { setNotice((e as DOMException).name === "NotAllowedError" ? "denied" : "nocamera"); setPhase({ k: "idle" }); }
  }
  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0]; if (!track) return;
    try { await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch); } catch { /* not supported after all */ }
  }
  // QR: only where the browser can read it natively; a few looks per second, never while a request runs
  useEffect(() => {
    if (!qrOn || phase.k !== "live") return;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector; if (!Ctor) return;
    const det = new Ctor({ formats: ["qr_code"] }); let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const v = video.current; const hit = v && v.readyState > 1 ? (await det.detect(v))[0] : undefined;
        if (hit) { const u = new URL(hit.rawValue, location.origin); if (u.origin === location.origin) { setLive(t("lens.qrFound")); stopCamera(); router.push(safePath(u.pathname + u.search)); return; } }
      } catch { /* try again */ }
      setTimeout(() => void tick(), 250);
    };
    void tick();
    return () => { stop = true; };
  }, [qrOn, phase.k, router, stopCamera, t]);

  function show(b: Blob) { blob.current = b; setDim(null); setPhoto(URL.createObjectURL(b)); }
  function capture() {
    const v = video.current; if (!v || !v.videoWidth) return;
    setShutter((n) => n + 1);
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas"); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => { if (!b) return; stopCamera(); show(b); kind.current = "camera"; void send(b, "camera"); }, "image/jpeg", 0.9);   // the request starts now; the shutter is only decoration
  }
  async function picked(f: File | undefined) {
    if (!f) return;
    stopCamera(); setShutter((n) => n + 1);
    const b = await shrink(f); kind.current = "upload"; show(b); setPhase({ k: "preview" });
  }
  async function send(b: Blob, k: "camera" | "upload") {
    const me = ++run.current; const ac = new AbortController(); ctl.current = ac;
    setPhase({ k: "working" }); setLive(t("lens.finding"));
    try {
      const scan = await api.scans.create(b, { kind: k, surface: "web" }, ac.signal);
      if (me !== run.current) return;
      setToken(scan.scan_token ?? null); store.save(scan.id, scan.scan_token); setSel(null);
      setPhase({ k: "result", scan }); setLive(t("lens.results"));
    } catch (e) {
      if (me !== run.current) return;
      if ((e as Error).name === "AbortError" || (e instanceof ApiError && e.code === "cancelled")) { setPhase({ k: "preview" }); setLive(t("lens.cancelled")); return; }
      const err = e as Error; setPhase({ k: "failed", error: err, unavailable: err instanceof ApiError ? err.status === 503 : true });
    }
  }
  function cancel() { run.current++; ctl.current?.abort(); setPhase({ k: "preview" }); setLive(t("lens.cancelled")); }
  async function choose(episodeId: string, sceneId: string | null, scan?: Scan) {
    if (!scan) return router.push(sceneId ? `/scenes/${sceneId}` : `/episodes/${episodeId}`);   // no scan exists (scanning was down): just go there
    setPhase({ k: "working" });
    try { setPhase({ k: "result", scan: await api.scans.choose(scan.id, { episode_id: episodeId, scene_id: sceneId }, token) }); }
    catch (e) { setPhase({ k: "failed", error: e as Error, unavailable: false }); }
  }
  function reset() { run.current++; ctl.current?.abort(); stopCamera(); store.clear(); setToken(null); setPhoto(null); blob.current = null; setSel(null); setQrOn(false); setPhase({ k: "idle" }); setLive(""); if (canCamera) void openCamera(); }

  // drag: pointer events move the sheet's transform directly; React only learns the final snap
  const dragged = useRef(false);
  const drag = useRef<{ y0: number; base: number; samples: { y: number; t: number }[] } | null>(null);
  const px = (v: number) => (v / 100) * window.innerHeight;
  function dragStart(e: RPointerEvent<HTMLButtonElement>) {
    const el = sheetRef.current; if (!el || window.innerWidth >= 1024) return;
    e.currentTarget.setPointerCapture(e.pointerId); dragged.current = false;
    drag.current = { y0: e.clientY, base: snap === "full" ? 0 : px(24), samples: [{ y: e.clientY, t: e.timeStamp }] };
    el.style.transition = "none";
  }
  function dragMove(e: RPointerEvent<HTMLButtonElement>) {
    const d = drag.current, el = sheetRef.current; if (!d || !el) return;
    const dy = e.clientY - d.y0; if (Math.abs(dy) > 4) dragged.current = true;
    d.samples.push({ y: e.clientY, t: e.timeStamp }); if (d.samples.length > 6) d.samples.shift();
    el.style.transform = `translateY(${Math.min(px(24) + 24, Math.max(0, d.base + dy))}px)`;
  }
  function dragEnd(e: RPointerEvent<HTMLButtonElement>) {
    const d = drag.current, el = sheetRef.current; drag.current = null; if (!d || !el) return;
    const a = d.samples[0]!, b = d.samples[d.samples.length - 1]!;
    const v = b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0;                 // px per ms, positive = downwards
    const pos = Math.min(px(24), Math.max(0, d.base + (e.clientY - d.y0)));
    const next: "half" | "full" = Math.abs(v) > 0.4 ? (v < 0 ? "full" : "half") : pos < px(12) ? "full" : "half";
    el.style.transition = ""; el.style.transform = `translateY(${next === "full" ? 0 : px(24)}px)`;
    const clear = () => { el.style.transform = ""; el.removeEventListener("transitionend", clear); };
    el.addEventListener("transitionend", clear); setSnap(next);
  }
  const k = phase.k;
  const sheet = k === "result" || k === "failed";
  const showPhoto = !!photo && k !== "live" && k !== "idle";
  const scan = phase.k === "result" ? phase.scan : null;
  const box = (() => {
    const d = sel?.startsWith("d") ? scan?.detected_items[Number(sel.slice(1))]?.box : null;
    if (!d || d.length < 4) return null;
    const big = Math.max(...d) > 1.5 && dim;
    const f = (v: number, s: number) => Math.min(1, Math.max(0, big ? v / s : v));
    return [f(d[0]!, dim?.w ?? 1), f(d[1]!, dim?.h ?? 1), f(d[2]!, dim?.w ?? 1), f(d[3]!, dim?.h ?? 1)] as const;
  })();
  const sc = scan && (scan.outcome === "recognised" || scan.outcome === "manual") ? scan.scene : null;
  const selObj = sc ? sc.objects.find((o) => o.instance_id === sel && o.spots.length) ?? sc.objects.find((o) => o.exact && o.spots.length) ?? sc.objects.find((o) => o.spots.length) : null;
  const sceneFrame = selObj?.spots[0]?.frame_url ?? sc?.thumb_url ?? null;
  const sceneHots = sc && sceneFrame ? sc.objects.flatMap((o) => { const sp = o.spots.find((x) => x.frame_url === sceneFrame); return sp ? [{ id: o.instance_id, label: objectLabel(o.label, lang), box: sp.box }] : []; }) : [];
  const ratio = sc ? 16 / 9 : dim ? dim.w / dim.h : 16 / 9;
  const hideWide = k === "idle" ? "min-[900px]:hidden" : "";
  const lbl = "group grid min-h-12 justify-items-center gap-1 text-xs font-semibold text-text";
  const roundBtn = "grid size-12 place-items-center rounded-full bg-raised/80 text-text transition-colors duration-150 hover:bg-raised";

  return (
    <div data-lens className="relative flex h-dvh flex-col overflow-hidden bg-canvas lg:flex-row">
      <input ref={file} type="file" accept="image/*" aria-label={t("scan.upload")} className="sr-only" tabIndex={-1} onChange={(e) => { void picked(e.target.files?.[0]); e.target.value = ""; }} />
      <p role="status" className="sr-live">{live}</p>

      {/* the stage */}
      <div className={cx("relative overflow-hidden bg-canvas transition-[height] duration-300 ease-[var(--ease-film)] lg:h-auto lg:flex-1", sheet ? "h-[38dvh]" : "h-dvh")}>
        {k === "live" && <video ref={video} playsInline muted aria-label={t("scan.viewfinder")} className="absolute inset-0 size-full object-cover" />}
        {showPhoto && photo && (
          <div className="absolute inset-0 p-4 pt-16 [container-type:size] lg:p-8">
            <div className="relative mx-auto grid h-full place-items-center">
              <div className="relative overflow-hidden rounded-[14px]" style={{ width: `min(100cqw - 2rem, calc((100cqh - 4rem) * ${ratio}))`, aspectRatio: String(ratio), transition: "width .28s var(--ease-film)" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo} alt={t("scan.preview")} onLoad={(e) => setDim({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="size-full object-cover" style={{ viewTransitionName: "scan-photo" }} />
                {sc && sceneFrame && (
                  <div className="absolute inset-0 animate-[fade_.28s_ease_both]">
                    <HotspotFrame src={sceneFrame} alt={`${sc.title || ""}`.trim() || t("ep.scene", { n: sc.number })} hots={sceneHots} selectedId={selObj?.instance_id} onSelect={(id) => setSel(id)} className="!aspect-auto size-full !rounded-none" />
                  </div>
                )}
                {k === "working" && <div dir="ltr" aria-hidden className="absolute inset-0 overflow-hidden"><span className="sweep" /></div>}
                {box && <div aria-hidden className="detbox" data-tag="out" style={{ left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${(box[2] - box[0]) * 100}%`, height: `${(box[3] - box[1]) * 100}%` }} />}
              </div>
            </div>
          </div>
        )}
        {(k === "idle" || k === "live") && (
          <>
            <div aria-hidden className={cx("pointer-events-none absolute inset-x-6 bottom-[26%] top-[18%] mx-auto max-w-2xl", hideWide)}>
              <i className="lens-corner tl" /><i className="lens-corner tr" /><i className="lens-corner bl" /><i className="lens-corner br" />
            </div>
            <p className={cx("absolute inset-x-0 top-[calc(18%-3rem)] text-center text-lg font-bold drop-shadow-[0_1px_8px_rgba(0,0,0,.8)]", hideWide)}>{qrOn ? t("lens.qrPoint") : t("lens.point")}</p>
          </>
        )}
        {k === "idle" && (
          <div className="absolute inset-x-6 top-[28%] mx-auto grid max-w-md justify-items-center gap-3 text-center">
            {notice === "denied" && <div role="alert" className="grid justify-items-center gap-3 rounded-[20px] bg-canvas/85 p-4"><p className="text-sm">{t("lens.deniedHow")}</p><button type="button" className="btn-quiet" onClick={() => void openCamera()}>{t("lens.tryAgain")}</button></div>}
            {notice === "nocamera" && <p role="alert" className="rounded-[20px] bg-canvas/85 p-4 text-sm">{t("scan.noCamera")}</p>}
            {!canCamera && !notice && <p className="rounded-[20px] bg-canvas/85 p-4 text-sm text-muted">{t("lens.uploadOnly")}</p>}
          </div>
        )}
        {k === "idle" && (
          <div className="absolute inset-0 hidden content-center justify-items-center gap-12 overflow-y-auto p-10 pt-20 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:justify-center">
            <div className="grid max-w-sm justify-items-start gap-5 justify-self-end">
              <h2 className="display text-[clamp(2rem,3.4vw,3rem)]">{t("scan.phone")}</h2>
              <div className="rounded-[20px] bg-white p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/api/proxy/scan/qr.svg" alt={t("scan.phone")} width={208} height={208} className="size-52" />
              </div>
              <p className="text-sm text-muted">{t("scan.phoneBody")}</p>
            </div>
            <div className="grid w-full max-w-sm gap-4 justify-self-start">
              <button type="button" onClick={() => file.current?.click()} onDragOver={(e) => { e.preventDefault(); e.currentTarget.dataset.over = "1"; }} onDragLeave={(e) => { delete e.currentTarget.dataset.over; }}
                onDrop={(e) => { e.preventDefault(); delete e.currentTarget.dataset.over; void picked(e.dataTransfer.files[0]); }}
                className="grid min-h-56 place-items-center gap-2 rounded-[20px] border-2 border-dashed border-hair p-6 text-center transition-colors duration-150 hover:border-muted data-[over]:border-text">
                <span className="grid justify-items-center gap-2"><ImageUp aria-hidden className="size-7 text-muted" /><span className="text-lg font-bold">{t("scan.drop")}</span><span className="text-sm text-muted">{t("scan.dropBody")}</span></span>
              </button>
              {canCamera && <button type="button" className="inline-flex min-h-11 items-center gap-2 justify-self-start text-sm font-semibold text-muted underline underline-offset-4 hover:text-text" onClick={() => void openCamera()}><Camera aria-hidden className="size-4" />{t("scan.useCamera")}</button>}
            </div>
          </div>
        )}
        {k === "working" && (
          <div className="absolute inset-x-0 bottom-5 grid justify-items-center gap-3"><p className="rounded-full bg-canvas/85 px-4 py-2 text-sm font-semibold">{t("lens.finding")}</p><button type="button" className="btn-quiet" onClick={cancel}>{t("lens.cancel")}</button></div>
        )}
        {k === "preview" && (
          <div className="absolute inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-wrap justify-center gap-3 px-4">
            <button type="button" className="btn-gold min-h-12 px-7" onClick={() => blob.current && void send(blob.current, kind.current)}>{t("scan.use")}</button>
            <button type="button" className="btn-quiet min-h-12" onClick={() => file.current?.click()}><RotateCcw aria-hidden className="size-4" />{t("lens.chooseAnother")}</button>
          </div>
        )}
        {(k === "idle" || k === "live") && (
          <div className={cx("absolute inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] flex items-start justify-center gap-8", hideWide)}>
            <button type="button" className={lbl} onClick={() => file.current?.click()}><span className={roundBtn}><ImageUp aria-hidden className="size-5" /></span>{t("lens.photo")}</button>
            {k === "live"
              ? <button type="button" aria-label={t("lens.capture")} onClick={capture} className="grid size-[4.75rem] place-items-center rounded-full border-4 border-white transition-transform duration-100 active:scale-95"><span className="size-14 rounded-full bg-white" /></button>
              : canCamera
                ? <button type="button" aria-label={t("lens.turnOn")} onClick={() => void openCamera()} className="grid size-[4.75rem] place-items-center rounded-full border-4 border-white transition-transform duration-100 active:scale-95"><span className="grid size-14 place-items-center rounded-full bg-white text-canvas"><Camera aria-hidden className="size-6" /></span></button>
                : <button type="button" aria-label={t("lens.gallery")} onClick={() => file.current?.click()} className="grid size-[4.75rem] place-items-center rounded-full border-4 border-white"><span className="grid size-14 place-items-center rounded-full bg-white text-canvas"><ImageUp aria-hidden className="size-6" /></span></button>}
            <div className="flex gap-2">
              {canQr && k === "live" && <button type="button" className={lbl} aria-pressed={qrOn} title={t("lens.qr")} onClick={() => setQrOn((v) => !v)}><span className={cx(roundBtn, "group-aria-pressed:!bg-text group-aria-pressed:!text-canvas")}><QrCode aria-hidden className="size-5" /></span>{t("lens.qrShort")}</button>}
              {canTorch && <button type="button" className={lbl} aria-pressed={torch} title={t("lens.torch")} onClick={() => void toggleTorch()}><span className={cx(roundBtn, "group-aria-pressed:!bg-text group-aria-pressed:!text-canvas")}><Zap aria-hidden className="size-5" /></span>{t("lens.flash")}</button>}
              {!(canQr && k === "live") && !canTorch && <span className="w-12" aria-hidden />}
            </div>
          </div>
        )}
        {shutter > 0 && <div key={shutter} dir="ltr" aria-hidden className="pointer-events-none absolute inset-0 z-20 overflow-hidden"><span className="shutter-l" /><span className="shutter-r" /></div>}
      </div>

      {/* the results sheet: on a phone it can be dragged between half and full (transform only, no React state per frame); on desktop it is the side pane */}
      {sheet && (
        <section ref={sheetRef} aria-label={t("lens.results")} onKeyDown={(e) => { if (e.key === "Escape" && snap === "full") { e.stopPropagation(); setSnap("half"); } }}
          style={{ "--sy": snap === "full" ? "0px" : "24dvh" } as React.CSSProperties}
          className="sheet lens-sheet z-10 flex min-h-0 flex-col max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:h-[86dvh] lg:relative lg:m-4 lg:max-w-[34%] lg:flex-1 lg:basis-[34%] lg:overflow-hidden">
          <button type="button" aria-label={snap === "full" ? t("lens.collapse") : t("lens.expand")} aria-expanded={snap === "full"} onPointerDown={dragStart} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={dragEnd}
            onClick={(e) => { if (e.detail === 0 || !dragged.current) setSnap((v) => (v === "full" ? "half" : "full")); }}
            onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); setSnap("full"); } if (e.key === "ArrowDown") { e.preventDefault(); setSnap("half"); } }}
            className="grid h-8 w-full shrink-0 touch-none place-items-center lg:hidden"><span className="grab !m-0" /></button>
          <div className={cx("min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]", snap === "half" ? "max-lg:max-h-[calc(62dvh-2rem)]" : "max-lg:max-h-[calc(86dvh-2rem)]")}>
            <div className="grid gap-6 p-5 lg:pt-6">
              <div ref={heading} tabIndex={-1} className="sr-only outline-none">{t("scan.title")}</div>
              {phase.k === "failed" && (
                <>
                  <div role="alert" className="grid gap-2"><h2 className="title text-2xl">{phase.unavailable ? t("scan.unavailable") : t("scan.failed")}</h2><p className="text-muted">{phase.unavailable ? t("scan.unavailableBody") : phase.error.message}</p>
                    <button type="button" className="btn-quiet justify-self-start" onClick={() => blob.current ? void send(blob.current, kind.current) : reset()}>{t("common.retry")}</button></div>
                  <ManualPicker onPick={(e, s) => void choose(e, s)} />
                </>
              )}
              {phase.k === "result" && (
                <ScanResult scan={phase.scan} lang={lang} api={apiOrigin} selected={sel} onSelect={(id) => setSel(id)}
                  onChoose={(c: ScanCandidate) => void choose(c.episode_id, c.scene_id, phase.scan)} picker={<ManualPicker onPick={(e, s) => void choose(e, s, phase.scan)} />} />
              )}
              <button type="button" className="btn-quiet justify-self-start" onClick={reset}><RotateCcw aria-hidden className="size-4" />{t("scan.again")}</button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
