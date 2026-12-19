import Link from "next/link";
import type { ReactNode } from "react";
import { timecode, type Scan, type ScanCandidate, type SceneObject } from "@sceneseen/api-client";
import { epName, showTitle } from "@/lib/site/format";
import { makeT, type Lang } from "@/lib/site/i18n";
import { UnknownNote } from "./badges";
import { ObjectBlock } from "./object-block";
import { SceneObjects } from "./scene-objects";

/** The body of the results sheet: one of the scan outcomes as plain markup. `picker` is the manual show/episode/scene chooser. */
export function ScanResult({ scan, lang, onChoose, picker, selected, onSelect, api = "" }: {
  scan: Scan; lang: Lang; onChoose?: (c: ScanCandidate) => void; picker?: ReactNode; selected?: string | null; onSelect?: (id: string) => void; api?: string;
}) {
  const t = makeT(lang);
  const ep = scan.episode;
  const known = (scan.outcome === "recognised" || scan.outcome === "manual") && ep;
  const showName = ep ? showTitle(ep.show, lang) : "";
  const sceneSel = scan.scene?.objects.some((o) => o.instance_id === selected) ? selected : (scan.scene?.objects.find((o) => o.exact) ?? scan.scene?.objects[0])?.instance_id ?? null;
  const detected: SceneObject[] = scan.detected_items.map((d, i) => ({ instance_id: `d${i}`, label: d.label, category: d.category, crop_url: null, first_seen: 0, last_seen: 0, appearances: 1, exact: null, brand_known: null, similar: d.similar, spots: [] }));
  return (
    <div className="grid gap-8" data-outcome={scan.outcome}>
      <div className="grid gap-2">
        {known ? (
          <>
            <h2 className="title text-2xl">{scan.outcome === "manual" ? t("scan.manual") : t("scan.recognised")}</h2>
            <p className="text-muted">{scan.scene ? t("scan.recognisedBody", { show: showName, ep: epName(ep, t), n: scan.scene.number }) : t("scan.recognisedNoScene", { show: showName, ep: epName(ep, t) })}</p>
          </>
        ) : scan.outcome === "ambiguous" ? (
          <>
            <h2 className="title text-2xl">{t("scan.ambiguous")}</h2>
            <p className="text-muted">{t("scan.ambiguousBody")}</p>
            <ul className="mt-2 grid gap-1">
              {scan.candidates.map((c, i) => (
                <li key={`${c.episode_id}-${c.scene_id ?? i}`} className="reveal flex flex-wrap items-center justify-between gap-3 border-t border-hair py-3" style={{ "--i": i } as React.CSSProperties}>
                  <div><p className="font-bold">{c.show_title}</p><p className="text-sm text-muted">{t("shows.sxe", { s: c.season, e: c.episode })}{c.scene_number ? ` · ${t("ep.scene", { n: c.scene_number })}` : ""} · <span className="tc">{t("scan.at", { t: timecode(c.time) })}</span></p></div>
                  <button type="button" className="btn-quiet" onClick={() => onChoose?.(c)}>{t("scan.pick")}</button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <h2 className="title text-2xl">{t("scan.unknown")}</h2>
            <UnknownNote lang={lang} />
            <p className="text-sm text-muted">{t("scan.unknownBody")}</p>
          </>
        )}
      </div>
      {known && scan.scene && ep && <SceneObjects objects={scan.scene.objects} lang={lang} episodeId={ep.id} sceneId={scan.scene.id} ctx={{ show: showName, ep: epName(ep, t) }} api={api} selected={onSelect ? sceneSel : undefined} onSelect={onSelect} />}
      {known && ep && (
        <p className="flex flex-wrap gap-x-5 text-sm font-semibold">
              {scan.scene && <Link className="inline-flex min-h-11 items-center underline underline-offset-4" href={`/scenes/${scan.scene.id}`}>{t("scan.goScene")}</Link>}
              <Link className="inline-flex min-h-11 items-center underline underline-offset-4" href={`/episodes/${ep.id}`}>{t("scan.viewEpisode")}</Link>
            </p>
      )}
      {detected.length > 0 && (
        <Wrap collapse={!!known} label={t("scan.also")}>
        <section aria-labelledby="detected" className="grid gap-5">
          <div><h3 id="detected" className="title text-lg">{t("scan.detected")}</h3><p className="text-sm text-muted">{t("scan.detectedNote")}</p></div>
          {detected.map((o) => <ObjectBlock key={o.instance_id} o={o} lang={lang} api={api} episodeId={ep?.id ?? ""} sceneId={scan.scene?.id} ctx={{ show: "", ep: "" }} from={o.label} selected={selected === o.instance_id} onSelect={onSelect} />)}
        </section>
        </Wrap>
      )}
      {scan.detection_note && <p className="text-sm text-muted">{scan.detection_note}</p>}
      {(scan.outcome === "unknown" || scan.outcome === "ambiguous") && picker}
    </div>
  );
}

/** Extra detections under a recognised scene fold away: the scene's own items are the answer. */
function Wrap({ collapse, label, children }: { collapse: boolean; label: string; children: ReactNode }) {
  if (!collapse) return <>{children}</>;
  return <details className="group border-t border-hair pt-2"><summary className="flex min-h-11 cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">{label}<span aria-hidden className="text-muted transition-transform group-open:rotate-180">⌄</span></summary><div className="pt-3">{children}</div></details>;
}
