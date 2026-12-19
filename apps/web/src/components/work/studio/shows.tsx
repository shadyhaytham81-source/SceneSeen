"use client";
import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { PAGE, useDebounced, useOrgChoices } from "@/lib/work/hooks";
import { Gate, Modal, NoItems, PageHead, Pager, Pic, SearchBox } from "../kit";

export function ShowsPage() {
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const dq = useDebounced(q);
  const list = useData(() => api.studio.shows({ q: dq, limit: PAGE, offset }), [dq, offset]);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHead title="Shows" sub="Series and films your production team works on." actions={<Button onClick={() => setCreating(true)}><Plus aria-hidden className="size-4" />New show</Button>} />
      <div className="mb-4"><SearchBox value={q} onChange={(v) => { setQ(v); setOffset(0); }} label="Search shows" /></div>
      <Gate {...list} retry={list.reload} empty={list.data && list.data.items.length === 0 ? <NoItems title={dq ? "No show matches that search" : "No shows yet"} action={!dq ? <Button onClick={() => setCreating(true)}>Create your first show</Button> : undefined}>{!dq && "A show holds seasons and episodes. Upload an episode video, review what the system found, then publish."}</NoItems> : undefined}>
        {(d) => (
          <>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {d.items.map((s) => (
                <li key={s.id}>
                  <Link href={`/studio/shows/${s.id}`} className="flex gap-3 rounded-[22px] border border-hair bg-text/[.035] p-3 hover:border-text/40">
                    <Pic src={s.poster_url} alt="" className="h-24 w-16 shrink-0 rounded-frame" />
                    <span className="min-w-0"><span className="title block text-lg [overflow-wrap:anywhere]">{s.title}</span><span className="mt-1 block text-sm text-muted">{s.kind === "movie" ? "Film" : "Series"} · {s.episodes} {s.episodes === 1 ? "episode" : "episodes"}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
            <Pager total={d.total} offset={offset} onChange={setOffset} />
          </>
        )}
      </Gate>
      <CreateShow open={creating} onClose={() => setCreating(false)} onDone={list.reload} />
    </>
  );
}

function CreateShow({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { orgs, loading } = useOrgChoices("production");
  const { busy, run } = useRun();
  const [f, setF] = useState({ org_id: "", title: "", title_ar: "", kind: "series" as "series" | "movie", year: "", synopsis: "", credit: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const org = f.org_id || orgs[0]?.id || "";
  return (
    <Modal open={open} onClose={onClose} title="New show">
      {!loading && orgs.length === 0 ? <p>You are not a member of an approved production organisation, so you cannot create shows yet.</p> : (
        <form className="grid gap-3" onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() => api.studio.createShow({ org_id: org, title: f.title.trim(), title_ar: f.title_ar.trim() || undefined, kind: f.kind, synopsis: f.synopsis || undefined, year: f.year ? Number(f.year) : undefined, credit: f.credit || undefined }), "Show created.");
          if (r) { onDone(); onClose(); setF((x) => ({ ...x, title: "", title_ar: "", synopsis: "", credit: "", year: "" })); }
        }}>
          {orgs.length > 1 && <Field label="Production"><Select value={org} onChange={set("org_id")}>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>}
          <Field label="Title"><Input required maxLength={200} value={f.title} onChange={set("title")} /></Field>
          <Field label="Title in Arabic (optional)"><Input dir="rtl" lang="ar" value={f.title_ar} onChange={set("title_ar")} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Kind"><Select value={f.kind} onChange={set("kind")}><option value="series">Series</option><option value="movie">Film</option></Select></Field>
            <Field label="Year"><Input type="number" inputMode="numeric" min={1900} max={2100} value={f.year} onChange={set("year")} /></Field>
          </div>
          <Field label="Synopsis"><Textarea rows={3} value={f.synopsis} onChange={set("synopsis")} /></Field>
          <Field label="Credit line" hint="Shown on the public page, for example a licence."><Input value={f.credit} onChange={set("credit")} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" busy={busy} disabled={!f.title.trim() || !org}>Create show</Button></div>
        </form>
      )}
    </Modal>
  );
}
