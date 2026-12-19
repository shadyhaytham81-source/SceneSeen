"use client";
import { EVIDENCE } from "@sceneseen/api-client";
import { ExactStamp } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { fmtDate, fmtSeconds, humanize, placementTone } from "@/lib/work/format";
import { Badge, Gate, NoItems, PageHead } from "../kit";

export function Placements({ id }: { id: string }) {
  const d = useData(() => api.brand.placements(id), [id]);
  return (
    <>
      <PageHead title="Placements" sub="Where your products appear in published episodes, as confirmed by people with evidence." />
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No placements yet">When a production identifies one of your products in a published episode and a verifier approves it, it shows here.</NoItems> : undefined}>{(r) => (
        <div className="w-scroll" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">Placements</caption>
          <thead><tr><th scope="col">Product</th><th scope="col">Where</th><th scope="col">Status</th><th scope="col">Evidence</th><th scope="col" className="num">Observed time</th></tr></thead>
          <tbody>{r.items.map((p) => (
            <tr key={p.id}><td><span className="block font-medium">{p.product?.title ?? "Brand only"}</span><span className="text-muted">{p.object}{p.variant ? `, ${p.variant}` : ""}</span></td>
              <td>{p.show.title}<span className="block text-muted">S{p.episode.season} E{p.episode.number}</span></td>
              <td>{p.status === "approved" ? <ExactStamp small /> : <Badge tone={placementTone(p.status)}>{humanize(p.status)}</Badge>}</td>
              <td>{EVIDENCE[p.evidence_kind]}<span className="block text-muted">{fmtDate(p.verified_at)}</span></td>
              <td className="num" title="An upper bound: the product may not be visible for the whole shot">{fmtSeconds(p.observed_seconds)}</td></tr>))}</tbody></table></div>
      )}</Gate>
    </>
  );
}
