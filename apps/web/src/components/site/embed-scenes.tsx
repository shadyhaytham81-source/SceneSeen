"use client";
import { useEffect, useRef, useState } from "react";
import { timecode, type EpisodeDetail } from "@sceneseen/api-client";
import { makeT, type Lang } from "@/lib/site/i18n";
import { range } from "@/lib/site/format";

export interface EmbedLink { id: string; title: string; brand: string; price: string | null; page: string; shop: string }
/** Partner player widget. Highlights the scene that contains time `t`. The time comes from ?t= or from postMessage({type:"sceneseen:time", t}). */
export function EmbedScenes({ scenes, links, lang, initial }: { scenes: EpisodeDetail["scenes"]; links: Record<string, EmbedLink[]>; lang: Lang; initial: number | null }) {
  const t = makeT(lang);
  const [time, setTime] = useState<number | null>(initial);
  const refs = useRef(new Map<string, HTMLLIElement>());
  useEffect(() => {
    const on = (e: MessageEvent) => { const d = e.data as { type?: unknown; t?: unknown } | null; if (d && d.type === "sceneseen:time" && typeof d.t === "number" && Number.isFinite(d.t)) setTime(Math.max(0, d.t)); };
    window.addEventListener("message", on); return () => window.removeEventListener("message", on);
  }, []);
  const current = time === null ? null : scenes.find((s) => time >= s.start && time < s.end)?.id ?? null;
  useEffect(() => {
    if (!current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    refs.current.get(current)?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [current]);
  return (
    <ol className="grid gap-2 p-3">
      {scenes.map((s) => (
        <li key={s.id} ref={(el) => { if (el) refs.current.set(s.id, el); }} aria-current={s.id === current ? "true" : undefined}
          className="grid gap-2 rounded-[14px] border border-hair p-3 aria-[current=true]:border-text aria-[current=true]:bg-surface">
          <div className="flex items-center justify-between gap-2"><span className="font-medium">{s.title || t("ep.scene", { n: s.number })}</span><span className="tc text-muted">{range(s.start, s.end)}</span></div>
          {links[s.id]?.length ? (
            <ul className="grid gap-1.5 text-sm">
              {links[s.id].map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="pill-exact !px-2 !py-0.5 !text-xs">{t("label.exact")}</span>
                  <a className="underline underline-offset-4" href={l.page} target="_blank" rel="noopener">{l.brand} · {l.title}</a>
                  {l.price && <span dir="ltr">{l.price}</span>}
                  <a className="text-text underline underline-offset-4" href={l.shop} target="_blank" rel="noopener nofollow sponsored">{t("prod.buy")}</a>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">{s.similar_count ? <a className="underline underline-offset-4" href={`/scenes/${s.id}`} target="_blank" rel="noopener">{t("ep.similarTitle")} ({s.similar_count})</a> : t("ep.nothing")}</p>}
        </li>
      ))}
      <li className="sr-only" aria-live="polite">{time !== null ? timecode(time) : ""}</li>
    </ol>
  );
}
