"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronLeft, ChevronRight, Share2 } from "lucide-react";
import { objectLabel, money, storeLink, timecode, type ID, type Scene, type SceneObject } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { makeT, type Key, type Lang } from "@/lib/site/i18n";
import { Frame } from "./frame";
import { HotspotFrame, type Hot } from "./hotspot-frame";
import { ObjectBlock } from "./object-block";
import { ProductFrame } from "./product-frame";

export interface SeriesEp { id: ID; label: string; thumb: string | null; line: string }
type Scope = "scene" | "episode" | "series";
const CATS = ["fashion", "accessories", "electronics", "furniture", "beauty", "automotive", "food_beverage"] as const;
const catOf = (o: SceneObject): string => ((CATS as readonly string[]).includes(o.category) ? o.category : "other");
const rank = (o: SceneObject) => (o.exact ? 0 : o.brand_known ? 1 : o.similar.length ? 2 : 3);

/** Browse the scene, not a catalogue: the picture stays in view (sticky) while its products scroll beside it. Everything here is real data: frames, boxes and products come from the API. */
export function SceneExplorer({ lang, api, show, ep, scenes, duration, initialSceneId, series, seriesHref, seriesName }: {
  lang: Lang; api: string; show: string; ep: { id: ID; label: string }; scenes: Scene[]; duration: number | null; initialSceneId: ID; series: SeriesEp[]; seriesHref: string; seriesName: string;
}) {
  const t = makeT(lang);
  const [sceneId, setSceneId] = useState(initialSceneId);
  const [scope, setScope] = useState<Scope>("scene");
  const [cat, setCat] = useState("all");
  const [sel, setSel] = useState<string | null>(null);
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const scene = scenes.find((s) => s.id === sceneId) ?? scenes[0]!;

  useEffect(() => { const h = location.hash.replace("#scene-", ""); if (h && scenes.some((s) => s.id === h)) setSceneId(h); }, [scenes]);

  const rows = useMemo(() => {
    const src = scope === "episode" ? scenes.flatMap((s) => s.objects.map((o) => ({ o, s }))) : scene.objects.map((o) => ({ o, s: scene }));
    return src.map((r, i) => ({ ...r, i })).sort((a, b) => rank(a.o) - rank(b.o) || a.i - b.i);
  }, [scope, scene, scenes]);
  const present: string[] = CATS.filter((c) => rows.some((r) => catOf(r.o) === c));
  if (rows.some((r) => catOf(r.o) === "other")) present.push("other");
  const activeCat = cat !== "all" && present.includes(cat) ? cat : "all";
  const shown = rows.filter((r) => activeCat === "all" || catOf(r.o) === activeCat);

  // frames of this scene that show real boxes; the representative thumbnail goes first
  const frames = useMemo(() => {
    const m = new Map<string, number>(); const count = new Map<string, number>();
    for (const o of scene.objects) for (const sp of o.spots) { if (!m.has(sp.frame_url)) m.set(sp.frame_url, sp.time); count.set(sp.frame_url, (count.get(sp.frame_url) ?? 0) + 1); }
    const spotFrames = [...m.entries()].sort((a, b) => a[1] - b[1]).map(([url, time]) => ({ url, time, n: count.get(url) ?? 0 }));
    const head = scene.thumb_url && !m.has(scene.thumb_url) ? [{ url: scene.thumb_url, time: scene.start, n: 0 }] : [];
    return [...head, ...spotFrames];
  }, [scene]);
  const best = [...frames].sort((a, b) => b.n - a.n)[0]?.url ?? null;
  const def = shown.find((r) => r.s.id === scene.id)?.o;          // exact items sort first, so the first thing you see is a real, confirmed one
  const cur = frames.find((f) => f.url === frameUrl)?.url ?? frames.find((f) => f.url === def?.spots[0]?.frame_url)?.url ?? best;
  const hots: Hot[] = shown.flatMap(({ o, s }) => {
    if (s.id !== scene.id) return [];
    const sp = o.spots.find((x) => x.frame_url === cur);
    return sp ? [{ id: o.instance_id, label: objectLabel(o.label, lang), box: sp.box }] : [];
  });

  const active = sel && (hots.some((h) => h.id === sel) || rows.some((r) => r.o.instance_id === sel)) ? sel : def?.instance_id ?? hots[0]?.id ?? shown[0]?.o.instance_id ?? null;
  const total = duration ?? scenes[scenes.length - 1]?.end ?? 1;
  const chooseScene = useCallback((id: ID) => {
    setSceneId(id); setFrameUrl(null); setSel(null);
    try { history.replaceState(null, "", `#scene-${id}`); } catch { /* ignore */ }
    setNote(t("scene.items", { n: scenes.find((s) => s.id === id)?.objects.length ?? 0 }));
  }, [scenes, t]);
  const pick = (id: string, scroll: boolean) => {
    const r = rows.find((x) => x.o.instance_id === id); if (!r) return;
    if (r.s.id !== scene.id) { setSceneId(r.s.id); }
    setFrameUrl(r.o.spots[0]?.frame_url ?? null);
    setSel(id);
    if (scroll) requestAnimationFrame(() => document.getElementById(`obj-${id}`)?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  };
  async function share() {
    const url = `${location.origin}/scenes/${scene.id}`;
    const title = `${show} · ${ep.label}`;
    try {
      if (navigator.share) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); setNote(t("scene.copied")); }
    } catch { /* cancelled */ }
  }

  const tabs: { id: Scope; k: Key }[] = [{ id: "scene", k: "scope.scene" }, { id: "episode", k: "scope.episode" }, { id: "series", k: "scope.series" }];
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? (lang === "ar" ? -1 : 1) : e.key === "ArrowLeft" ? (lang === "ar" ? 1 : -1) : 0;
    if (!d) return; e.preventDefault();
    const n = (i + d + tabs.length) % tabs.length; setScope(tabs[n]!.id); tabRefs.current[n]?.focus();
  };
  const segRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const onSegKey = (e: KeyboardEvent, i: number) => {
    const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? scenes.length - 1 : -1;
    if (n < 0 || n >= scenes.length) return; e.preventDefault(); chooseScene(scenes[n]!.id); segRefs.current[n]?.focus();
  };
  const pinProd = rows.find((r) => r.o.instance_id === active)?.o.exact?.product ?? null;
  const [cardSeen, setCardSeen] = useState(false);
  useEffect(() => {
    setCardSeen(false);
    if (!active) return;
    const el = document.querySelector(`[data-object="${active}"] .excard a.btn-gold`); if (!el) return;
    // the card counts as seen when its Shop now button is fully on screen above the phone tab bar
    const io = new IntersectionObserver(([e]) => setCardSeen(!!e?.isIntersecting), { threshold: 1, rootMargin: "0px 0px -96px 0px" });
    io.observe(el); return () => io.disconnect();
  }, [active, scope, activeCat, sceneId]);
  const fi = Math.max(0, frames.findIndex((f) => f.url === cur));
  const curTime = frames[fi]?.time ?? scene.start;
  const playLeft = Math.min(100, Math.max(0, (curTime / total) * 100));
  const stepFrame = (d: number) => { const n = frames[(fi + d + frames.length) % frames.length]; if (n) setFrameUrl(n.url); };
  const onSegClick = (i: number, e: React.MouseEvent<HTMLButtonElement>) => {
    const s0 = scenes[i]!;
    if (i === idx && frames.length > 1) {
      const r = e.currentTarget.getBoundingClientRect(); const tt = s0.start + ((e.clientX - r.left) / Math.max(1, r.width)) * (s0.end - s0.start);
      const best = frames.reduce((a, f) => (Math.abs(f.time - tt) < Math.abs(a.time - tt) ? f : a), frames[0]!); setFrameUrl(best.url);
    } else chooseScene(s0.id);
  };
  const idx = scenes.findIndex((s) => s.id === scene.id);
  const ctx = (s: Scene) => ({ show, ep: ep.label, scene: scope === "episode" ? s.number : null });
  const sceneName = scene.title || t("ep.scene", { n: scene.number });

  return (
    <div className="wrap-wide panes pb-32 lg:items-stretch lg:!gap-8 lg:pb-16 max-lg:!gap-y-5">
      <div className="contents lg:grid lg:content-start lg:gap-4">
        <div className="sticky top-0 z-20 -mx-5 bg-canvas sm:-mx-8 lg:static lg:mx-0">
          <div className="max-lg:mx-auto max-lg:w-[min(100%,calc(40svh*1.7778))]">
            <HotspotFrame src={cur} alt={`${sceneName}, ${show}`} name={t("scene.hotspots")} hots={hots} selectedId={active} onSelect={(id) => pick(id, true)} tc={timecode(scene.start) + "–" + timecode(scene.end)} priority className="vt-scene lg:rounded-frame" />
          </div>
        </div>
        <div className="grid gap-2 max-lg:-mt-1">
          {hots.length === 0 && shown.some((r) => r.s.id === scene.id) && (
            <ul className="flex flex-wrap gap-2" aria-label={t("scene.list")}>
              {shown.filter((r) => r.s.id === scene.id).map((r) => <li key={r.o.instance_id}><button type="button" className="chip" aria-pressed={active === r.o.instance_id} onClick={() => pick(r.o.instance_id, true)}>{r.o.label}</button></li>)}
            </ul>
          )}
          {/* one thin timeline: scenes in proportion to time, one gold playhead at the frame you are looking at */}
          <div className="grid gap-1" dir="ltr">
            <div className="relative">
              <div role="group" aria-label={t("scene.timeline")} className="flex items-stretch gap-[3px]">
                {scenes.map((s, i) => (
                  <button key={s.id} ref={(el) => { segRefs.current[i] = el; }} type="button" tabIndex={i === idx ? 0 : -1} aria-current={i === idx ? "true" : undefined} onKeyDown={(e) => onSegKey(e, i)} onClick={(e) => onSegClick(i, e)}
                    aria-label={`${t("ep.scene", { n: s.number })}, ${t("scene.timeRange", { a: timecode(s.start), b: timecode(s.end) })}`} title={`${s.number} · ${timecode(s.start)}–${timecode(s.end)}`}
                    style={{ flexGrow: Math.max(1, s.end - s.start), flexBasis: 0, minWidth: "14px" }}
                    className={cx("relative h-11 overflow-hidden rounded-[6px] bg-raised transition-opacity duration-150", i === idx ? "" : "opacity-50 hover:opacity-90")}>
                    {s.thumb_url && /* eslint-disable-next-line @next/next/no-img-element */ <img src={s.thumb_url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />}
                  </button>
                ))}
              </div>
              <span aria-hidden className="pointer-events-none absolute -bottom-1 -top-1 w-0.5 -translate-x-1/2 rounded-full bg-gold transition-[left] duration-200" style={{ left: `${playLeft}%` }} />
            </div>
            <div className="tc flex items-center justify-between text-muted">
              <span>{timecode(scene.start)}–{timecode(scene.end)}</span>
              {frames.length > 1 && (
                <span className="flex items-center" dir={lang === "ar" ? "rtl" : "ltr"}>
                  <button type="button" onClick={() => stepFrame(-1)} aria-label={t("scene.prevFrame")} className="grid size-11 place-items-center hover:text-text"><ChevronLeft aria-hidden className="size-4 rtl:rotate-180" /></button>
                  <span className="text-xs">{t("scene.frameOf", { n: fi + 1, total: frames.length })}</span>
                  <button type="button" onClick={() => stepFrame(1)} aria-label={t("scene.nextFrame")} className="grid size-11 place-items-center hover:text-text"><ChevronRight aria-hidden className="size-4 rtl:rotate-180" /></button>
                </span>
              )}
              <span>{timecode(total)}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="min-w-0">
      <div className="grid min-w-0 content-start gap-5 ">
        <div className="flex items-center justify-between gap-3">
          <div role="tablist" aria-label={t("scope.label")} className="inline-flex rounded-full bg-raised p-1">
            {tabs.map((tb, i) => (
              <button key={tb.id} ref={(el) => { tabRefs.current[i] = el; }} type="button" role="tab" id={`tab-${tb.id}`} aria-selected={scope === tb.id} aria-controls="scope-panel" tabIndex={scope === tb.id ? 0 : -1}
                onClick={() => setScope(tb.id)} onKeyDown={(e) => onTabKey(e, i)}
                className="min-h-10 whitespace-nowrap rounded-full px-3 text-sm sm:px-4 font-semibold text-muted transition-colors duration-[190ms] hover:text-text aria-selected:bg-gold aria-selected:text-gold-ink">{t(tb.k)}</button>
            ))}
          </div>
          <button type="button" onClick={() => void share()} className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold text-muted transition-colors hover:text-text"><Share2 aria-hidden className="size-4" /><span className="max-sm:sr-only">{t("scene.share")}</span></button>
        </div>

        {scope !== "series" && present.length > 1 && (
          <ul className="hscroll !gap-2 !pb-0" aria-label={t("cat.label")}>
            <li><button type="button" className="chip" aria-pressed={activeCat === "all"} onClick={() => setCat("all")}>{t("disc.all")}</button></li>
            {present.map((c) => <li key={c}><button type="button" className="chip" aria-pressed={activeCat === c} onClick={() => setCat(c)}>{t(`cat.${c}` as Key)}</button></li>)}
          </ul>
        )}

        <div id="scope-panel" role="tabpanel" aria-labelledby={`tab-${scope}`} tabIndex={-1} className="grid grid-cols-[minmax(0,1fr)] gap-9 outline-none">
          {scope === "series" ? (
            <div className="grid gap-4">
              <h2 className="title text-xl">{t("scope.seriesBody", { show: seriesName })}</h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {series.map((e) => (
                  <li key={e.id} className="relative grid gap-1.5"><Frame src={e.thumb} alt="" noImage={e.label} />
                    <p className="font-semibold"><Link href={`/episodes/${e.id}`} className="after:absolute after:inset-0 after:content-['']">{e.label}</Link></p><p className="text-xs text-muted">{e.line}</p></li>
                ))}
              </ul>
              <Link href={seriesHref} className="btn-quiet justify-self-start">{t("scope.allEps")}</Link>
            </div>
          ) : rows.length === 0 ? <p className="text-muted">{t("ep.nothing")}</p>
            : shown.length === 0 ? <p className="text-muted">{t("scene.noCat")}</p>
            : shown.map(({ o, s }) => (
              <ObjectBlock key={`${s.id}-${o.instance_id}`} id={`obj-${o.instance_id}`} o={o} lang={lang} api={api} episodeId={ep.id} sceneId={s.id} ctx={ctx(s)} selected={active === o.instance_id} onSelect={(id) => pick(id, false)} />
            ))}
        </div>
        <p role="status" className="sr-live">{note}</p>
        {note === t("scene.copied") && <p aria-hidden className="flex items-center gap-1.5 text-sm text-muted"><Check className="size-4" />{note}</p>}
      </div>
      </div>
      {pinProd && !cardSeen && scope !== "series" && (
        <div role="region" aria-label={t("pin.label")} className="reveal fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 border-t border-hair bg-surface px-4 py-2 md:bottom-0 lg:hidden">
          <div className="mx-auto flex max-w-xl items-center gap-3">
            <ProductFrame src={pinProd.image_url} noImage="" className="!aspect-square w-12 shrink-0 !rounded-[10px]" />
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{pinProd.title}</p><p className="num text-sm text-muted"><bdi>{money(pinProd.price, pinProd.currency, lang)}</bdi></p></div>
            <a href={storeLink(api, pinProd.id, { episode: ep.id, label: "exact", surface: "web" })} target="_blank" rel="noopener nofollow sponsored" className="btn-gold shrink-0 px-5">{t("label.shopNow")}</a>
          </div>
        </div>
      )}
    </div>
  );
}
