"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { epLabel, useEpisodeDetails, useEpisodeParam, useEpisodes } from "@/lib/ops/episodes";
import { useData } from "@/lib/use-data";
import { fmtInt } from "@/lib/work/format";
import { Gate, NoItems, PageHead } from "../work/kit";
import { Review } from "../work/studio/review";
import { EpisodeSelect, EpisodeStatus } from "./common";

export function ObjectReview() {
  const [id, setId] = useEpisodeParam();
  const eps = useEpisodes();
  const ep = useData(() => (id ? api.studio.episode(id) : Promise.resolve(null)), [id]);
  return (
    <>
      {!id && <PageHead title="Object Review" sub="Confirm, correct and identify what the analysis found. This is the same editor productions use." />}
      <Gate {...eps} retry={eps.reload}>{(r) => (
        <div className="grid gap-3">
          <div className="max-w-xl"><EpisodeSelect episodes={r.items.filter((e) => e.status !== "draft" || e.id === id)} total={r.total} value={id} onChange={setId} /></div>
          {!id ? <ReviewQueue episodes={r.items} /> : (
            <Gate {...ep} retry={ep.reload}>{(e) => e && (
              <div>
                <p className="mb-4 flex flex-wrap items-center gap-3 text-sm"><span className="text-lg font-medium">{e.show.title}{e.show.kind === "series" ? ` · S${e.season} E${e.number}` : ""}</span><EpisodeStatus status={e.status} /><Link className="text-muted underline-offset-4 hover:text-text hover:underline" href={`/studio/library/episodes/${e.id}`}>Open episode</Link></p>
                <Review key={e.id} ep={e} onChanged={ep.reload} goOverview={() => { window.location.href = `/studio/library/episodes/${e.id}`; }} />
              </div>
            )}</Gate>
          )}
        </div>
      )}</Gate>
    </>
  );
}

function ReviewQueue({ episodes }: { episodes: Parameters<typeof useEpisodeDetails>[0] & object }) {
  const [, setId] = useEpisodeParam();
  const det = useEpisodeDetails(episodes);
  return (
    <Gate {...det} retry={det.reload} empty={det.data && det.data.size === 0 ? <NoItems title="Nothing analysed yet">Upload a video and process it. Episodes appear here when the analysis finishes.</NoItems> : undefined}>{(m) => {
      const rows = episodes.filter((e) => m.has(e.id)).map((e) => ({ e, d: m.get(e.id)! })).sort((a, b) => (b.d.objects.suggested ?? 0) - (a.d.objects.suggested ?? 0));
      return (
        <div className="w-scroll" tabIndex={0} role="region" aria-label="Episodes to review"><table className="w-table"><caption className="sr-only">Episodes with their review state</caption>
          <thead><tr><th scope="col">Episode</th><th scope="col">Status</th><th scope="col" className="num">To review</th><th scope="col" className="num">Confirmed</th><th scope="col" className="num">Objects</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{rows.map(({ e, d }) => { const total = Object.values(d.objects).reduce((a, b) => a + (b ?? 0), 0); return (
            <tr key={e.id}><td className="font-medium">{epLabel(e)}</td><td><EpisodeStatus status={e.status} /></td><td className="num">{fmtInt(d.objects.suggested ?? 0)}</td><td className="num">{fmtInt(d.objects.confirmed ?? 0)}</td><td className="num">{fmtInt(total)}</td>
              <td><button type="button" onClick={() => setId(e.id)} className="min-h-9 rounded-full px-3 text-sm underline-offset-4 hover:underline">Review<span className="sr-only"> {epLabel(e)}</span></button></td></tr>); })}</tbody></table></div>
      );
    }}</Gate>
  );
}
