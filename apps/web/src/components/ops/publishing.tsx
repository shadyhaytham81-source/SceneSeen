"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { epLabel, useEpisodeDetails, useEpisodeParam, useEpisodes } from "@/lib/ops/episodes";
import { useData } from "@/lib/use-data";
import { fmtDate, jobActive } from "@/lib/work/format";
import { Badge, Gate, NoItems, PageHead, Panel } from "../work/kit";
import { ExportTab, PublishTab } from "../work/studio/publish";
import { EpisodeSelect, EpisodeStatus } from "./common";

export function Publishing() {
  const [id, setId] = useEpisodeParam();
  const eps = useEpisodes();
  const ep = useData(() => (id ? api.studio.episode(id) : Promise.resolve(null)), [id], { poll: (e) => (e && jobActive(e.job) ? 2000 : null) });
  const det = useEpisodeDetails(eps.data?.items);
  return (
    <>
      <PageHead title="Publishing" sub="What viewers can see, which version is live, and what blocks a release." />
      <Gate {...eps} retry={eps.reload}>{(r) => (
        <div className="grid gap-10">
          <div className="max-w-xl"><EpisodeSelect episodes={r.items.filter((e) => e.status !== "draft" || e.id === id)} total={r.total} value={id} onChange={setId} /></div>
          {id && (
            <Gate {...ep} retry={ep.reload}>{(e) => e && (
              <div className="grid gap-10">
                <p className="flex flex-wrap items-center gap-3 text-sm"><span className="text-lg font-medium">{e.show.title}{e.show.kind === "series" ? ` · S${e.season} E${e.number}` : ""}</span><EpisodeStatus status={e.status} /><Link className="text-muted underline-offset-4 hover:text-text hover:underline" href={`/studio/library/episodes/${e.id}`}>Open episode</Link></p>
                <PublishTab ep={e} onChanged={ep.reload} />
                <Panel bare title="Export"><ExportTab ep={e} /></Panel>
              </div>
            )}</Gate>
          )}
          <Panel bare title="All episodes">
            <Gate {...det} retry={det.reload} empty={r.items.length === 0 ? <NoItems title="No episodes yet">Upload content to start.</NoItems> : undefined}>{(m) => (
              <div className="w-scroll" tabIndex={0} role="region" aria-label="Publication state"><table className="w-table"><caption className="sr-only">Publication state of every episode</caption>
                <thead><tr><th scope="col">Episode</th><th scope="col">Status</th><th scope="col">Live version</th><th scope="col">Missing</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
                <tbody>{r.items.map((e) => { const d = m.get(e.id); const noPublish = d && !d.rights.some((x) => x.scope === "publish"); return (
                  <tr key={e.id}><td className="font-medium">{epLabel(e)}</td><td><EpisodeStatus status={e.status} /></td>
                    <td className="tabular-nums">{d ? (d.publication?.live ? <>v{d.publication.version} <span className="text-muted">· {fmtDate(d.publication.created_at)}</span></> : <span className="text-muted">Not live</span>) : <span className="text-muted">–</span>}</td>
                    <td>{d ? (noPublish ? <Badge tone="warn">Publish right</Badge> : (d.objects.suggested ?? 0) > 0 ? <Badge tone="info">{d.objects.suggested} to review</Badge> : <span className="text-muted">Nothing</span>) : <span className="text-muted">{e.status === "draft" ? "Not analysed" : "–"}</span>}</td>
                    <td>{e.status !== "draft" && <button type="button" onClick={() => setId(e.id)} className="min-h-9 rounded-full px-3 text-sm underline-offset-4 hover:underline">Manage<span className="sr-only"> {epLabel(e)}</span></button>}</td></tr>); })}</tbody></table></div>
            )}</Gate>
          </Panel>
        </div>
      )}</Gate>
    </>
  );
}
