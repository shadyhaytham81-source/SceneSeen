"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { PAGE } from "@/lib/work/hooks";
import { Field, Select } from "@/components/ui";
import { jobActive } from "@/lib/work/format";
import { Gate, NoItems, PageHead, Pager } from "../kit";
import { JobCard } from "./overview";

export function JobsPage() {
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const d = useData(() => api.studio.jobs({ status: status || undefined, limit: PAGE, offset }), [status, offset], { poll: (r) => (r.items.some(jobActive) ? 3000 : null) });
  return (
    <>
      <PageHead title="Jobs" sub="Analysis and preparation work running for your productions." />
      <div className="mb-4 max-w-48"><Field label="Status"><Select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="">All</option>{["queued", "running", "done", "failed", "cancelled"].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</Select></Field></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title="No jobs">Jobs appear here when you analyse an episode.</NoItems> : undefined}>{(r) => (
        <><ul className="border-t border-hair">{r.items.map((j) => <li key={j.id} className="border-b border-hair py-1"><JobCard job={j} canAct onChanged={d.reload} />{j.episode_id && <a className="mt-1 inline-block text-sm underline" href={`/studio/episodes/${j.episode_id}`}>Open the episode</a>}</li>)}</ul><Pager total={r.total} offset={offset} onChange={setOffset} /></>
      )}</Gate>
    </>
  );
}
