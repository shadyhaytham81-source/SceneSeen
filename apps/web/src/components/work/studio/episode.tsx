"use client";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import type { StudioEpisode } from "@sceneseen/api-client";
import { Button, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { humanize, jobActive, stageText } from "@/lib/work/format";
import { Badge, Gate, TabPanel, Tabs } from "../kit";
import { Overview, nextStep } from "./overview";
import { Developer, PublishTab } from "./publish";
import { Review } from "./review";
import { statusTone } from "./show";
import { ResultsSummary } from "./summary";

type Tab = "results" | "review" | "publish" | "setup" | "developer";

export function EpisodeWorkspace({ episodeId }: { episodeId: string }) {
  const d = useData(() => api.studio.episode(episodeId), [episodeId], { poll: (e) => (jobActive(e.job) ? 2000 : null) });
  const asked = useSearchParams().get("tab");          // the Production page links straight to the step that is waiting
  const [tab, setTab] = useState<Tab | null>(asked === "review" || asked === "publish" ? asked : null);
  const [focus, setFocus] = useState<string | undefined>();
  return (
    <Gate {...d} retry={d.reload}>
      {(ep) => {
        const analysed = !!ep.analysis_version;
        const current: Tab = tab ?? (analysed ? "review" : "setup");
        const go = (t: Tab, id?: string) => { setFocus(id); setTab(t); };
        return (
          <>
            <div className="mb-5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <Link href={`/studio/shows/${ep.show.id}`} className="text-sm text-muted transition-colors duration-150 hover:text-text">← {ep.show.title}</Link>
              <h1 className="title text-xl [overflow-wrap:anywhere] sm:text-2xl">{ep.show.kind === "movie" ? ep.show.title : `S${ep.season} E${ep.number}${ep.title ? `: ${ep.title}` : ""}`}</h1>
              {ep.publication?.live ? <Badge tone="good">Live, version {ep.publication.version}</Badge> : <Badge tone={statusTone(ep.status)}>{humanize(ep.status)}</Badge>}
              {!ep.can_edit && <span className="text-sm text-muted">{ep.can_verify ? "Review only" : "View only"}</span>}
            </div>
            <Journey ep={ep} go={go} current={current} />
            <div className="mb-6 mt-6 border-b border-hair">
              <Tabs bare label="Episode workspace" value={current} onChange={(t) => go(t)} tabs={[
                ...(analysed ? [{ id: "results" as const, label: "Results" }] : []),
                { id: "review", label: "Review", badge: ep.objects.suggested || null },
                { id: "publish", label: "Publish" },
                { id: "setup", label: "Video and rights" },
                { id: "developer", label: "Model check" },
              ]} />
            </div>
            <TabPanel id={current}>
              {current === "results" && <ResultsSummary ep={ep} goReview={(id) => go("review", id)} />}
              {current === "review" && <Review ep={ep} initial={focus} onChanged={d.reload} goOverview={() => go("setup")} />}
              {current === "publish" && <PublishTab ep={ep} onChanged={d.reload} />}
              {current === "setup" && <Overview ep={ep} onChanged={d.reload} />}
              {current === "developer" && <Developer ep={ep} />}
            </TabPanel>
          </>
        );
      }}
    </Gate>
  );
}

/** Upload → Analyse → Review → Publish: where this episode is, and the one thing to do next. */
function Journey({ ep, go, current }: { ep: StudioEpisode; go: (t: Tab) => void; current: Tab }) {
  const total = Object.values(ep.objects).reduce((a, b) => a + (b ?? 0), 0);
  const left = ep.objects.suggested ?? 0;
  const active = jobActive(ep.job);
  const failed = ep.job?.status === "failed" && !ep.analysis_version;
  const live = !!ep.publication?.live;
  const steps: { label: string; note: string; state: "done" | "now" | "todo" | "bad"; tab: Tab }[] = [
    { label: "Upload", note: ep.has_video ? "Video in" : "No video yet", state: ep.has_video ? "done" : "now", tab: "setup" },
    { label: "Analyse", note: active ? `${stageText(ep.job!.stage)} · ${Math.round(ep.job!.progress * 100)}%` : failed ? "Failed" : ep.analysis_version ? `${total} detected` : "Not started", state: failed ? "bad" : ep.analysis_version && !active ? "done" : ep.has_video ? "now" : "todo", tab: "setup" },
    { label: "Review", note: !ep.analysis_version ? "After the analysis" : left ? `${left} to decide` : "All decided", state: !ep.analysis_version ? "todo" : left ? "now" : "done", tab: "review" },
    { label: "Publish", note: live ? `Live, version ${ep.publication!.version}` : "Not public", state: live ? "done" : ep.analysis_version && !left ? "now" : "todo", tab: "publish" },
  ];
  const next = nextStep(ep, total, left);
  return (
    <div className="grid gap-4 rounded-[22px] border border-hair bg-text/[.025] p-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.label}>
            <button type="button" onClick={() => go(s.tab)} className={cx("flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors hover:bg-text/[.05]", s.state === "now" && "bg-gold-deep/70")}>
              <span aria-hidden className={cx("grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold", s.state === "done" ? "bg-gold text-gold-ink" : s.state === "now" ? "border border-gold text-gold" : s.state === "bad" ? "border border-stop text-stop" : "border border-hair text-muted")}>
                {s.state === "done" ? <Check className="size-4" /> : i + 1}
              </span>
              <span className="min-w-0"><span className={cx("block text-sm font-medium", s.state === "todo" && "text-muted")}>{s.label}<span className="sr-only">: {s.state === "done" ? "done" : s.state === "now" ? "next" : s.state === "bad" ? "failed" : "later"}</span></span><span className={cx("tc block truncate", s.state === "bad" ? "text-stop" : "text-muted")}>{s.note}</span></span>
            </button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3 lg:justify-end">
        <p className="text-sm"><span className="text-muted">Next: </span>{next.text}</p>
        {next.action === "review" && current !== "review" && <Button size="sm" onClick={() => go("review")}>{next.label}</Button>}
        {next.action === "publish" && !live && current !== "publish" && <Button size="sm" onClick={() => go("publish")}>{next.label}</Button>}
        {!next.action && !ep.analysis_version && current !== "setup" && <Button size="sm" variant="secondary" onClick={() => go("setup")}>Open video and rights</Button>}
      </div>
    </div>
  );
}
